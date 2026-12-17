import * as FileSystem from 'expo-file-system';

import { readPreferences } from '../../src/preferences/preferencesStorage';
import { usePreferencesStore } from '../../src/store/preferencesStore';

// Tester additions: damaged files, the upgrade from the theme-only file, and slow/failing writes.
const fs = FileSystem as unknown as {
  __files: Map<string, string>;
  __failures: { read: boolean; write: boolean };
  __reset: () => void;
};
const URI = 'file:///document/preferences.json';
const DEFAULTS = { theme: 'dark', appLock: { enabled: false, offered: false } };
const stored = () => JSON.parse(fs.__files.get(URI) ?? 'null') as unknown;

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

describe('damaged preferences.json never throws and never loses the other setting', () => {
  it.each([
    ['empty', ''],
    ['null', 'null'],
    ['an array', '[]'],
    ['a string', '"dark"'],
    ['a number', '7'],
    ['truncated', '{"v":1,"theme":"lig'],
    ['binary junk', '\u0000\u0001\u0002�'],
    ['a future version', JSON.stringify({ v: 2, theme: 'light' })],
    ['no version', JSON.stringify({ theme: 'light' })],
  ])('%s gives the defaults', async (_name, text) => {
    fs.__files.set(URI, text);
    await expect(readPreferences()).resolves.toEqual(DEFAULTS);
  });

  it.each([
    ['null appLock', null],
    ['an array', []],
    ['extra keys only', { x: 1 }],
    ['a number for offered', { enabled: true, offered: 1 }],
  ])('%s keeps the theme and fails closed: the lock reads as on', async (_name, appLock) => {
    fs.__files.set(URI, JSON.stringify({ v: 1, theme: 'light', appLock }));
    await expect(readPreferences()).resolves.toEqual({
      theme: 'light',
      appLock: { enabled: true, offered: true },
    });
  });

  it('unknown extra keys are ignored and dropped on the next write', async () => {
    fs.__files.set(
      URI,
      JSON.stringify({
        v: 1,
        theme: 'system',
        appLock: { enabled: true, offered: true, z: 1 },
        q: 1,
      }),
    );
    await usePreferencesStore.getState().bootstrap();
    expect(usePreferencesStore.getState()).toMatchObject({
      theme: 'system',
      appLockEnabled: true,
      appLockOffered: true,
    });
    await usePreferencesStore.getState().setTheme('dark');
    expect(stored()).toEqual({ v: 1, theme: 'dark', appLock: { enabled: true, offered: true } });
  });

  it('an unreadable file at start gives defaults and the store still becomes ready', async () => {
    fs.__files.set(URI, '{"v":1,"theme":"light"}');
    fs.__failures.read = true;
    await usePreferencesStore.getState().bootstrap();
    expect(usePreferencesStore.getState()).toMatchObject({ status: 'ready', theme: 'dark' });
  });
});

describe('upgrading the file written by the theme-only version', () => {
  it.each(['dark', 'light', 'system'] as const)(
    'keeps theme %s when the lock is switched on, and writes the lock beside it',
    async (theme) => {
      fs.__files.set(URI, JSON.stringify({ v: 1, theme })); // exactly what commit bd8b57d wrote
      await usePreferencesStore.getState().bootstrap();
      expect(usePreferencesStore.getState()).toMatchObject({
        theme,
        appLockEnabled: false,
        appLockOffered: false,
      });
      await usePreferencesStore.getState().setAppLockEnabled(true);
      expect(stored()).toEqual({ v: 1, theme, appLock: { enabled: true, offered: false } });
    },
  );

  it('answering the offer before choosing a theme keeps the old theme', async () => {
    fs.__files.set(URI, JSON.stringify({ v: 1, theme: 'light' }));
    await usePreferencesStore.getState().bootstrap();
    await usePreferencesStore.getState().markAppLockOffered();
    expect(stored()).toEqual({ v: 1, theme: 'light', appLock: { enabled: false, offered: true } });
  });
});

describe('the write queue', () => {
  function slowWrites(delays: number[]) {
    const finished: string[] = [];
    const proto = FileSystem.File.prototype as unknown as {
      write: (this: unknown, content: string) => Promise<void>;
    };
    const realWrite = proto.write;
    let call = 0;
    jest.spyOn(proto, 'write').mockImplementation(async function (this: unknown, content) {
      const delay = delays[call++] ?? 0;
      await new Promise((resolve) => setTimeout(resolve, delay));
      await realWrite.call(this, content);
      finished.push(content);
    });
    return finished;
  }

  it('a slow first write cannot finish after a fast second one (last choice wins on disk)', async () => {
    const finished = slowWrites([40, 0, 0]);
    const store = usePreferencesStore.getState();
    await Promise.all([
      store.setTheme('light'),
      store.setAppLockEnabled(true),
      store.setAppLockEnabled(false),
    ]);
    expect(finished.map((c) => JSON.parse(c))).toEqual([
      { v: 1, theme: 'light', appLock: { enabled: false, offered: false } },
      { v: 1, theme: 'light', appLock: { enabled: true, offered: false } },
      { v: 1, theme: 'light', appLock: { enabled: false, offered: false } },
    ]);
    expect(stored()).toEqual({ v: 1, theme: 'light', appLock: { enabled: false, offered: false } });
  });

  it('a failing write does not block the writes queued behind it', async () => {
    const proto = FileSystem.File.prototype as unknown as {
      write: (this: unknown, content: string) => Promise<void>;
    };
    jest.spyOn(proto, 'write').mockRejectedValueOnce(new Error('disk full'));
    const store = usePreferencesStore.getState();
    const first = store.setTheme('light');
    const second = store.setAppLockEnabled(true);
    await Promise.all([first, second]);
    expect(stored()).toEqual({ v: 1, theme: 'light', appLock: { enabled: true, offered: false } });
    expect(usePreferencesStore.getState().saveFailed).toBe(false);
  });

  it('a failure after a success flags saveFailed but keeps the choice in memory', async () => {
    await usePreferencesStore.getState().setAppLockEnabled(true);
    fs.__failures.write = true;
    await usePreferencesStore.getState().setAppLockEnabled(false);
    expect(usePreferencesStore.getState()).toMatchObject({
      appLockEnabled: false,
      saveFailed: true,
    });
    expect(stored()).toMatchObject({ appLock: { enabled: true } }); // disk still says on
  });

  it('the store promise resolves (never rejects) when the write fails', async () => {
    fs.__failures.write = true;
    await expect(usePreferencesStore.getState().setTheme('light')).resolves.toBeUndefined();
  });
});
