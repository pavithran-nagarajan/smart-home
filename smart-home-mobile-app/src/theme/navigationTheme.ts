import type { Theme as NavigationTheme } from '@react-navigation/native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

import type { Theme } from './theme';

/** Android picks the face by family name, so `fontWeight` stays 'normal' (ADR 0010). */
function font(fontFamily: string) {
  return { fontFamily, fontWeight: 'normal' as const };
}

export function toNavigationTheme(theme: Theme): NavigationTheme {
  return {
    dark: theme.scheme === 'dark',
    colors: {
      primary: theme.colors.primaryText,
      background: theme.colors.background,
      card: theme.colors.surface,
      text: theme.colors.textPrimary,
      border: theme.colors.outline,
      notification: theme.colors.alertText,
    },
    fonts: {
      regular: font('Inter_400Regular'),
      medium: font('Inter_500Medium'),
      bold: font('Inter_600SemiBold'),
      heavy: font('Inter_700Bold'),
    },
  };
}

/** `screenOptions` for every native stack (design 003, 3.4). */
export function stackScreenOptions(theme: Theme): NativeStackNavigationOptions {
  return {
    headerStyle: { backgroundColor: theme.colors.background },
    headerTintColor: theme.colors.textPrimary,
    headerTitleStyle: {
      fontFamily: theme.type.cardTitle.fontFamily,
      fontSize: theme.type.cardTitle.fontSize,
    },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: theme.colors.background },
  };
}
