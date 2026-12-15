import { useMemo } from 'react';
import { StyleSheet, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

import { useTheme } from './ThemeProvider';
import type { Theme } from './theme';

type Style = ViewStyle | TextStyle | ImageStyle;

/** `const useStyles = makeStyles(t => ({ ... }))` at module level; `useStyles()` in the body. */
export const makeStyles = <T extends Record<string, Style>>(factory: (t: Theme) => T) =>
  function useStyles(): T {
    const theme = useTheme();
    return useMemo(() => StyleSheet.create(factory(theme)), [theme]);
  };
