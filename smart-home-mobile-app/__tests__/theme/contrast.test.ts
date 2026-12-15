import { CONTRAST_PAIRS, contrastRatio } from '../../src/theme/contrast';
import { DARK_THEME, LIGHT_THEME } from '../../src/theme/theme';

describe('contrastRatio', () => {
  it('is 21 for black on white and 1 for the same colour', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
  });

  it('is symmetric', () => {
    expect(contrastRatio('#0F1419', '#4FA3D1')).toBeCloseTo(contrastRatio('#4FA3D1', '#0F1419'), 8);
  });

  it('matches the ratios in design 2.6', () => {
    expect(contrastRatio('#E8EDF2', '#0F1419')).toBeCloseTo(15.71, 1);
    expect(contrastRatio('#0F1419', '#4FA3D1')).toBeCloseTo(6.6, 1);
    expect(contrastRatio('#FFFFFF', '#22709E')).toBeCloseTo(5.41, 1);
  });
});

describe.each([
  ['dark', DARK_THEME],
  ['light', LIGHT_THEME],
] as const)('contrast pairs (%s)', (scheme, theme) => {
  const pairs = CONTRAST_PAIRS.filter((p) => !p.schemes || p.schemes.includes(scheme));

  it.each(pairs.map((p) => [p.name, p] as const))('%s', (_name, p) => {
    const ratio = contrastRatio(p.foreground(theme), p.background(theme));
    expect(ratio).toBeGreaterThanOrEqual(p.min);
  });
});
