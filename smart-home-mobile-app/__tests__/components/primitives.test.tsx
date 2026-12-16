import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import type { ReactElement } from 'react';

import AppText from '../../src/components/AppText';
import Card from '../../src/components/Card';
import Divider from '../../src/components/Divider';
import Icon from '../../src/components/Icon';
import IconButton from '../../src/components/IconButton';
import IconTile from '../../src/components/IconTile';
import Pill from '../../src/components/Pill';
import SectionHeader from '../../src/components/SectionHeader';
import Skeleton from '../../src/components/Skeleton';
import Toggle from '../../src/components/Toggle';
import { ICON_GLYPHS } from '../../src/theme/iconGlyphs';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { DARK_THEME, LIGHT_THEME, type Theme } from '../../src/theme/theme';

function flat(node: { props: { style?: unknown } }): Record<string, unknown> {
  return StyleSheet.flatten(node.props.style as ViewStyle) as Record<string, unknown>;
}

function renderIn(ui: ReactElement, scheme: 'dark' | 'light' = 'dark') {
  return render(<ThemeProvider scheme={scheme}>{ui}</ThemeProvider>);
}

const THEMES: [string, 'dark' | 'light', Theme][] = [
  ['dark', 'dark', DARK_THEME],
  ['light', 'light', LIGHT_THEME],
];

describe('AppText', () => {
  it('applies the variant, the colour and the font scaling cap', async () => {
    await renderIn(
      <AppText variant="display" color="alertText">
        Hello
      </AppText>,
    );
    const node = screen.getByText('Hello');
    expect(flat(node)).toMatchObject({
      fontFamily: 'Inter_700Bold',
      fontSize: 28,
      lineHeight: 34,
      color: DARK_THEME.colors.alertText,
    });
    expect(node.props.maxFontSizeMultiplier).toBe(1.3);
  });

  it('defaults to body and textPrimary, in both themes', async () => {
    for (const [, scheme, theme] of THEMES) {
      const { unmount } = await renderIn(<AppText>Body</AppText>, scheme);
      expect(flat(screen.getByText('Body'))).toMatchObject({
        fontFamily: 'Inter_400Regular',
        fontSize: 16,
        color: theme.colors.textPrimary,
      });
      expect(screen.getByText('Body').props.maxFontSizeMultiplier).toBe(1.5);
      await unmount();
    }
  });

  it('maps state colours to the readable stateText colour', async () => {
    await renderIn(<AppText color="state.lightOn">On</AppText>, 'light');
    expect(flat(screen.getByText('On')).color).toBe(LIGHT_THEME.stateText.lightOn);
  });

  it('lets style add layout without losing the variant', async () => {
    await renderIn(<AppText style={{ textAlign: 'center' }}>Mid</AppText>);
    expect(flat(screen.getByText('Mid'))).toMatchObject({
      textAlign: 'center',
      fontFamily: 'Inter_400Regular',
    });
  });

  it('never sets fontWeight and keeps the multiplier out of the style', async () => {
    await renderIn(<AppText variant="label">x</AppText>);
    const style = flat(screen.getByText('x'));
    expect(style).not.toHaveProperty('fontWeight');
    expect(style).not.toHaveProperty('maxFontSizeMultiplier');
    expect(style.includeFontPadding).toBe(false);
  });
});

describe('Icon', () => {
  it('draws the codepoint in the outline font and does not scale or speak', async () => {
    await renderIn(<Icon name="home" />);
    const node = screen.getByText(String.fromCodePoint(ICON_GLYPHS.home));
    expect(node.props.allowFontScaling).toBe(false);
    expect(node.props.accessible).toBe(false);
    expect(node.props.importantForAccessibility).toBe('no');
    expect(flat(node)).toMatchObject({ fontFamily: 'MaterialSymbolsRounded', fontSize: 24 });
  });

  it('uses the filled font when filled and the requested colour', async () => {
    await renderIn(<Icon name="check" filled color="primaryText" />, 'light');
    const node = screen.getByText(String.fromCodePoint(ICON_GLYPHS.check));
    expect(flat(node)).toMatchObject({
      fontFamily: 'MaterialSymbolsRoundedFilled',
      color: LIGHT_THEME.colors.primaryText,
    });
  });
});

describe('IconButton', () => {
  it('is a 48 x 48 button with its label and calls onPress', async () => {
    const onPress = jest.fn();
    await renderIn(
      <IconButton icon="logout" accessibilityLabel="Logout" onPress={onPress} testID="b" />,
    );
    const button = screen.getByRole('button', { name: 'Logout' });
    expect(button).toBe(screen.getByTestId('b'));
    expect(flat(button)).toMatchObject({ width: 48, height: 48, minWidth: 48, minHeight: 48 });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('tonal has a surface background with an outline border', async () => {
    await renderIn(
      <IconButton icon="logout" accessibilityLabel="L" onPress={jest.fn()} variant="tonal" />,
    );
    expect(flat(screen.getByRole('button'))).toMatchObject({
      backgroundColor: DARK_THEME.colors.surface,
      borderColor: DARK_THEME.colors.outline,
    });
  });

  it('does not fire while loading and shows a busy state', async () => {
    const onPress = jest.fn();
    await renderIn(<IconButton icon="logout" accessibilityLabel="L" onPress={onPress} loading />);
    const button = screen.getByRole('button');
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
    expect(button.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
  });

  it('does not fire when disabled and dims', async () => {
    const onPress = jest.fn();
    await renderIn(<IconButton icon="logout" accessibilityLabel="L" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).not.toHaveBeenCalled();
    expect(flat(screen.getByRole('button')).opacity).toBe(0.5);
  });
});

describe('Toggle', () => {
  it('has the switch role, label and checked state, and reports changes', async () => {
    const onValueChange = jest.fn();
    await renderIn(
      <Toggle value onValueChange={onValueChange} accessibilityLabel="Allow" testID="t" />,
    );
    const toggle = screen.getByRole('switch', { name: 'Allow' });
    expect(toggle.props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent(toggle, 'valueChange', false);
    expect(onValueChange).toHaveBeenCalledWith(false);
  });

  it('uses primary and outlineStrong for the primary tone', async () => {
    await renderIn(<Toggle value={false} onValueChange={jest.fn()} accessibilityLabel="A" />);
    // The jest host Switch shows the tracks as tintColor (off) and onTintColor (on).
    const props = screen.getByRole('switch').props;
    expect(props.tintColor).toBe(DARK_THEME.colors.outlineStrong);
    expect(props.onTintColor).toBe(DARK_THEME.colors.primary);
    expect(props.thumbTintColor).toBe(DARK_THEME.colors.thumb);
  });

  it('uses the state text colour as the on-track of a device tone, outlineStrong when off', async () => {
    await renderIn(
      <Toggle value onValueChange={jest.fn()} accessibilityLabel="A" tone="cooling" />,
      'light',
    );
    const props = screen.getByRole('switch').props;
    expect(props.tintColor).toBe(LIGHT_THEME.colors.outlineStrong);
    expect(props.onTintColor).toBe(LIGHT_THEME.stateText.cooling);
  });

  it('is disabled and reports it', async () => {
    await renderIn(<Toggle value onValueChange={jest.fn()} accessibilityLabel="A" disabled />);
    expect(screen.getByRole('switch').props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('Card', () => {
  it.each(THEMES)('uses surface, outline and the card radius (%s)', async (_n, scheme, theme) => {
    await renderIn(
      <Card testID="c">
        <AppText>x</AppText>
      </Card>,
      scheme,
    );
    expect(flat(screen.getByTestId('c'))).toMatchObject({
      backgroundColor: theme.colors.surface,
      borderColor: theme.colors.outline,
      borderRadius: 20,
      borderWidth: 1,
      padding: 16,
      boxShadow: theme.elevation.card,
    });
  });

  it('can drop the padding', async () => {
    await renderIn(
      <Card testID="c" padded={false}>
        <AppText>x</AppText>
      </Card>,
    );
    expect(flat(screen.getByTestId('c')).padding).toBeUndefined();
  });

  it('with a glow the border and shadow take the state', async () => {
    await renderIn(
      <Card testID="c" glow="lightOn">
        <AppText>x</AppText>
      </Card>,
    );
    expect(flat(screen.getByTestId('c'))).toMatchObject({
      borderColor: DARK_THEME.state.lightOn,
      boxShadow: DARK_THEME.glow.lightOn,
    });
  });
});

describe('SectionHeader', () => {
  it('is a header', async () => {
    await renderIn(<SectionHeader title="Your home" />);
    expect(screen.getByRole('header', { name: 'Your home' })).toBeTruthy();
  });
});

describe('IconTile', () => {
  it('is 40 and 56 when large, and hidden from accessibility', async () => {
    const { toJSON } = await renderIn(<IconTile icon="home" />);
    const tile = toJSON() as unknown as { props: { style: unknown; accessible: boolean } };
    expect(flat(tile)).toMatchObject({ width: 40, height: 40, borderRadius: 12 });
    expect(tile.props.accessible).toBe(false);
  });

  it('large is 56', async () => {
    const { toJSON } = await renderIn(<IconTile icon="home" large />);
    expect(flat(toJSON() as never)).toMatchObject({ width: 56, height: 56 });
  });

  it('neutral uses surfaceRaised with a textSecondary icon', async () => {
    const { toJSON } = await renderIn(<IconTile icon="home" />);
    expect(flat(toJSON() as never).backgroundColor).toBe(DARK_THEME.colors.surfaceRaised);
    expect(flat(screen.getByText(String.fromCodePoint(ICON_GLYPHS.home))).color).toBe(
      DARK_THEME.colors.textSecondary,
    );
  });

  it('primary uses a primaryText icon', async () => {
    await renderIn(<IconTile icon="home" tone="primary" />, 'light');
    expect(flat(screen.getByText(String.fromCodePoint(ICON_GLYPHS.home))).color).toBe(
      LIGHT_THEME.colors.primaryText,
    );
  });

  it.each(THEMES)(
    'a state tone uses stateContainer and stateText (%s)',
    async (_n, scheme, theme) => {
      const { toJSON } = await renderIn(<IconTile icon="home" tone="cooling" filled />, scheme);
      expect(flat(toJSON() as never).backgroundColor).toBe(theme.stateContainer.cooling);
      const glyph = screen.getByText(String.fromCodePoint(ICON_GLYPHS.home));
      expect(flat(glyph).color).toBe(theme.stateText.cooling);
      expect(flat(glyph).fontFamily).toBe('MaterialSymbolsRoundedFilled');
    },
  );
});

describe('Pill', () => {
  it.each([
    ['soon', 'soonContainer', 'soonText'],
    ['primary', 'primaryContainer', 'primaryText'],
    ['neutral', 'surfaceRaised', 'textSecondary'],
  ] as const)('%s tone', async (tone, background, text) => {
    await renderIn(<Pill text="Label" tone={tone} testID="p" />, 'light');
    expect(flat(screen.getByTestId('p')).backgroundColor).toBe(LIGHT_THEME.colors[background]);
    expect(flat(screen.getByText('Label')).color).toBe(LIGHT_THEME.colors[text]);
    expect(flat(screen.getByText('Label')).fontFamily).toBe('Inter_600SemiBold');
  });

  it('outline tone is transparent with an outlineStrong border', async () => {
    await renderIn(<Pill text="You" tone="outline" testID="p" />);
    expect(flat(screen.getByTestId('p'))).toMatchObject({
      backgroundColor: 'transparent',
      borderColor: DARK_THEME.colors.outlineStrong,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 2,
    });
  });
});

describe('Divider and Skeleton', () => {
  it('Divider is a hairline in outline with an inset', async () => {
    const { toJSON } = await renderIn(<Divider inset={72} />);
    expect(flat(toJSON() as never)).toMatchObject({
      height: 1,
      backgroundColor: DARK_THEME.colors.outline,
      marginStart: 72,
    });
  });

  it('Skeleton takes its height from the variant line height', async () => {
    const { toJSON } = await renderIn(<Skeleton variant="display" width="40%" />);
    expect(flat(toJSON() as never)).toMatchObject({
      width: '40%',
      height: 34,
      backgroundColor: DARK_THEME.colors.surfaceRaised,
      borderRadius: 12,
    });
  });
});
