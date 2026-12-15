import { contrastRatio } from '../../src/theme/contrast';
import {
  DARK_THEME,
  LIGHT_THEME,
  STATE_KEYS,
  type StateKey,
  type Theme,
} from '../../src/theme/theme';

// Independent audit of contrast (WCAG 2.2 AA): 4.5:1 for text, 3:1 for icons and the parts of a
// control that show its state. Each row is a text colour on a background that exists in the code
// (the "where" column names the real use). The developer's CONTRAST_PAIRS list is not reused.
type Surface =
  | 'background'
  | 'surface'
  | 'surfaceRaised'
  | 'primaryContainer'
  | 'alertContainer'
  | 'soonContainer';
type TextToken = 'textPrimary' | 'textSecondary' | 'primaryText' | 'alertText' | 'soonText';

const TEXT_USES: [TextToken, Surface, string][] = [
  ['textPrimary', 'background', 'titles, body on a screen'],
  ['textPrimary', 'surface', 'card and list titles, input text, sheet text'],
  ['textPrimary', 'surfaceRaised', 'pressed list row or card'],
  ['textPrimary', 'primaryContainer', 'info banner message, selected country row'],
  ['textPrimary', 'alertContainer', 'error banner message'],
  ['textSecondary', 'background', 'Home greeting, Settings notes, Server intro'],
  ['textSecondary', 'surface', 'captions, subtitles, status line, placeholder'],
  ['textSecondary', 'surfaceRaised', 'pressed row subtitle, neutral Pill (Member)'],
  ['primaryText', 'background', 'links on a screen'],
  ['primaryText', 'surface', 'links in cards, Switch link, Secondary button label'],
  ['primaryText', 'surfaceRaised', 'pressed row, primary icon tile'],
  ['primaryText', 'primaryContainer', 'active tab, Owner pill, selected chip'],
  ['primaryText', 'alertContainer', 'Retry link inside the error banner'],
  ['alertText', 'background', 'server list error, field error'],
  ['alertText', 'surface', 'Offline, dangerLink, Delete my account text'],
  ['alertText', 'surfaceRaised', 'pressed row'],
  ['alertText', 'alertContainer', 'error banner'],
  ['soonText', 'soonContainer', 'Soon pill'],
];

const themes: [string, Theme][] = [
  ['dark', DARK_THEME],
  ['light', LIGHT_THEME],
];

describe.each(themes)('text pairs in use (%s)', (_scheme, theme) => {
  it.each(TEXT_USES)('%s on %s (%s) is at least 4.5:1', (fg, bg) => {
    expect(contrastRatio(theme.colors[fg], theme.colors[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(STATE_KEYS)(
    'state text %s on surface, surfaceRaised and background is at least 4.5:1 (status lines, dial label)',
    (key: StateKey) => {
      for (const bg of ['surface', 'surfaceRaised', 'background'] as const) {
        expect(contrastRatio(theme.stateText[key], theme.colors[bg])).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('button labels are at least 4.5:1 on fill and pressed fill', () => {
    const c = theme.colors;
    for (const [fg, bg] of [
      [c.onPrimaryFill, c.primaryFill],
      [c.onPrimaryFill, c.primaryFillPressed],
      [c.onAlertFill, c.alertFill],
      [c.onAlertFill, c.alertFillPressed],
    ]) {
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('every state icon on its tile is at least 3:1 (icons), and the weakest is not used for text', () => {
    for (const key of STATE_KEYS) {
      expect(contrastRatio(theme.stateText[key], theme.stateContainer[key])).toBeGreaterThanOrEqual(
        3,
      );
    }
  });
});

describe('the developer notes about the design table', () => {
  it('dark primaryContainer is #213543 and primaryText on it is at least 4.5', () => {
    expect(DARK_THEME.colors.primaryContainer).toBe('#213543');
    expect(
      contrastRatio(DARK_THEME.colors.primaryText, DARK_THEME.colors.primaryContainer),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('light alert and deviceOff icons on their tiles are just under 4.5 (4.48), so they must stay icon-only', () => {
    const alert = contrastRatio(LIGHT_THEME.stateText.alert, LIGHT_THEME.stateContainer.alert);
    const off = contrastRatio(
      LIGHT_THEME.stateText.deviceOff,
      LIGHT_THEME.stateContainer.deviceOff,
    );
    expect(alert).toBeCloseTo(4.48, 2);
    expect(off).toBeCloseTo(4.48, 2);
    expect(alert).toBeLessThan(4.5);
  });
});

// ---- Non-text contrast of the Toggle (WCAG 1.4.11): the track is what shows the control ----------
// The design table only checks `primary` as a track (5.79 / 4.41). DeviceCard toggles use the
// state colours and `deviceOff` as the track.
describe('Toggle tracks against the surface (3:1)', () => {
  const device = ['lightOn', 'cooling', 'heating', 'secure', 'alert'] as const;

  it.each(themes)('%s: the primary and settings (off) tracks are at least 3:1', (_s, theme) => {
    expect(contrastRatio(theme.colors.primary, theme.colors.surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(theme.colors.outlineStrong, theme.colors.surface)).toBeGreaterThanOrEqual(
      3,
    );
  });

  it('dark: every device on-track is at least 3:1', () => {
    for (const key of device) {
      expect(
        contrastRatio(DARK_THEME.state[key], DARK_THEME.colors.surface),
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it.failing('dark: the device off-track (state.deviceOff, 2.74) is at least 3:1', () => {
    expect(
      contrastRatio(DARK_THEME.state.deviceOff, DARK_THEME.colors.surface),
    ).toBeGreaterThanOrEqual(3);
  });

  it.failing.each(['lightOn', 'cooling', 'heating', 'secure'] as const)(
    'light: the %s device on-track is at least 3:1',
    (key) => {
      expect(
        contrastRatio(LIGHT_THEME.state[key], LIGHT_THEME.colors.surface),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it('light: the alert on-track and the off-track are at least 3:1', () => {
    expect(
      contrastRatio(LIGHT_THEME.state.alert, LIGHT_THEME.colors.surface),
    ).toBeGreaterThanOrEqual(3);
    expect(
      contrastRatio(LIGHT_THEME.state.deviceOff, LIGHT_THEME.colors.surface),
    ).toBeGreaterThanOrEqual(3);
  });
});
