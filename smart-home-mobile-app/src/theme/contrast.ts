import type { Scheme, StateKey, Theme } from './theme';
import { STATE_KEYS } from './theme';

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.2 contrast ratio between two `#RRGGBB` colours. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export interface ContrastPair {
  name: string;
  foreground: (t: Theme) => string;
  background: (t: Theme) => string;
  /** 4.5 for text, 3 for icons and component boundaries. */
  min: number;
  /** Schemes the pair applies to (default both). */
  schemes?: Scheme[];
}

const TEXT_BACKGROUNDS = ['background', 'surface', 'surfaceRaised'] as const;

function onEach(fg: 'textPrimary' | 'textSecondary' | 'primaryText' | 'alertText'): ContrastPair[] {
  return TEXT_BACKGROUNDS.map((bg) => ({
    name: `${fg} on ${bg}`,
    foreground: (t) => t.colors[fg],
    background: (t) => t.colors[bg],
    min: 4.5,
  }));
}

function pair(
  fg: keyof Theme['colors'],
  bg: keyof Theme['colors'],
  min: number,
  schemes?: Scheme[],
): ContrastPair {
  return {
    name: `${fg} on ${bg}`,
    foreground: (t) => t.colors[fg],
    background: (t) => t.colors[bg],
    min,
    schemes,
  };
}

const STATES_ON_RAISED: StateKey[] = ['lightOn', 'cooling', 'heating', 'secure', 'alert'];

export const CONTRAST_PAIRS: ContrastPair[] = [
  ...onEach('textPrimary'),
  ...onEach('textSecondary'),
  ...onEach('primaryText'),
  pair('primaryText', 'primaryContainer', 4.5),
  pair('onPrimaryFill', 'primaryFill', 4.5),
  pair('onPrimaryFill', 'primaryFillPressed', 4.5),
  ...onEach('alertText'),
  pair('onAlertFill', 'alertFill', 4.5),
  pair('onAlertFill', 'alertFillPressed', 4.5),
  pair('textPrimary', 'alertContainer', 4.5),
  pair('alertText', 'alertContainer', 4.5),
  pair('textPrimary', 'primaryContainer', 4.5),
  {
    name: 'stateText.secure on secureContainer',
    foreground: (t) => t.stateText.secure,
    background: (t) => t.colors.secureContainer,
    min: 4.5,
  },
  pair('soonText', 'soonContainer', 4.5),
  ...STATES_ON_RAISED.map((key): ContrastPair => ({
    name: `stateText.${key} on surfaceRaised`,
    foreground: (t) => t.stateText[key],
    background: (t) => t.colors.surfaceRaised,
    min: 4.5,
  })),
  {
    name: 'stateText.deviceOff on surface (icon)',
    foreground: (t) => t.stateText.deviceOff,
    background: (t) => t.colors.surface,
    min: 3,
  },
  ...STATE_KEYS.map((key): ContrastPair => ({
    name: `stateText.${key} on stateContainer.${key}`,
    foreground: (t) => t.stateText[key],
    background: (t) => t.stateContainer[key],
    min: 3, // icon tile glyph (design 2.6: icons need 3:1)
  })),
  pair('outlineStrong', 'background', 3),
  pair('outlineStrong', 'surface', 3),
  pair('primary', 'surface', 3),
  pair('thumb', 'surface', 3, ['dark']),
];
