import { PALETTE, STATE_COLORS, STATE_TEXT_COLORS } from '../../src/theme/palette';
import { DARK_THEME, LIGHT_THEME, buildTheme, mix, rgba } from '../../src/theme/theme';
import { border, opacity, radius, size, space, typeScale } from '../../src/theme/tokens';

describe('palette', () => {
  it('keeps the requirement values for fills, tracks and states', () => {
    expect(PALETTE.dark.background).toBe('#0F1419');
    expect(PALETTE.dark.surface).toBe('#1A2129');
    expect(PALETTE.dark.primary).toBe('#4FA3D1');
    expect(PALETTE.light.background).toBe('#F5F7FA');
    expect(PALETTE.light.surface).toBe('#FFFFFF');
    expect(PALETTE.light.primary).toBe('#2B7FB0');
    expect(STATE_COLORS).toEqual({
      lightOn: '#F5B544',
      cooling: '#4FC3D9',
      heating: '#F07A4A',
      secure: '#4CAF7D',
      alert: '#E5534B',
      deviceOff: '#5A6573',
    });
  });

  it('uses the adjusted values from design 2.1', () => {
    expect(PALETTE.light.surfaceRaised).toBe('#EEF2F6');
    expect(PALETTE.light.primaryText).toBe('#22709E');
    expect(PALETTE.light.primaryFill).toBe('#22709E');
    expect(PALETTE.dark.onPrimaryFill).toBe('#0F1419');
    expect(PALETTE.dark.alertText).toBe('#F26B63');
    expect(PALETTE.light.alertText).toBe('#C23A33');
    expect(PALETTE.light.alertFill).toBe('#C23A33');
    expect(PALETTE.dark.onAlertFill).toBe('#0F1419');
    expect(STATE_TEXT_COLORS.light.lightOn).toBe('#8A5A00');
    expect(STATE_TEXT_COLORS.dark.deviceOff).toBe(PALETTE.dark.textSecondary);
    expect(STATE_TEXT_COLORS.light.deviceOff).toBe(PALETTE.light.textSecondary);
  });
});

describe('typography tokens (design 2.2)', () => {
  it('has the exact sizes, line heights, families and caps', () => {
    const summary = Object.fromEntries(
      Object.entries(typeScale).map(([k, v]) => [
        k,
        [v.fontFamily, v.fontSize, v.lineHeight, v.letterSpacing, v.maxFontSizeMultiplier],
      ]),
    );
    expect(summary).toEqual({
      display: ['Inter_700Bold', 28, 34, -0.3, 1.3],
      title: ['Inter_600SemiBold', 22, 28, -0.2, 1.3],
      cardTitle: ['Inter_600SemiBold', 18, 24, 0, 1.4],
      body: ['Inter_400Regular', 16, 24, 0, 1.5],
      bodyStrong: ['Inter_600SemiBold', 16, 24, 0, 1.5],
      label: ['Inter_500Medium', 14, 20, 0, 1.5],
      caption: ['Inter_500Medium', 12, 16, 0.2, 1.3],
      captionStrong: ['Inter_600SemiBold', 12, 16, 0.2, 1.3],
    });
  });

  it('never sets fontWeight and turns off font padding', () => {
    for (const style of Object.values(typeScale)) {
      expect(style).not.toHaveProperty('fontWeight');
      expect(style.includeFontPadding).toBe(false);
    }
  });
});

describe('spacing and size tokens (design 2.4)', () => {
  it('has the exact scale', () => {
    expect(space).toMatchObject({ xs: 4, sm: 8, md: 16, lg: 24, xl: 32, screen: 16, cardGap: 12 });
    expect(space).toMatchObject({ hair: 2, pillX: 12 });
    expect(radius).toEqual({
      card: 20,
      button: 14,
      input: 14,
      sheet: 28,
      tile: 12,
      pill: 999,
      tabPill: 16,
    });
    expect(size.touch).toBe(48);
    expect(size.icon).toBe(24);
    expect(size.iconTile).toBe(40);
    expect(size.input).toBe(52);
    expect(size.tabBar).toBe(64);
    expect(size.dial).toBe(240);
    expect(size.listRowMin).toBe(72);
    expect(size.row).toBe(56);
    expect(border).toEqual({ hairline: 1, focus: 2 });
    expect(opacity).toEqual({ disabled: 0.5, pressed: 0.7 });
  });
});

describe('helpers', () => {
  it('mix blends foreground over background and rounds', () => {
    expect(mix('#FFFFFF', '#000000', 0.5)).toBe('#808080');
    expect(mix('#F5B544', '#1A2129', 0)).toBe('#1A2129');
    expect(mix('#F5B544', '#1A2129', 1)).toBe('#F5B544');
  });

  it('rgba formats channels and two-decimal alpha', () => {
    expect(rgba('#4FA3D1', 0.35)).toBe('rgba(79, 163, 209, 0.35)');
    expect(rgba('#4FA3D1', 0.3)).toBe('rgba(79, 163, 209, 0.30)');
  });
});

describe('buildTheme', () => {
  it('gives distinct dark and light themes', () => {
    expect(DARK_THEME).not.toBe(LIGHT_THEME);
    expect(DARK_THEME.scheme).toBe('dark');
    expect(LIGHT_THEME.scheme).toBe('light');
    expect(DARK_THEME.colors.background).not.toBe(LIGHT_THEME.colors.background);
    expect(buildTheme('dark')).toEqual(DARK_THEME);
  });

  it('shares the scale tokens', () => {
    expect(DARK_THEME.space).toBe(LIGHT_THEME.space);
    expect(DARK_THEME.type).toBe(LIGHT_THEME.type);
  });

  it('builds glow strings and elevation per scheme', () => {
    expect(DARK_THEME.glow.lightOn).toBe('0px 0px 24px 0px rgba(245, 181, 68, 0.35)');
    expect(LIGHT_THEME.glow.lightOn).toBe('0px 4px 16px 0px rgba(245, 181, 68, 0.30)');
    expect(DARK_THEME.elevation.card).toBeUndefined();
    expect(DARK_THEME.elevation.sheet).toBeUndefined();
    expect(LIGHT_THEME.elevation.card).toBe('0px 1px 3px 0px rgba(15, 20, 25, 0.08)');
    expect(LIGHT_THEME.elevation.sheet).toBe('0px -4px 24px 0px rgba(15, 20, 25, 0.16)');
  });

  it('computes state containers by mixing the state into the surface', () => {
    expect(DARK_THEME.stateContainer.lightOn).toBe(
      mix(STATE_COLORS.lightOn, PALETTE.dark.surface, 0.16),
    );
    expect(LIGHT_THEME.stateContainer.cooling).toBe(
      mix(STATE_COLORS.cooling, PALETTE.light.surface, 0.14),
    );
  });
});
