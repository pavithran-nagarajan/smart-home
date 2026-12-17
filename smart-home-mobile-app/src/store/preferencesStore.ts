import { create } from 'zustand';

import {
  readPreferences,
  writePreferences,
  type Preferences,
} from '../preferences/preferencesStorage';
import type { ThemePreference } from '../theme/theme';

export type PreferencesStatus = 'booting' | 'ready';

export interface PreferencesState {
  status: PreferencesStatus;
  theme: ThemePreference;
  appLockEnabled: boolean;
  /** The one-time fingerprint offer has been shown on this phone. */
  appLockOffered: boolean;
  /** True when the last attempt to save a setting on the phone failed. */
  saveFailed: boolean;
  /** Read the saved settings. Never throws. */
  bootstrap: () => Promise<void>;
  /** Apply the choice at once, then save it. A failed save keeps the choice until the app closes. */
  setTheme: (preference: ThemePreference) => Promise<void>;
  /** Resolves true when the choice was saved on the phone, false when the save failed. */
  setAppLockEnabled: (enabled: boolean) => Promise<boolean>;
  markAppLockOffered: () => Promise<void>;
}

/** Writes run one after another, so a fast theme change and a lock change cannot interleave. */
let writeQueue: Promise<void> = Promise.resolve();

/**
 * Phone-level settings (design 003, 3.2; design 004, 4.3). Not cleared on sign-out, server switch
 * or server removal: they belong to the phone, not the account.
 */
export const usePreferencesStore = create<PreferencesState>((set, get) => {
  const snapshot = (): Preferences => ({
    theme: get().theme,
    appLock: { enabled: get().appLockEnabled, offered: get().appLockOffered },
  });

  /** Queue a write of the current full state; resolves when that write has finished. */
  const save = (): Promise<boolean> => {
    const preferences = snapshot();
    const run = writeQueue.then(async (): Promise<boolean> => {
      try {
        await writePreferences(preferences);
        set({ saveFailed: false });
        return true;
      } catch {
        set({ saveFailed: true });
        return false;
      }
    });
    writeQueue = run.then(() => undefined);
    return run;
  };

  return {
    status: 'booting',
    theme: 'dark',
    appLockEnabled: false,
    appLockOffered: false,
    saveFailed: false,

    bootstrap: async () => {
      const preferences = await readPreferences();
      set({
        theme: preferences.theme,
        appLockEnabled: preferences.appLock.enabled,
        appLockOffered: preferences.appLock.offered,
        status: 'ready',
      });
    },

    setTheme: (preference) => {
      set({ theme: preference });
      return save().then(() => undefined);
    },

    setAppLockEnabled: (enabled) => {
      set({ appLockEnabled: enabled });
      return save();
    },

    markAppLockOffered: () => {
      set({ appLockOffered: true });
      return save().then(() => undefined);
    },
  };
});
