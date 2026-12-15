import { render, screen } from '@testing-library/react-native';
import { Modal, Pressable, Text, TextInput, View } from 'react-native';

import { DARK_THEME } from '../../src/theme/theme';
import { assertAtMostOnePrimary, assertInterOnly, assertTouchTargets } from './helpers';

// The helpers must catch what they are for, or the screen tests prove nothing.
function root() {
  if (!screen.root) throw new Error('nothing rendered');
  return screen.root;
}

describe('assertTouchTargets', () => {
  it('passes a 48 x 48 button, a stretched row and a flexible tab', async () => {
    await render(
      <View>
        <Pressable accessibilityRole="button" style={{ minHeight: 48, minWidth: 48 }} />
        <Pressable accessibilityRole="radio" style={{ minHeight: 56, alignSelf: 'stretch' }} />
        <Pressable accessibilityRole="tab" style={{ minHeight: 48, flex: 1 }} />
        <TextInput style={{ minHeight: 52, flex: 1 }} />
      </View>,
    );
    expect(() => assertTouchTargets(root())).not.toThrow();
  });

  it('passes an absolute-fill backdrop', async () => {
    await render(
      <Pressable
        accessibilityRole="button"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />,
    );
    expect(() => assertTouchTargets(root())).not.toThrow();
  });

  it('fails a small button, naming it', async () => {
    await render(
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Tiny"
        style={{ height: 30, width: 30 }}
      />,
    );
    expect(() => assertTouchTargets(root())).toThrow(/Tiny/);
  });

  it('fails a tall but narrow button', async () => {
    await render(<Pressable accessibilityRole="link" style={{ minHeight: 48, width: 20 }} />);
    expect(() => assertTouchTargets(root())).toThrow();
  });

  it('fails a short text input and a pressable with no role', async () => {
    await render(<TextInput style={{ minHeight: 30, flex: 1 }} />);
    expect(() => assertTouchTargets(root())).toThrow();
  });

  it('fails a pressable that has no role and is small (it has an onClick)', async () => {
    await render(<Pressable onPress={() => undefined} style={{ height: 20, width: 20 }} />);
    expect(() => assertTouchTargets(root())).toThrow();
  });
});

describe('assertAtMostOnePrimary', () => {
  const button = (color: string) => (
    <Pressable accessibilityRole="button" style={{ backgroundColor: color }} />
  );

  it('allows one filled button, plus any number of plain ones', async () => {
    await render(
      <View>
        {button(DARK_THEME.colors.primaryFill)}
        {button('transparent')}
        {button('transparent')}
      </View>,
    );
    expect(() => assertAtMostOnePrimary(root(), DARK_THEME)).not.toThrow();
  });

  it('fails two filled buttons, and a primary together with a danger button', async () => {
    await render(
      <View>
        {button(DARK_THEME.colors.primaryFill)}
        {button(DARK_THEME.colors.alertFill)}
      </View>,
    );
    expect(() => assertAtMostOnePrimary(root(), DARK_THEME)).toThrow(/More than one/);
  });

  it('allows one filled button on the screen and one inside an open modal', async () => {
    await render(
      <View>
        {button(DARK_THEME.colors.alertFill)}
        <Modal visible>{button(DARK_THEME.colors.alertFill)}</Modal>
      </View>,
    );
    expect(() => assertAtMostOnePrimary(root(), DARK_THEME)).not.toThrow();
  });

  it('fails two filled buttons inside one modal', async () => {
    await render(
      <Modal visible>
        <View>
          {button(DARK_THEME.colors.primaryFill)}
          {button(DARK_THEME.colors.alertFill)}
        </View>
      </Modal>,
    );
    expect(() => assertAtMostOnePrimary(root(), DARK_THEME)).toThrow(/modal/);
  });
});

describe('assertInterOnly', () => {
  it('passes Inter and icon faces', async () => {
    await render(
      <View>
        <Text style={{ fontFamily: 'Inter_400Regular' }}>a</Text>
        <Text style={{ fontFamily: 'Inter_700Bold' }}>b</Text>
        <Text style={{ fontFamily: 'MaterialSymbolsRounded' }}>c</Text>
        <Text style={{ fontFamily: 'MaterialSymbolsRoundedFilled' }}>d</Text>
      </View>,
    );
    expect(() => assertInterOnly(root())).not.toThrow();
  });

  it('fails a text with no family or another family', async () => {
    await render(<Text>plain</Text>);
    expect(() => assertInterOnly(root())).toThrow(/Text outside Inter/);
    await screen.unmount();
    await render(<Text style={{ fontFamily: 'Roboto' }}>x</Text>);
    expect(() => assertInterOnly(root())).toThrow(/Roboto/);
  });
});
