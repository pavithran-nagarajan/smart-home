// Token binding: a token is never sent to a server other than the one that issued it.
// A fake network of three servers issues, revokes and checks tokens; every request is recorded.
import * as Keychain from 'react-native-keychain';

import { login } from '../../src/api/auth';
import { getMe } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import { getSession } from '../../src/auth/tokenStorage';
import { useAuthStore } from '../../src/store/authStore';
import { bootstrapApp } from '../../src/store/bootstrap';
import { useServerStore } from '../../src/store/serverStore';

const S = {
  A: { id: '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10', baseUrl: 'http://192.168.1.20:8000' },
  B: { id: '7d1f2a3b-1111-4222-8333-444455556666', baseUrl: 'http://192.168.1.30:8000' },
  C: { id: '9e2f3a4b-2222-4333-8444-555566667777', baseUrl: 'https://home.example.com/sh' },
} as const;
type Key = keyof typeof S;

interface Call {
  url: string;
  origin: string;
  path: string;
  token: string | null;
}

const ORIGINS = Object.values(S).map((s) => s.baseUrl);
function split(url: string): { origin: string; path: string } {
  const origin = ORIGINS.find((o) => url.startsWith(o)) ?? url;
  return { origin, path: url.slice(origin.length) };
}

let calls: Call[] = [];
let issued: Record<string, string> = {}; // token -> origin that issued it
let revoked = new Set<string>();
let counter = 0;
let loginGate: Promise<void> | null = null;
let logoutBehavior: 'ok' | 'fail' | 'hang' = 'ok';

function respond(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => {
      if (body === undefined) throw new SyntaxError('no body');
      return body;
    },
  };
}

async function fakeFetch(url: string, init: RequestInit) {
  const { origin, path } = split(url);
  const headers = init.headers as Record<string, string>;
  const token = headers.Authorization ? headers.Authorization.replace('Bearer ', '') : null;
  calls.push({ url, origin, path, token });
  const valid = token !== null && issued[token] === origin && !revoked.has(token);
  if (path === '/api/v1/auth/login') {
    if (loginGate) await loginGate;
    const t = `tok-${counter++}`;
    issued[t] = origin;
    return respond(200, authBody(t));
  }
  if (path === '/api/v1/me') {
    return valid
      ? respond(200, { user: authBody('x').user, home: authBody('x').home })
      : respond(401, { error: { code: 'not_authenticated', message: 'Please sign in again.' } });
  }
  if (path === '/api/v1/auth/logout') {
    if (logoutBehavior === 'fail') throw new TypeError('Network request failed');
    if (logoutBehavior === 'hang') {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
    if (!valid) return respond(401, { error: { code: 'not_authenticated', message: 'x' } });
    revoked.add(token);
    return respond(204);
  }
  return respond(404);
}

function authBody(token: string): AuthOut {
  return {
    access_token: token,
    token_type: 'bearer',
    expires_at: '2027-01-01T00:00:00Z',
    user: {
      id: 'u1',
      name: 'Asha Rao',
      email: 'a@x.test',
      phone: null,
      created_at: '2026-12-12T10:00:00Z',
    },
    home: { server_id: S.A.id, name: "Asha's Home", role: 'owner' },
  };
}

/** What LoginScreen does: capture the server id, send, then signIn with the captured id. */
async function loginFlow(): Promise<void> {
  const serverId = useServerStore.getState().activeServerId;
  const auth = await login({ email: 'a@x.test', password: 'pw-pw-pw-1' });
  await useAuthStore.getState().signIn(auth, serverId);
}

async function activateServer(key: Key): Promise<void> {
  await useServerStore.getState().saveAndActivate({ serverId: S[key].id, baseUrl: S[key].baseUrl });
}

function assertNoLeaks(): void {
  for (const call of calls) {
    if (call.token === null) continue;
    expect({ url: call.url, tokenIssuedBy: issued[call.token] }).toEqual({
      url: call.url,
      tokenIssuedBy: call.origin,
    });
  }
}

function tokenCallsTo(origin: string): Call[] {
  return calls.filter((c) => c.origin === origin && c.token !== null);
}

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  calls = [];
  issued = {};
  revoked = new Set();
  counter = 0;
  loginGate = null;
  logoutBehavior = 'ok';
  useServerStore.setState({ status: 'ready', servers: [], activeServerId: null });
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
  globalThis.fetch = jest.fn(fakeFetch) as unknown as typeof fetch;
  await activateServer('A');
});

describe('switching servers never moves a token', () => {
  it("A to B: logout goes to A with A's token; nothing with a token reaches B", async () => {
    await loginFlow();
    const tokenA = useAuthStore.getState().token as string;
    await useAuthStore.getState().switchToServer({ serverId: S.B.id, baseUrl: S.B.baseUrl });
    expect(tokenCallsTo(S.B.baseUrl)).toEqual([]);
    expect(tokenCallsTo(S.A.baseUrl).map((c) => [c.path, c.token])).toEqual([
      ['/api/v1/auth/logout', tokenA],
    ]);
    expect(revoked.has(tokenA)).toBe(true);
    // B is now active and the user is signed out: a /me call goes to B without any token
    await expect(getMe()).rejects.toMatchObject({ status: 401 });
    expect(calls[calls.length - 1]).toMatchObject({ origin: S.B.baseUrl, token: null });
    assertNoLeaks();
  });

  it("A to B and back to A: A's old token is gone, the user must sign in again", async () => {
    await loginFlow();
    await useAuthStore.getState().switchToServer({ serverId: S.B.id, baseUrl: S.B.baseUrl });
    await useAuthStore.getState().switchToServer({ serverId: S.A.id, baseUrl: S.A.baseUrl });
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getSession()).resolves.toBeNull();
    await expect(getMe()).rejects.toMatchObject({ status: 401 });
    expect(calls[calls.length - 1]).toMatchObject({ origin: S.A.baseUrl, token: null });
    assertNoLeaks();
  });

  it.each(['fail', 'hang'] as const)(
    'the old server is unreachable (logout %s): still switches, token deleted, nothing leaks',
    async (behavior) => {
      jest.useFakeTimers();
      try {
        await loginFlow();
        logoutBehavior = behavior;
        const p = useAuthStore
          .getState()
          .switchToServer({ serverId: S.B.id, baseUrl: S.B.baseUrl });
        await jest.advanceTimersByTimeAsync(5_001); // the 5 s logout timeout
        await expect(p).resolves.toBe('switched');
      } finally {
        jest.useRealTimers();
      }
      expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
      await expect(getSession()).resolves.toBeNull();
      expect(tokenCallsTo(S.B.baseUrl)).toEqual([]);
      assertNoLeaks();
    },
  );

  it('the logout hang is bounded: it does not wait longer than about 5 s', async () => {
    jest.useFakeTimers();
    try {
      await loginFlow();
      logoutBehavior = 'hang';
      let done = false;
      const p = useAuthStore
        .getState()
        .switchToServer({ serverId: S.B.id, baseUrl: S.B.baseUrl })
        .then((r) => {
          done = true;
          return r;
        });
      await jest.advanceTimersByTimeAsync(4_900);
      expect(done).toBe(false);
      await jest.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
      await p;
    } finally {
      jest.useRealTimers();
    }
  });

  it('save fails (E9): signed out, token gone from memory and keychain, A stays active, no leak', async () => {
    await loginFlow();
    const original = jest.mocked(Keychain.setGenericPassword).getMockImplementation();
    jest.mocked(Keychain.setGenericPassword).mockImplementation(async (_u, _p, o) => {
      if ((o as { service: string }).service === 'smart-home.servers') throw new Error('keystore');
      return original ? original(_u, _p, o) : false;
    });
    try {
      await expect(
        useAuthStore.getState().switchToServer({ serverId: S.B.id, baseUrl: S.B.baseUrl }),
      ).rejects.toThrow();
    } finally {
      jest.mocked(Keychain.setGenericPassword).mockImplementation(original as never);
    }
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    expect(useServerStore.getState().activeServerId).toBe(S.A.id);
    await expect(getSession()).resolves.toBeNull();
    await expect(getMe()).rejects.toMatchObject({ status: 401 });
    expect(calls[calls.length - 1]).toMatchObject({ origin: S.A.baseUrl, token: null });
    expect(tokenCallsTo(S.B.baseUrl)).toEqual([]);
    assertNoLeaks();
  });

  it('a different server taking over the same address: old token is revoked then dropped', async () => {
    await loginFlow();
    const tokenA = useAuthStore.getState().token as string;
    // server C now answers at A's old address
    await useAuthStore.getState().switchToServer({ serverId: S.C.id, baseUrl: S.A.baseUrl });
    expect(revoked.has(tokenA)).toBe(true);
    expect(useServerStore.getState().servers.map((s) => s.id)).toEqual([S.C.id]);
    await expect(getMe()).rejects.toMatchObject({ status: 401 });
    expect(calls[calls.length - 1]).toMatchObject({ origin: S.A.baseUrl, token: null });
  });

  it('same server id at a new address keeps the session and sends the token to the NEW address only', async () => {
    await loginFlow();
    const tokenA = useAuthStore.getState().token as string;
    const result = await useAuthStore
      .getState()
      .switchToServer({ serverId: S.A.id, baseUrl: S.B.baseUrl });
    expect(result).toBe('same');
    expect(useAuthStore.getState().token).toBe(tokenA);
    await getMe().catch(() => undefined);
    const last = calls[calls.length - 1] as Call;
    expect(last).toMatchObject({ origin: S.B.baseUrl, token: tokenA });
    // (the fake B rejects it because it did not issue it, which proves the token is only an
    // opaque credential and the app keeps trusting the verified server id, not the address)
  });
});

describe('login races and restarts', () => {
  it('a login response arriving after the switch is dropped and never used on the new server', async () => {
    let release!: () => void;
    loginGate = new Promise<void>((r) => (release = r));
    const serverId = useServerStore.getState().activeServerId;
    const pending = login({ email: 'a@x.test', password: 'pw-pw-pw-1' });
    await useAuthStore.getState().switchToServer({ serverId: S.B.id, baseUrl: S.B.baseUrl });
    release();
    const auth = await pending;
    await useAuthStore.getState().signIn(auth, serverId);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getSession()).resolves.toBeNull();
    await getMe().catch(() => undefined);
    expect(calls[calls.length - 1]).toMatchObject({ origin: S.B.baseUrl, token: null });
    assertNoLeaks();
  });

  it("A to B to A while a login to A is in flight: the stale token is still A's own", async () => {
    let release!: () => void;
    loginGate = new Promise<void>((r) => (release = r));
    const serverId = useServerStore.getState().activeServerId;
    const pending = login({ email: 'a@x.test', password: 'pw-pw-pw-1' });
    await useAuthStore.getState().switchToServer({ serverId: S.B.id, baseUrl: S.B.baseUrl });
    await useAuthStore.getState().switchToServer({ serverId: S.A.id, baseUrl: S.A.baseUrl });
    release();
    await useAuthStore.getState().signIn(await pending, serverId);
    // The id matches again, and the token really was issued by A, so this is safe.
    expect(useAuthStore.getState().tokenServerId).toBe(S.A.id);
    await getMe();
    assertNoLeaks();
  });

  it('restart: a keychain token for A while B is active is cleared and never sent', async () => {
    await loginFlow();
    // simulate the saved list now pointing at B only (for example a half-finished switch)
    const servers = useServerStore.getState().servers;
    await activateServer('B');
    expect(servers.length).toBeGreaterThan(0);
    useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
    useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null });
    await bootstrapApp();
    expect(useServerStore.getState().activeServerId).toBe(S.B.id);
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getSession()).resolves.toBeNull();
    await getMe().catch(() => undefined);
    expect(tokenCallsTo(S.B.baseUrl)).toEqual([]);
  });

  it('restart with a signed-in session restores token and server together', async () => {
    await loginFlow();
    const token = useAuthStore.getState().token;
    useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
    useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null });
    await bootstrapApp();
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedIn',
      token,
      tokenServerId: S.A.id,
    });
    await getMe();
    expect(calls[calls.length - 1]).toMatchObject({ origin: S.A.baseUrl, token });
  });

  it('an unreadable servers record on restart drops the token too', async () => {
    await loginFlow();
    await Keychain.setGenericPassword('servers', '{not json', { service: 'smart-home.servers' });
    useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
    useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null });
    await bootstrapApp();
    expect(useServerStore.getState().activeServerId).toBeNull();
    expect(useAuthStore.getState().status).toBe('signedOut');
    await expect(getSession()).resolves.toBeNull();
  });
});

describe('a token is never sent anywhere else (randomised sequences)', () => {
  function rng(seed: number) {
    let a = seed;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('holds over 150 random sequences of login, switch, sign out, restart and requests', async () => {
    for (let seed = 1; seed <= 150; seed++) {
      const rand = rng(seed);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
      (Keychain as unknown as { __reset: () => void }).__reset();
      queryClient.clear();
      calls = [];
      issued = {};
      revoked = new Set();
      logoutBehavior = 'ok';
      useServerStore.setState({ status: 'ready', servers: [], activeServerId: null });
      useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
      await activateServer(pick(['A', 'B', 'C'] as const));

      for (let step = 0; step < 14; step++) {
        const op = pick([
          'login',
          'switch',
          'switch',
          'signOut',
          'me',
          'restart',
          'logoutFails',
          'logoutOk',
          'racyLogin',
        ] as const);
        const trace = `seed ${seed} step ${step} op ${op}`;
        try {
          if (op === 'login' && useAuthStore.getState().status === 'signedOut') await loginFlow();
          else if (op === 'switch') {
            const k = pick(['A', 'B', 'C'] as const);
            await useAuthStore
              .getState()
              .switchToServer({ serverId: S[k].id, baseUrl: S[k].baseUrl });
          } else if (op === 'signOut') await useAuthStore.getState().signOut();
          else if (op === 'me') await getMe().catch(() => undefined);
          else if (op === 'logoutFails') logoutBehavior = 'fail';
          else if (op === 'logoutOk') logoutBehavior = 'ok';
          else if (op === 'racyLogin') {
            let release!: () => void;
            loginGate = new Promise<void>((r) => (release = r));
            const sid = useServerStore.getState().activeServerId;
            const pending = login({ email: 'a@x.test', password: 'pw-pw-pw-1' });
            const k = pick(['A', 'B', 'C'] as const);
            await useAuthStore
              .getState()
              .switchToServer({ serverId: S[k].id, baseUrl: S[k].baseUrl });
            loginGate = null;
            release();
            await useAuthStore.getState().signIn(await pending, sid);
          } else if (op === 'restart') {
            useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
            useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null });
            await bootstrapApp();
          }
        } catch (error) {
          throw new Error(`${trace}: ${String(error)}`);
        }
        // invariants after every step
        const auth = useAuthStore.getState();
        const server = useServerStore.getState();
        if (auth.status === 'signedIn') {
          if (auth.tokenServerId !== server.activeServerId)
            throw new Error(`${trace}: token/server mismatch`);
        } else if (auth.token !== null) {
          throw new Error(`${trace}: token kept while signed out`);
        }
        for (const call of calls) {
          if (call.token !== null && issued[call.token] !== call.origin) {
            throw new Error(
              `${trace}: token ${call.token} issued by ${issued[call.token]} sent to ${call.url}`,
            );
          }
        }
      }
    }
  });
});
