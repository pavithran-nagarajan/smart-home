// Keychain corruption and size handling, and ordering races in the stores.
// "KNOWN BUG" tests use it: they state the intended behaviour and pass only while the
// bug exists; when it is fixed Jest will say so and `it` should become `it`.
import * as Keychain from 'react-native-keychain';

import { getMe } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { AuthOut } from '../../src/api/types';
import { clearSession, getSession, setSession } from '../../src/auth/tokenStorage';
import {
  emptyRecord,
  MAX_SERVERS,
  readServers,
  writeServers,
  type ServersRecord,
} from '../../src/server/serverStorage';
import { useAuthStore } from '../../src/store/authStore';
import { bootstrapApp } from '../../src/store/bootstrap';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse } from '../testUtils';

const ID_A = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const ID_B = '7d1f2a3b-1111-4222-8333-444455556666';
const TS = '2026-12-13T10:00:00Z';
const SERVERS = { service: 'smart-home.servers' };
const mocked = jest.mocked(Keychain);

const AUTH: AuthOut = {
  access_token: 'tok-A',
  token_type: 'bearer',
  expires_at: '2027-01-01T00:00:00Z',
  user: { id: 'u1', name: 'Asha', email: 'a@x.test', phone: null, created_at: TS },
  home: { server_id: ID_A, name: "Asha's Home", role: 'owner' },
};

function entry(id: string, baseUrl: string, homeName: string | null = null) {
  return { id, baseUrl, homeName, addedAt: TS, lastUsedAt: TS };
}

async function putRaw(raw: string, username = 'servers') {
  await Keychain.setGenericPassword(username, raw, SERVERS);
}

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  useServerStore.setState({ status: 'booting', servers: [], activeServerId: null });
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('readServers with a damaged keychain entry', () => {
  it.each([
    ['null', 'null'],
    ['an array', '[]'],
    ['a number', '123'],
    ['a string', '"servers"'],
    ['an empty string', ''],
    ['truncated JSON', '{"v":1,"activeServerId":null,"servers":[{"id":"a"'],
    ['the wrong version', JSON.stringify({ v: 2, activeServerId: null, servers: [] })],
    ['a missing version', JSON.stringify({ activeServerId: null, servers: [] })],
    ['servers not an array', JSON.stringify({ v: 1, activeServerId: null, servers: {} })],
    [
      'a server with a missing field',
      JSON.stringify({ v: 1, activeServerId: null, servers: [{ id: ID_A }] }),
    ],
    [
      'a server with a numeric id',
      JSON.stringify({
        v: 1,
        activeServerId: null,
        servers: [{ ...entry(ID_A, 'http://10.0.0.1'), id: 5 }],
      }),
    ],
    ['binary noise', '\u0000\u0001\u0002��'],
    ['a UTF-8 BOM prefix', `﻿${JSON.stringify(emptyRecord())}`],
  ])('%s is a first run, never a crash', async (_name, raw) => {
    await putRaw(raw);
    await expect(readServers()).resolves.toEqual(emptyRecord());
  });

  it('a record with 21 servers is rejected as a whole (first run), not partly loaded', async () => {
    const servers = Array.from({ length: 21 }, (_, i) => entry(`id-${i}`, `http://10.0.0.${i}`));
    await putRaw(JSON.stringify({ v: 1, activeServerId: 'id-0', servers }));
    await expect(readServers()).resolves.toEqual(emptyRecord());
  });

  it('a non-string keychain password does not crash the read', async () => {
    mocked.getGenericPassword.mockResolvedValueOnce({
      username: 'servers',
      password: undefined as unknown as string,
      service: SERVERS.service,
      storage: 'mock',
    } as never);
    await expect(readServers()).resolves.toEqual(emptyRecord());
  });

  it('a keychain that throws a non-Error value is also a first run', async () => {
    mocked.getGenericPassword.mockRejectedValueOnce('denied');
    await expect(readServers()).resolves.toEqual(emptyRecord());
  });

  it('extra unknown fields are tolerated and dropped on the next write', async () => {
    const raw = JSON.stringify({
      v: 1,
      activeServerId: ID_A,
      servers: [{ ...entry(ID_A, 'http://10.0.0.1'), future: 1 }],
      other: true,
    });
    await putRaw(raw);
    const record = await readServers();
    expect(record.activeServerId).toBe(ID_A);
    expect(record.servers).toHaveLength(1);
  });

  it('a damaged list also drops the token at start-up (the token has no active server)', async () => {
    await setSession(ID_A, 'tok-A');
    await putRaw('{broken');
    await bootstrapApp();
    expect(useServerStore.getState()).toMatchObject({ status: 'ready', activeServerId: null });
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedOut', token: null });
    await expect(getSession()).resolves.toBeNull();
  });
});

describe('size', () => {
  it('20 servers with maximum-length addresses and home names round-trip', async () => {
    const servers = Array.from({ length: MAX_SERVERS }, (_, i) =>
      entry(
        `5b0c8f7e-0c1e-4c39-9a51-${String(i).padStart(12, '0')}`,
        `https://${'h'.repeat(63)}.example.com/${'p'.repeat(120)}`.slice(0, 200),
        'N'.repeat(100),
      ),
    );
    const record: ServersRecord = { v: 1, activeServerId: servers[0]?.id ?? null, servers };
    await writeServers(record);
    const raw = (await Keychain.getGenericPassword(SERVERS)) as { password: string };
    expect(raw.password.length).toBeLessThan(10_000); // far below any keychain value limit
    await expect(readServers()).resolves.toEqual(record);
  });

  it('a very large stored record is rejected quickly instead of hanging', async () => {
    await putRaw(
      JSON.stringify({ v: 1, activeServerId: null, servers: [], pad: 'x'.repeat(5_000_000) }),
    );
    const t0 = Date.now();
    const record = await readServers();
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(record.servers).toEqual([]);
  });

  it('a keychain that refuses oversized values surfaces as ServerStorageError and keeps the state', async () => {
    useServerStore.setState({
      status: 'ready',
      servers: [entry(ID_A, 'http://10.0.0.1')],
      activeServerId: ID_A,
    });
    mocked.setGenericPassword.mockRejectedValueOnce(new Error('value too large'));
    await expect(
      useServerStore.getState().saveAndActivate({ serverId: ID_B, baseUrl: 'http://10.0.0.2' }),
    ).rejects.toMatchObject({ name: 'ServerStorageError' });
    expect(useServerStore.getState().activeServerId).toBe(ID_A);
    expect(useServerStore.getState().servers.map((s) => s.id)).toEqual([ID_A]);
  });
});

describe('tokenStorage corruption', () => {
  it.each([['upper-case UUID is normalised', ID_A.toUpperCase(), ID_A]])(
    '%s',
    async (_n, username, expected) => {
      await Keychain.setGenericPassword(username, 'tok', { service: 'smart-home.session' });
      await expect(getSession()).resolves.toEqual({ serverId: expected, token: 'tok' });
    },
  );

  it.each([
    'session',
    '',
    ' ',
    'not-a-uuid',
    `${ID_A} `,
    ` ${ID_A}`,
    `{${ID_A}}`,
    ID_A.replaceAll('-', ''),
    `${ID_A}0`,
    '../servers',
    'x'.repeat(10_000),
  ])('username %j is not a server id: no token, and the entry is cleared', async (username) => {
    await Keychain.setGenericPassword(username, 'tok', { service: 'smart-home.session' });
    await expect(getSession()).resolves.toBeNull();
    await expect(Keychain.getGenericPassword({ service: 'smart-home.session' })).resolves.toBe(
      false,
    );
  });

  it('a stored token is never confused with the server list entry', async () => {
    await writeServers({ v: 1, activeServerId: null, servers: [] });
    await setSession(ID_A, 'tok');
    await clearSession();
    await expect(readServers()).resolves.toEqual(emptyRecord());
    await expect(getSession()).resolves.toBeNull();
  });

  it('KNOWN BUG (low): an empty stored token must not count as a session', async () => {
    // getSession returns { token: '' }; bootstrap then marks the user signed in with no usable
    // token (the client never attaches an empty token, and a 401 on a tokenless call does not
    // sign out), so the Dashboard stays on screen failing with 401 forever.
    await Keychain.setGenericPassword(ID_A, '', { service: 'smart-home.session' });
    await expect(getSession()).resolves.toBeNull();
  });
});

describe('KNOWN BUG (low): saved base URLs are trusted without re-validation', () => {
  // The keychain is app-private, so this needs a rooted device or a bug elsewhere, but the
  // design relies on the single client rule "http only to home-network hosts" (section 9).
  it('a saved public http address is not used as the active server', async () => {
    await putRaw(
      JSON.stringify({
        v: 1,
        activeServerId: ID_A,
        servers: [entry(ID_A, 'http://evil.example.com')],
      }),
    );
    const record = await readServers();
    expect(record.servers.find((s) => s.baseUrl === 'http://evil.example.com')).toBeUndefined();
  });

  it('a saved address with credentials or a query string is not used', async () => {
    await putRaw(
      JSON.stringify({
        v: 1,
        activeServerId: ID_A,
        servers: [entry(ID_A, 'https://user:pw@home.example.com/?x=1')],
      }),
    );
    expect((await readServers()).servers).toEqual([]);
  });
});

describe('KNOWN BUG: a 401 for the OLD server signs the user out of the NEW one', () => {
  // onUnauthorized fires for any 401 on a request that carried a token, without checking that
  // the token is still the session in use. A request sent to A just before switching (its token
  // is revoked by the switch itself, so a 401 is certain) can answer after the user has signed
  // in on B.
  it('a late 401 from A leaves the session on B alone', async () => {
    const URL_A = 'http://192.168.1.20:8000';
    const URL_B = 'http://192.168.1.30:8000';
    useServerStore.setState({
      status: 'ready',
      activeServerId: ID_A,
      servers: [entry(ID_A, URL_A), entry(ID_B, URL_B)],
    });
    await useAuthStore.getState().signIn(AUTH, ID_A);

    let answerA!: () => void;
    const gate = new Promise<void>((r) => (answerA = r));
    globalThis.fetch = jest.fn(async (url: string) => {
      if (url === `${URL_A}/api/v1/me`) {
        await gate;
        return apiResponse(401, { error: { code: 'not_authenticated', message: 'x' } });
      }
      return apiResponse(204);
    }) as unknown as typeof fetch;

    const inFlight = getMe().catch(() => undefined); // sent to A with A's token
    await useAuthStore.getState().switchToServer({ serverId: ID_B, baseUrl: URL_B });
    await useAuthStore.getState().signIn({ ...AUTH, access_token: 'tok-B' }, ID_B); // signs in on B
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', tokenServerId: ID_B });

    answerA();
    await inFlight;
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-B' });
  });
});

describe('KNOWN BUG (low): signIn can mark the user signed in for a server that is no longer active', () => {
  it('the server changes while the token is being written', async () => {
    useServerStore.setState({
      status: 'ready',
      activeServerId: ID_A,
      servers: [entry(ID_A, 'http://10.0.0.1'), entry(ID_B, 'http://10.0.0.2')],
    });
    let finishWrite!: () => void;
    const original = mocked.setGenericPassword.getMockImplementation() as (
      ...a: unknown[]
    ) => Promise<unknown>;
    mocked.setGenericPassword.mockImplementationOnce(async (u, p, o) => {
      await new Promise<void>((r) => (finishWrite = r));
      return original(u, p, o) as never;
    });
    const signingIn = useAuthStore.getState().signIn(AUTH, ID_A);
    await Promise.resolve();
    // the user changes server in the few milliseconds the keychain write takes
    await useServerStore.getState().saveAndActivate({ serverId: ID_B, baseUrl: 'http://10.0.0.2' });
    finishWrite();
    await signingIn;
    const { status, tokenServerId } = useAuthStore.getState();
    // either signed out, or signed in for the server that is actually active
    expect(status === 'signedIn' ? tokenServerId : ID_B).toBe(ID_B);
  });
});

describe('KNOWN BUG (low): overlapping server-list writes can persist a stale record', () => {
  it('memory and keychain agree after saveAndActivate overlaps setHomeName', async () => {
    useServerStore.setState({
      status: 'ready',
      servers: [entry(ID_A, 'http://10.0.0.1')],
      activeServerId: ID_A,
    });
    const releases: (() => void)[] = [];
    const original = mocked.setGenericPassword.getMockImplementation() as (
      ...a: unknown[]
    ) => Promise<unknown>;
    let open = false; // writes that start after the first release pass straight through
    mocked.setGenericPassword.mockImplementation(async (u, p, o) => {
      if (!open) await new Promise<void>((r) => releases.push(r));
      return original(u, p, o) as never;
    });
    const save = useServerStore
      .getState()
      .saveAndActivate({ serverId: ID_B, baseUrl: 'http://10.0.0.2' });
    await Promise.resolve();
    await Promise.resolve();
    // /me for server A finishes while the switch is being written
    const naming = useServerStore.getState().setHomeName(ID_A, "Asha's Home");
    await Promise.resolve();
    await Promise.resolve();
    for (let i = 0; i < 10 && releases.length < 2; i++) await Promise.resolve();
    open = true;
    releases.forEach((release) => release());
    await Promise.all([save, naming]);
    mocked.setGenericPassword.mockImplementation(original as never);

    const memory = useServerStore.getState();
    const persisted = await readServers();
    expect(memory.activeServerId).toBe(ID_B);
    expect(persisted.activeServerId).toBe(memory.activeServerId);
    expect(persisted.servers.map((s) => s.id).sort()).toEqual(
      memory.servers.map((s) => s.id).sort(),
    );
  });
});
