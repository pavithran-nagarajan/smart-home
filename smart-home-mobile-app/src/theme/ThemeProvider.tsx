import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import { usePreferencesStore } from '../store/preferencesStore';
import { DARK_THEME, LIGHT_THEME, type Scheme, type Theme, type ThemePreference } from './theme';

const ThemeContext = createContext<Theme>(DARK_THEME);

interface ThemeProviderProps {
  /** Forces a theme (tests, the design preview). Only the root provider omits it. */
  scheme?: Scheme;
  children: ReactNode;
}

export function ThemeProvider({ scheme, children }: ThemeProviderProps) {
  const preference = usePreferencesStore((state) => state.theme);
  const system = useColorScheme();

  // Anything that is not 'light' (null, 'unspecified') resolves to dark, the default.
  const resolved: Scheme =
    scheme ?? (preference === 'system' ? (system === 'light' ? 'light' : 'dark') : preference);

  const isRoot = scheme === undefined;
  useEffect(() => {
    if (!isRoot || typeof Appearance.setColorScheme !== 'function') return;
    // Makes native Alerts, the keyboard and the window follow the app's theme.
    Appearance.setColorScheme(preference === 'system' ? 'auto' : preference);
  }, [isRoot, preference]);

  const theme = useMemo(() => (resolved === 'dark' ? DARK_THEME : LIGHT_THEME), [resolved]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}

export function useThemePreference(): {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => Promise<void>;
  saveFailed: boolean;
} {
  const preference = usePreferencesStore((state) => state.theme);
  const setPreference = usePreferencesStore((state) => state.setTheme);
  const saveFailed = usePreferencesStore((state) => state.saveFailed);
  return { preference, setPreference, saveFailed };
}
