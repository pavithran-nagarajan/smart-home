// Per-server sign-ins (ADR 0012): adversarial probes on the token storage and the auth store.
// These cover bugs found and fixed in the audit.
import * as Keychain from 'react-native-keychain';

import { queryClient } from '../../src/api/queryClient';
import {
  getToken,
  migrateLegacySession,
  setToken,
  sweepOrphanTokens,
} from '../../src/auth/tokenStorage';
import { writeServers } from '../../src/server/serverStorage';
import { useAuthStore } from '../../src/store/authStore';
import { bootstrapApp } from '../../src/store/bootstrap';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse } from '../testUtils';

const mocked = jest.mocked(Keychain);
const A = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const B = '7d1f2a3b-1111-4222-8333-444455556666';
const X = '9e2f3a4b-2222-4333-8444-555566667777';
const URL_A = 'http://192.168.1.20:8000';
const URL_B = 'http://192.168.1.30:8000';
const ts = '2026-12-10T10:00:00Z';
const entry = (id: string, baseUrl: string) => ({
  id,
  baseUrl,
  homeName: null,
  addedAt: ts,
  lastUsedAt: ts,
});

interface Sent {
  url: string;
  auth: string | undefined;
  method: string;
}
let sent: Sent[] = [];
function fakeNetwork(idAt: (url: string) => string | null) {
  sent = [];
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    sent.push({ url, auth: headers.Authorization, method: init.method ?? 'GET' });
    const id = idAt(url);
    if (id === null) throw new TypeError('Network request failed');
    if (url.endsWith('/server-info')) {
      return apiResponse(200, { product: 'smart-home-server', api_version: 1, server_id: id });
    }
    if (url.endsWith('/auth/logout')) return apiResponse(204);
    return apiResponse(200, {
      user: { id: 'u', name: 'N', email: 'n@x.test', phone: null, created_at: 'x' },
      home: { server_id: id, name: 'H', role: 'owner' },
    });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  queryClient.clear();
  useServerStore.setState({ status: 'ready', servers: [], activeServerId: null });
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null, notice: null });
});
afterEach(() => queryClient.clear());

describe('never send a token to a different server at the same address', () => {
  it('removing the ACTIVE server whose address now answers as another server sends no token there', async () => {
    useServerStore.setState({ servers: [entry(A, URL_A)], activeServerId: A });
    await useAuthStore.getState().signIn(
      {
        access_token: 'tok-A',
        token_type: 'bearer',
        expires_at: null,
        user: { id: 'u', name: 'N', email: 'n@x.test', phone: null, created_at: 'x' },
        home: { server_id: A, name: 'H', role: 'owner' },
      },
      A,
    );
    fakeNetwork(() => B); // the address now belongs to another server
    await useAuthStore.getState().removeServer(A);
    expect(sent.filter((s) => s.auth !== undefined)).toEqual([]);
  });
});

describe('legacy token migration', () => {
  it('keeps the legacy token when the keychain answers false to the new write', async () => {
    await Keychain.setGenericPassword(A, 'tok-old', { service: 'smart-home.session' });
    mocked.setGenericPassword.mockResolvedValueOnce(false);
    await migrateLegacySession([A]);
    await expect(getToken(A)).resolves.toBe('tok-old'); // still readable through the fallback
    await migrateLegacySession([A]); // retried at the next start
    expect(await Keychain.getGenericPassword({ service: 'smart-home.session' })).toBe(false);
    expect(await Keychain.getGenericPassword({ service: `smart-home.session.${A}` })).toMatchObject(
      { password: 'tok-old' },
    );
  });

  it('after migration the signed-in user stays signed in on the active server and is not on others', async () => {
    await Keychain.setGenericPassword(A, 'tok-old', { service: 'smart-home.session' });
    await writeServers({ v: 1, activeServerId: A, servers: [entry(A, URL_A), entry(B, URL_B)] });
    await bootstrapApp();
    expect(useAuthStore.getState()).toMatchObject({
      status: 'signedIn',
      token: 'tok-old',
      tokenServerId: A,
    });
    await expect(getToken(B)).resolves.toBeNull();
  });

  it('a legacy token for the old server is never handed to another server through the fallback', async () => {
    await Keychain.setGenericPassword(A, 'tok-old', { service: 'smart-home.session' });
    await expect(getToken(B)).resolves.toBeNull();
    await expect(getToken(A.toUpperCase())).resolves.toBe('tok-old');
  });
});

describe('start-up with an upper-case server id in the saved list', () => {
  it('a saved upper-case id keeps its sign-in and the navigator condition tokenServerId === activeServerId holds', async () => {
    const upper = A.toUpperCase();
    await writeServers({ v: 1, activeServerId: upper, servers: [entry(upper, URL_A)] });
    await setToken(upper, 'tok-A');
    await bootstrapApp();
    const { tokenServerId, status } = useAuthStore.getState();
    expect(status).toBe('signedIn');
    // RootNavigator shows the splash for ever when these two differ.
    expect(tokenServerId).toBe(useServerStore.getState().activeServerId);
  });
});

describe('the orphan sweep', () => {
  it('does not delete the sign-in of a server saved after the sweep took its snapshot', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const real = mocked.getAllGenericPasswordServices.getMockImplementation();
    mocked.getAllGenericPasswordServices.mockImplementationOnce(async () => {
      await gate; // the native call is slow; the user adds and signs in to a server meanwhile
      return (real as () => Promise<string[]>)();
    });
    const sweep = sweepOrphanTokens([A]);
    await setToken(B, 'tok-B');
    release();
    await sweep;
    await expect(getToken(B)).resolves.toBe('tok-B');
  });

  it('keeps the legacy entry and unrelated services', async () => {
    await Keychain.setGenericPassword(A, 'old', { service: 'smart-home.session' });
    await Keychain.setGenericPassword('x', 'y', { service: 'smart-home.servers' });
    await setToken(X, 'orphan');
    await sweepOrphanTokens([A]);
    await expect(getToken(X)).resolves.toBeNull();
    expect(await Keychain.getGenericPassword({ service: 'smart-home.servers' })).toBeTruthy();
    expect(await Keychain.getGenericPassword({ service: 'smart-home.session' })).toBeTruthy();
  });
});

describe('the 20-server cap', () => {
  const fill = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      entry(
        `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        `http://10.0.0.${i + 1}:8000`,
      ),
    );

  it('at 20 servers a NEW server on an address already saved replaces that row and drops its token', async () => {
    const servers = fill(20);
    const victim = servers[3];
    await setToken(victim.id, 'tok-victim');
    useServerStore.setState({ servers, activeServerId: servers[0].id });
    fakeNetwork(() => null);
    const result = await useAuthStore
      .getState()
      .openServer({ serverId: X, baseUrl: victim.baseUrl } as never);
    expect(result).toBe('signedOut');
    expect(useServerStore.getState().servers).toHaveLength(20);
    await new Promise<void>((r) => setImmediate(() => r()));
    await expect(getToken(victim.id)).resolves.toBeNull();
  });

  it('at 20 servers a 21st address is refused before anything changes, keeping the session', async () => {
    const servers = fill(20);
    useServerStore.setState({ servers, activeServerId: servers[0].id });
    await setToken(servers[0].id, 'tok-0');
    useAuthStore.setState({ status: 'signedIn', token: 'tok-0', tokenServerId: servers[0].id });
    fakeNetwork(() => null);
    await expect(
      useAuthStore.getState().openServer({ serverId: X, baseUrl: 'http://10.9.9.9:8000' } as never),
    ).rejects.toBeDefined();
    expect(useAuthStore.getState()).toMatchObject({ status: 'signedIn', token: 'tok-0' });
    expect(sent).toEqual([]);
    expect(useServerStore.getState().activeServerId).toBe(servers[0].id);
  });
});
