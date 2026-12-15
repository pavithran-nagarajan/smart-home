import * as FileSystem from 'expo-file-system';

import { usePreferencesStore } from '../../src/store/preferencesStore';
import { readThemePreference, writeThemePreference } from '../../src/theme/themePreferenceStorage';

const fs = FileSystem as unknown as {
  __files: Map<string, string>;
  __failures: { read: boolean; write: boolean };
  __reset: () => void;
};
const FILE_URI = 'file:///document/preferences.json';

beforeEach(() => {
  fs.__reset();
  usePreferencesStore.setState({ status: 'booting', theme: 'dark', saveFailed: false });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('theme preference storage', () => {
  it('gives dark when the file does not exist', async () => {
    expect(await readThemePreference()).toBe('dark');
  });

  it.each(['dark', 'light', 'system'] as const)('round-trips %s', async (value) => {
    await writeThemePreference(value);
    expect(JSON.parse(fs.__files.get(FILE_URI) ?? '')).toEqual({ v: 1, theme: value });
    expect(await readThemePreference()).toBe(value);
  });

  it.each([
    ['corrupt JSON', '{not json'],
    ['wrong shape', JSON.stringify({ theme: 'light' })],
    ['unknown theme', JSON.stringify({ v: 1, theme: 'purple' })],
    ['wrong version', JSON.stringify({ v: 2, theme: 'light' })],
  ])('gives dark for %s', async (_name, content) => {
    fs.__files.set(FILE_URI, content);
    expect(await readThemePreference()).toBe('dark');
  });

  it('gives dark when reading throws', async () => {
    fs.__files.set(FILE_URI, JSON.stringify({ v: 1, theme: 'light' }));
    fs.__failures.read = true;
    expect(await readThemePreference()).toBe('dark');
  });

  it('rethrows a write error', async () => {
    fs.__failures.write = true;
    await expect(writeThemePreference('light')).rejects.toThrow('write failed');
  });

  it('overwrites a corrupt file with the next choice', async () => {
    fs.__files.set(FILE_URI, '{not json');
    await writeThemePreference('light');
    expect(await readThemePreference()).toBe('light');
  });
});

describe('preferencesStore', () => {
  it('bootstrap reads the saved choice and becomes ready', async () => {
    await writeThemePreference('system');
    await usePreferencesStore.getState().bootstrap();
    expect(usePreferencesStore.getState()).toMatchObject({ status: 'ready', theme: 'system' });
  });

  it('bootstrap never throws and falls back to dark', async () => {
    fs.__files.set(FILE_URI, JSON.stringify({ v: 1, theme: 'light' }));
    fs.__failures.read = true;
    await expect(usePreferencesStore.getState().bootstrap()).resolves.toBeUndefined();
    expect(usePreferencesStore.getState()).toMatchObject({ status: 'ready', theme: 'dark' });
  });

  it('setTheme updates the state before the write resolves', async () => {
    const pending = usePreferencesStore.getState().setTheme('light');
    expect(usePreferencesStore.getState().theme).toBe('light');
    await pending;
    expect(JSON.parse(fs.__files.get(FILE_URI) ?? '')).toEqual({ v: 1, theme: 'light' });
    expect(usePreferencesStore.getState().saveFailed).toBe(false);
  });

  it('a failed write sets saveFailed and keeps the choice', async () => {
    fs.__failures.write = true;
    await usePreferencesStore.getState().setTheme('light');
    expect(usePreferencesStore.getState()).toMatchObject({ theme: 'light', saveFailed: true });
  });

  it('a later successful write clears saveFailed', async () => {
    fs.__failures.write = true;
    await usePreferencesStore.getState().setTheme('light');
    fs.__failures.write = false;
    await usePreferencesStore.getState().setTheme('dark');
    expect(usePreferencesStore.getState()).toMatchObject({ theme: 'dark', saveFailed: false });
  });
});
