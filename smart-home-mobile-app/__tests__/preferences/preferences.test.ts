import * as FileSystem from 'expo-file-system';

import { readPreferences, writePreferences } from '../../src/preferences/preferencesStorage';
import { usePreferencesStore } from '../../src/store/preferencesStore';

const fs = FileSystem as unknown as {
  __files: Map<string, string>;
  __failures: { read: boolean; write: boolean; move: boolean };
  __reset: () => void;
};
const FILE_URI = 'file:///document/preferences.json';
const LOCK_OFF = { enabled: false, offered: false };

const stored = () => JSON.parse(fs.__files.get(FILE_URI) ?? 'null') as unknown;

beforeEach(() => {
  fs.__reset();
  usePreferencesStore.setState({
    status: 'booting',
    theme: 'dark',
    appLockEnabled: false,
    appLockOffered: false,
    saveFailed: false,
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('preferences storage', () => {
  it('gives the defaults when the file does not exist', async () => {
    expect(await readPreferences()).toEqual({ theme: 'dark', appLock: LOCK_OFF });
  });

  it.each(['dark', 'light', 'system'] as const)('round-trips the theme %s', async (theme) => {
    await writePreferences({ theme, appLock: LOCK_OFF });
    expect(stored()).toEqual({ v: 1, theme, appLock: LOCK_OFF });
    expect(await readPreferences()).toEqual({ theme, appLock: LOCK_OFF });
  });

  it('round-trips the app lock choice', async () => {
    await writePreferences({ theme: 'light', appLock: { enabled: true, offered: true } });
    expect(await readPreferences()).toEqual({
      theme: 'light',
      appLock: { enabled: true, offered: true },
    });
  });

  it('reads an old file without appLock as lock off, not offered, and keeps the theme', async () => {
    fs.__files.set(FILE_URI, JSON.stringify({ v: 1, theme: 'light' }));
    expect(await readPreferences()).toEqual({ theme: 'light', appLock: LOCK_OFF });
  });

  it.each([
    ['a non-object appLock', 'yes'],
    ['a missing field', { enabled: true }],
    ['a wrong field type', { enabled: 'true', offered: false }],
  ])('keeps the theme and fails closed (lock on) when appLock is %s', async (_name, appLock) => {
    fs.__files.set(FILE_URI, JSON.stringify({ v: 1, theme: 'system', appLock }));
    expect(await readPreferences()).toEqual({
      theme: 'system',
      appLock: { enabled: true, offered: true },
    });
  });

  it('keeps the app lock when the theme is bad', async () => {
    fs.__files.set(
      FILE_URI,
      JSON.stringify({ v: 1, theme: 'purple', appLock: { enabled: true, offered: true } }),
    );
    expect(await readPreferences()).toEqual({
      theme: 'dark',
      appLock: { enabled: true, offered: true },
    });
  });

  it.each([
    ['corrupt JSON', '{not json'],
    ['wrong shape', JSON.stringify({ theme: 'light' })],
    ['not an object', JSON.stringify('light')],
    ['null', 'null'],
    [
      'wrong version',
      JSON.stringify({ v: 2, theme: 'light', appLock: { enabled: true, offered: true } }),
    ],
  ])('gives all defaults for %s', async (_name, content) => {
    fs.__files.set(FILE_URI, content);
    expect(await readPreferences()).toEqual({ theme: 'dark', appLock: LOCK_OFF });
  });

  it('gives the defaults when reading throws', async () => {
    fs.__files.set(FILE_URI, JSON.stringify({ v: 1, theme: 'light' }));
    fs.__failures.read = true;
    expect(await readPreferences()).toEqual({ theme: 'dark', appLock: LOCK_OFF });
  });

  it('rethrows a write error', async () => {
    fs.__failures.write = true;
    await expect(writePreferences({ theme: 'light', appLock: LOCK_OFF })).rejects.toThrow(
      'write failed',
    );
  });

  it('overwrites a corrupt file with the next choice', async () => {
    fs.__files.set(FILE_URI, '{not json');
    await writePreferences({ theme: 'light', appLock: LOCK_OFF });
    expect((await readPreferences()).theme).toBe('light');
  });
});

describe('preferencesStore', () => {
  it('bootstrap reads the saved settings and becomes ready', async () => {
    await writePreferences({ theme: 'system', appLock: { enabled: true, offered: true } });
    await usePreferencesStore.getState().bootstrap();
    expect(usePreferencesStore.getState()).toMatchObject({
      status: 'ready',
      theme: 'system',
      appLockEnabled: true,
      appLockOffered: true,
    });
  });

  it('bootstrap never throws and falls back to the defaults', async () => {
    fs.__files.set(FILE_URI, JSON.stringify({ v: 1, theme: 'light' }));
    fs.__failures.read = true;
    await expect(usePreferencesStore.getState().bootstrap()).resolves.toBeUndefined();
    expect(usePreferencesStore.getState()).toMatchObject({
      status: 'ready',
      theme: 'dark',
      appLockEnabled: false,
      appLockOffered: false,
    });
  });

  it('setTheme updates the state before the write resolves', async () => {
    const pending = usePreferencesStore.getState().setTheme('light');
    expect(usePreferencesStore.getState().theme).toBe('light');
    await pending;
    expect(stored()).toEqual({ v: 1, theme: 'light', appLock: LOCK_OFF });
    expect(usePreferencesStore.getState().saveFailed).toBe(false);
  });

  it('setAppLockEnabled and markAppLockOffered update the state at once and save', async () => {
    const first = usePreferencesStore.getState().setAppLockEnabled(true);
    expect(usePreferencesStore.getState().appLockEnabled).toBe(true);
    await first;
    expect(stored()).toEqual({ v: 1, theme: 'dark', appLock: { enabled: true, offered: false } });
    const second = usePreferencesStore.getState().markAppLockOffered();
    expect(usePreferencesStore.getState().appLockOffered).toBe(true);
    await second;
    expect(stored()).toEqual({ v: 1, theme: 'dark', appLock: { enabled: true, offered: true } });
  });

  it('a theme change after a lock change keeps both', async () => {
    await usePreferencesStore.getState().setAppLockEnabled(true);
    await usePreferencesStore.getState().setTheme('light');
    expect(stored()).toEqual({ v: 1, theme: 'light', appLock: { enabled: true, offered: false } });
  });

  it('fast changes are written one after another, in order, each with the full state', async () => {
    const writes: unknown[] = [];
    const proto = FileSystem.File.prototype as unknown as {
      write: (this: unknown, content: string) => Promise<void>;
    };
    const realWrite = proto.write;
    jest.spyOn(proto, 'write').mockImplementation(async function (this: unknown, content) {
      writes.push(JSON.parse(content));
      return realWrite.call(this, content);
    });
    const store = usePreferencesStore.getState();
    await Promise.all([
      store.setTheme('light'),
      store.setAppLockEnabled(true),
      store.markAppLockOffered(),
    ]);
    expect(writes).toEqual([
      { v: 1, theme: 'light', appLock: LOCK_OFF },
      { v: 1, theme: 'light', appLock: { enabled: true, offered: false } },
      { v: 1, theme: 'light', appLock: { enabled: true, offered: true } },
    ]);
    expect(stored()).toEqual({ v: 1, theme: 'light', appLock: { enabled: true, offered: true } });
  });

  it('a failed write sets saveFailed and keeps the choice, for either setting', async () => {
    fs.__failures.write = true;
    await usePreferencesStore.getState().setTheme('light');
    expect(usePreferencesStore.getState()).toMatchObject({ theme: 'light', saveFailed: true });
    await usePreferencesStore.getState().setAppLockEnabled(true);
    expect(usePreferencesStore.getState()).toMatchObject({
      appLockEnabled: true,
      saveFailed: true,
    });
  });

  it('a later successful write clears saveFailed', async () => {
    fs.__failures.write = true;
    await usePreferencesStore.getState().setTheme('light');
    fs.__failures.write = false;
    await usePreferencesStore.getState().setTheme('dark');
    expect(usePreferencesStore.getState()).toMatchObject({ theme: 'dark', saveFailed: false });
  });

  it('uses the finished temporary file when preferences.json is missing', async () => {
    fs.__files.set(
      'file:///document/preferences.json.tmp',
      JSON.stringify({ v: 1, theme: 'light', appLock: { enabled: true, offered: true } }),
    );
    expect(await readPreferences()).toEqual({
      theme: 'light',
      appLock: { enabled: true, offered: true },
    });
  });

  it('uses the temporary file when preferences.json is unparsable', async () => {
    fs.__files.set(FILE_URI, '{"v":1,"them');
    fs.__files.set(
      'file:///document/preferences.json.tmp',
      JSON.stringify({ v: 1, theme: 'system', appLock: { enabled: true, offered: false } }),
    );
    expect(await readPreferences()).toEqual({
      theme: 'system',
      appLock: { enabled: true, offered: false },
    });
  });

  it('writes through the temporary file and leaves none behind', async () => {
    await writePreferences({ theme: 'light', appLock: LOCK_OFF });
    expect(fs.__files.has('file:///document/preferences.json.tmp')).toBe(false);
    expect(stored()).toMatchObject({ theme: 'light' });
  });

  it('keeps the old preferences.json when the move fails', async () => {
    await writePreferences({ theme: 'light', appLock: LOCK_OFF });
    fs.__failures.move = true;
    await expect(writePreferences({ theme: 'dark', appLock: LOCK_OFF })).rejects.toThrow();
    expect(stored()).toMatchObject({ theme: 'light' });
  });
});
