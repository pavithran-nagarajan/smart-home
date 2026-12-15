import type { ComponentRef, Ref } from 'react';
import { Text, type TextProps } from 'react-native';

import { useTheme } from '../theme/ThemeProvider';
import type { StateKey, Theme, TypeVariant } from '../theme/theme';

export type TextColor =
  | 'textPrimary'
  | 'textSecondary'
  | 'primaryText'
  | 'alertText'
  | 'onPrimaryFill'
  | 'onAlertFill'
  | 'soonText'
  | `state.${StateKey}`;

/** Maps a `TextColor` name to a colour of the theme (`state.*` reads `stateText`). */
export function resolveTextColor(theme: Theme, color: TextColor): string {
  if (color.startsWith('state.')) return theme.stateText[color.slice(6) as StateKey];
  return theme.colors[color as Exclude<TextColor, `state.${StateKey}`>];
}

/** The instance type of the text host, for refs (accessibility focus). */
export type AppTextRef = ComponentRef<typeof Text>;

export interface AppTextProps extends TextProps {
  variant?: TypeVariant;
  color?: TextColor;
  ref?: Ref<AppTextRef>;
}

/**
 * The only way screens draw text (design 003, 4.1). Applies the variant and colour from the
 * theme and caps font scaling per variant. `style` is for layout only (margins, alignment).
 */
export default function AppText({
  variant = 'body',
  color = 'textPrimary',
  style,
  children,
  ...rest
}: AppTextProps) {
  const theme = useTheme();
  const { maxFontSizeMultiplier, ...typeStyle } = theme.type[variant];
  return (
    <Text
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      {...rest}
      style={[typeStyle, { color: resolveTextColor(theme, color) }, style]}
    >
      {children}
    </Text>
  );
}
