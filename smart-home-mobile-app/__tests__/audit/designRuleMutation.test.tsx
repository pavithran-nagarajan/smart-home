import type { ComponentProps } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { render, screen } from '@testing-library/react-native';
import { Modal, Pressable, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';

import { queryClient } from '../../src/api/queryClient';
import BottomNavBar from '../../src/components/BottomNavBar';
import PrimaryButton from '../../src/components/PrimaryButton';
import Toggle from '../../src/components/Toggle';
import LoginScreen from '../../src/screens/LoginScreen';
import { useAuthStore } from '../../src/store/authStore';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { DARK_THEME, LIGHT_THEME, type Scheme } from '../../src/theme/theme';
import { renderWithProviders, seedActiveServer } from '../testUtils';
import {
  assertAtMostOnePrimary,
  assertInterOnly,
  assertTouchTargets,
  hostNodes,
} from '../designRules/helpers';

// Do the design-rule helpers fail on real violations? Each block adds one violation to a real
// screen or component and expects the helper to throw; the former blind spots are covered too.
const root = () => {
  if (!screen.root) throw new Error('nothing rendered');
  return screen.root;
};
const themeOf = (scheme: Scheme) => (scheme === 'dark' ? DARK_THEME : LIGHT_THEME);
const Stack = createNativeStackNavigator();

function loginWith(extra: React.ReactNode, scheme: Scheme) {
  const Screen = () => (
    <View style={{ flex: 1 }}>
      <LoginScreen
        {...({ navigation: { navigate: jest.fn() } } as unknown as ComponentProps<
          typeof LoginScreen
        >)}
      />
      {extra}
    </View>
  );
  return (
    <ThemeProvider scheme={scheme}>
      <Stack.Navigator>
        <Stack.Screen name="Login" component={Screen} />
      </Stack.Navigator>
    </ThemeProvider>
  );
}

beforeEach(() => {
  queryClient.clear();
  seedActiveServer();
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null, notice: null });
});

describe.each(['dark', 'light'] as const)('on the real Login screen (%s)', (scheme) => {
  it('is clean as shipped', async () => {
    await renderWithProviders(loginWith(null, scheme));
    expect(() => assertTouchTargets(root())).not.toThrow();
    expect(() => assertAtMostOnePrimary(root(), themeOf(scheme))).not.toThrow();
    expect(() => assertInterOnly(root())).not.toThrow();
  });

  it('a second filled primary button is reported', async () => {
    await renderWithProviders(
      loginWith(<PrimaryButton title="Another action" onPress={() => undefined} />, scheme),
    );
    expect(() => assertAtMostOnePrimary(root(), themeOf(scheme))).toThrow(/More than one/);
  });

  it('a danger button next to the primary one is reported', async () => {
    await renderWithProviders(
      loginWith(
        <PrimaryButton title="Remove" variant="danger" onPress={() => undefined} />,
        scheme,
      ),
    );
    expect(() => assertAtMostOnePrimary(root(), themeOf(scheme))).toThrow(/More than one/);
  });

  it('a 40 x 40 pressable is reported', async () => {
    await renderWithProviders(
      loginWith(
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Small"
          style={{ width: 40, height: 40 }}
        />,
        scheme,
      ),
    );
    expect(() => assertTouchTargets(root())).toThrow(/Small/);
  });

  it('a hitSlop pressable that is visually small is still reported', async () => {
    await renderWithProviders(
      loginWith(
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Slop"
          hitSlop={20}
          style={{ width: 20, height: 20 }}
        />,
        scheme,
      ),
    );
    expect(() => assertTouchTargets(root())).toThrow(/Slop/);
  });

  it('a Text outside Inter is reported', async () => {
    await renderWithProviders(
      loginWith(<Text style={{ fontFamily: 'Roboto' }}>stray</Text>, scheme),
    );
    expect(() => assertInterOnly(root())).toThrow(/Roboto/);
  });

  it('a Text with no style at all (system font) is reported', async () => {
    await renderWithProviders(loginWith(<Text>stray</Text>, scheme));
    expect(() => assertInterOnly(root())).toThrow(/undefined/);
  });

  it('a small TouchableOpacity is reported', async () => {
    await renderWithProviders(
      loginWith(
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Legacy"
          onPress={() => undefined}
          style={{ width: 30, height: 30 }}
        />,
        scheme,
      ),
    );
    expect(() => assertTouchTargets(root())).toThrow(/Legacy/);
  });
});

describe.each(['dark', 'light'] as const)('real components (%s)', (scheme) => {
  it('Toggle passes the touch rule, and a Switch in a 20 x 20 box does not', async () => {
    await render(
      <ThemeProvider scheme={scheme}>
        <Toggle value onValueChange={() => undefined} accessibilityLabel="Allow" />
      </ThemeProvider>,
    );
    expect(() => assertTouchTargets(root())).not.toThrow();
    await screen.unmount();

    await render(
      <View style={{ width: 20, height: 20 }}>
        <Switch
          value
          onValueChange={() => undefined}
          accessibilityRole="switch"
          accessibilityLabel="Tiny switch"
        />
      </View>,
    );
    expect(() => assertTouchTargets(root())).toThrow(/Tiny switch/);
  });

  it('the bottom tab bar (not in the screen state list) meets all three rules', async () => {
    await render(
      <ThemeProvider scheme={scheme}>
        <BottomNavBar
          activeKey="Home"
          onSelect={() => undefined}
          items={[
            { key: 'Home', label: 'Home', icon: 'home', testID: 't1' },
            { key: 'Rooms', label: 'Rooms', icon: 'meeting_room', testID: 't2' },
            { key: 'Automations', label: 'Automations', icon: 'auto_mode', testID: 't3' },
            { key: 'Settings', label: 'Settings', icon: 'settings', testID: 't4' },
          ]}
        />
      </ThemeProvider>,
    );
    expect(() => assertTouchTargets(root())).not.toThrow();
    expect(() => assertAtMostOnePrimary(root(), themeOf(scheme))).not.toThrow();
    expect(() => assertInterOnly(root())).not.toThrow();
  });
});

describe('blind spots in the helpers', () => {
  it('assertInterOnly flags a TextInput that is not in Inter', async () => {
    await render(<TextInput style={{ fontFamily: 'Roboto' }} />);
    expect(() => assertInterOnly(root())).toThrow();
  });

  it('assertTouchTargets flags a pressable Text (onPress, no role, small)', async () => {
    await render(
      <Text onPress={() => undefined} style={{ fontFamily: 'Inter_400Regular' }}>
        tap me
      </Text>,
    );
    expect(() => assertTouchTargets(root())).toThrow();
  });

  it('assertAtMostOnePrimary counts a filled button that has no button role', async () => {
    await render(
      <View>
        <Pressable
          onPress={() => undefined}
          style={{ backgroundColor: DARK_THEME.colors.primaryFill }}
        />
        <Pressable
          onPress={() => undefined}
          style={{ backgroundColor: DARK_THEME.colors.primaryFill }}
        />
      </View>,
    );
    expect(() => assertAtMostOnePrimary(root(), DARK_THEME)).toThrow();
  });

  it('hostNodes finds hosts inside a visible Modal (so modal content is checked)', async () => {
    await render(
      <Modal visible>
        <Text>inside</Text>
      </Modal>,
    );
    expect(hostNodes(root()).some((n) => n.type === 'Text')).toBe(true);
  });
});
