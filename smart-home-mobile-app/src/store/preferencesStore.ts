import { create } from 'zustand';

import type { ThemePreference } from '../theme/theme';
import { readThemePreference, writeThemePreference } from '../theme/themePreferenceStorage';

export type PreferencesStatus = 'booting' | 'ready';

export interface PreferencesState {
  status: PreferencesStatus;
  theme: ThemePreference;
  /** True when the last attempt to save the choice on the phone failed. */
  saveFailed: boolean;
  /** Read the saved choice. Never throws. */
  bootstrap: () => Promise<void>;
  /** Apply the choice at once, then save it. A failed save keeps the choice until the app closes. */
  setTheme: (preference: ThemePreference) => Promise<void>;
}

/**
 * Phone-level settings (design 003, 3.2). Not cleared on sign-out or server switch: the theme
 * belongs to the phone, not the account.
 */
export const usePreferencesStore = create<PreferencesState>((set) => ({
  status: 'booting',
  theme: 'dark',
  saveFailed: false,

  bootstrap: async () => {
    const theme = await readThemePreference();
    set({ theme, status: 'ready' });
  },

  setTheme: async (preference) => {
    set({ theme: preference });
    try {
      await writeThemePreference(preference);
      set({ saveFailed: false });
    } catch {
      set({ saveFailed: true });
    }
  },
}));
