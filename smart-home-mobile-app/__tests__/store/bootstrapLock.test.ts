import * as FileSystem from 'expo-file-system';

import { useAppLockStore } from '../../src/applock/appLockStore';
import { writePreferences } from '../../src/preferences/preferencesStorage';
import { bootstrapApp, storesReady } from '../../src/store/bootstrap';
import { usePreferencesStore } from '../../src/store/preferencesStore';
import { resetStoresReady } from '../../src/store/storesReady';

const fs = FileSystem as unknown as { __reset: () => void };

beforeEach(() => {
  fs.__reset();
  resetStoresReady();
  usePreferencesStore.setState({ status: 'booting', theme: 'dark', appLockEnabled: false });
  useAppLockStore.setState({ phase: 'off', everUnlocked: false });
});

describe('bootstrapApp and the app lock', () => {
  it('starts the lock locked when the stored setting is on', async () => {
    await writePreferences({ theme: 'dark', appLock: { enabled: true, offered: true } });
    await bootstrapApp();
    expect(useAppLockStore.getState()).toMatchObject({ phase: 'locked', everUnlocked: false });
  });

  it('starts with no lock when the setting is off or the file is missing', async () => {
    await bootstrapApp();
    expect(useAppLockStore.getState()).toMatchObject({ phase: 'off', everUnlocked: true });
  });

  it('storesReady resolves once the servers and the sign-in have been read', async () => {
    let ready = false;
    void storesReady().then(() => (ready = true));
    await Promise.resolve();
    expect(ready).toBe(false);
    await bootstrapApp();
    await storesReady();
    expect(ready).toBe(true);
  });
});
