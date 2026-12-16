import type { TextStyle } from 'react-native';

// Spacing, radii, sizes, opacity and typography. Design 003, 2.2 and 2.4.

export const space = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  screen: 16,
  cardGap: 12,
  // Pill only.
  hair: 2,
  pillX: 12,
} as const;

export const radius = {
  card: 20,
  button: 14,
  input: 14,
  sheet: 28,
  tile: 12,
  pill: 999,
  tabPill: 16,
} as const;

export const size = {
  touch: 48,
  icon: 24,
  iconTile: 40,
  iconTileLarge: 56,
  dot: 8,
  input: 52,
  tabBar: 64,
  tabPillWidth: 64,
  tabPillHeight: 32,
  sheetHandleWidth: 32,
  sheetHandleHeight: 4,
  sliderTrack: 8,
  sliderThumb: 28,
  dial: 240,
  dialTickWidth: 4,
  dialTickLength: 14,
  navCardMin: 132,
  deviceCardMin: 148,
  listRowMin: 72,
  row: 56,
  splashLogo: 96,
  textColumnMax: 320,
} as const;

export const border = { hairline: 1, focus: 2 } as const;

export const opacity = { disabled: 0.5, pressed: 0.7 } as const;

export type TypeVariant =
  'display' | 'title' | 'cardTitle' | 'body' | 'bodyStrong' | 'label' | 'caption' | 'captionStrong';

export type TypeStyle = TextStyle & { maxFontSizeMultiplier: number };

function variant(
  fontFamily: string,
  fontSize: number,
  lineHeight: number,
  letterSpacing: number,
  maxFontSizeMultiplier: number,
): TypeStyle {
  return {
    fontFamily,
    fontSize,
    lineHeight,
    letterSpacing,
    includeFontPadding: false,
    maxFontSizeMultiplier,
  };
}

export const INTER_FAMILIES = [
  'Inter_400Regular',
  'Inter_500Medium',
  'Inter_600SemiBold',
  'Inter_700Bold',
] as const;

export const ICON_FAMILY = 'MaterialSymbolsRounded';
export const ICON_FAMILY_FILLED = 'MaterialSymbolsRoundedFilled';

export const typeScale: Record<TypeVariant, TypeStyle> = {
  display: variant('Inter_700Bold', 28, 34, -0.3, 1.3),
  title: variant('Inter_600SemiBold', 22, 28, -0.2, 1.3),
  cardTitle: variant('Inter_600SemiBold', 18, 24, 0, 1.4),
  body: variant('Inter_400Regular', 16, 24, 0, 1.5),
  bodyStrong: variant('Inter_600SemiBold', 16, 24, 0, 1.5),
  label: variant('Inter_500Medium', 14, 20, 0, 1.5),
  caption: variant('Inter_500Medium', 12, 16, 0.2, 1.3),
  captionStrong: variant('Inter_600SemiBold', 12, 16, 0.2, 1.3),
};

/** The icon font faces (outlined and filled), as ready-made text styles. */
export const iconFontStyle = {
  outline: { fontFamily: ICON_FAMILY },
  filled: { fontFamily: ICON_FAMILY_FILLED },
} as const;
