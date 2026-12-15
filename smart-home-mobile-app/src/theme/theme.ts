import type { TextStyle } from 'react-native';

import {
  PALETTE,
  STATE_COLORS,
  STATE_TEXT_COLORS,
  type ColorToken,
  type Scheme,
  type StateKey,
} from './palette';
import {
  border,
  opacity,
  radius,
  size,
  space,
  typeScale,
  type TypeStyle,
  type TypeVariant,
} from './tokens';

export type { Scheme, StateKey, ColorToken, TypeVariant };
export type ThemePreference = 'dark' | 'light' | 'system';

export const STATE_KEYS: readonly StateKey[] = [
  'lightOn',
  'cooling',
  'heating',
  'secure',
  'alert',
  'deviceOff',
];

export interface Theme {
  scheme: Scheme;
  colors: Record<ColorToken, string>;
  state: Record<StateKey, string>;
  stateText: Record<StateKey, string>;
  stateContainer: Record<StateKey, string>;
  glow: Record<StateKey, string>;
  elevation: { card?: string; sheet?: string };
  type: Record<TypeVariant, TypeStyle>;
  space: typeof space;
  radius: typeof radius;
  size: typeof size;
  border: typeof border;
  opacity: typeof opacity;
}

function parseHex(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

function toHex(channels: [number, number, number]): string {
  return `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** `a * foreground + (1 - a) * background`, rounded per channel, as `#RRGGBB`. */
export function mix(foreground: string, background: string, a: number): string {
  const f = parseHex(foreground);
  const b = parseHex(background);
  return toHex(
    [0, 1, 2].map((i) => Math.round(f[i] * a + b[i] * (1 - a))) as [number, number, number],
  );
}

/** `#RRGGBB` and an alpha as a CSS `rgba(R, G, B, a)` string (alpha with two decimals). */
export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

/** A type variant as a plain text style (without the font scaling cap), for `TextInput`s. */
export function textStyle(theme: Theme, variant: TypeVariant): TextStyle {
  const { maxFontSizeMultiplier: _cap, ...style } = theme.type[variant];
  return style;
}

export function buildTheme(scheme: Scheme): Theme {
  const colors = PALETTE[scheme];
  const dark = scheme === 'dark';
  const mixAmount = dark ? 0.16 : 0.14;
  const state = STATE_COLORS;

  const stateContainer = {} as Record<StateKey, string>;
  const glow = {} as Record<StateKey, string>;
  for (const key of STATE_KEYS) {
    stateContainer[key] = mix(state[key], colors.surface, mixAmount);
    glow[key] = dark
      ? `0px 0px 24px 0px ${rgba(state[key], 0.35)}`
      : `0px 4px 16px 0px ${rgba(state[key], 0.3)}`;
  }

  return {
    scheme,
    colors,
    state,
    stateText: STATE_TEXT_COLORS[scheme],
    stateContainer,
    glow,
    elevation: dark
      ? { card: undefined, sheet: undefined }
      : {
          card: `0px 1px 3px 0px ${rgba('#0F1419', 0.08)}`,
          sheet: `0px -4px 24px 0px ${rgba('#0F1419', 0.16)}`,
        },
    type: typeScale,
    space,
    radius,
    size,
    border,
    opacity,
  };
}

export const DARK_THEME: Theme = buildTheme('dark');
export const LIGHT_THEME: Theme = buildTheme('light');
