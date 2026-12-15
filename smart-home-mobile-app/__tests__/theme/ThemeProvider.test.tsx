import { act, render, screen } from '@testing-library/react-native';
import { Appearance, Text } from 'react-native';

import { usePreferencesStore } from '../../src/store/preferencesStore';
import { ThemeProvider, useTheme, useThemePreference } from '../../src/theme/ThemeProvider';
import { makeStyles } from '../../src/theme/makeStyles';

let mockSystemScheme: string | null = 'dark';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockSystemScheme,
}));

function Probe() {
  const theme = useTheme();
  return <Text testID="probe">{theme.scheme}</Text>;
}

function setSpy() {
  const spy = jest.fn();
  (Appearance as unknown as { setColorScheme: unknown }).setColorScheme = spy;
  return spy;
}

beforeEach(() => {
  mockSystemScheme = 'dark';
  usePreferencesStore.setState({ status: 'ready', theme: 'dark', saveFailed: false });
});

describe('ThemeProvider', () => {
  it('defaults to dark without a provider', async () => {
    await render(<Probe />);
    expect(screen.getByTestId('probe').props.children).toBe('dark');
  });

  it('resolves a light preference', async () => {
    setSpy();
    usePreferencesStore.setState({ theme: 'light' });
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('probe').props.children).toBe('light');
  });

  it.each([
    ['light', 'light'],
    ['dark', 'dark'],
    [null, 'dark'],
    ['unspecified', 'dark'],
  ] as const)('system preference follows the phone (%s gives %s)', async (system, expected) => {
    setSpy();
    mockSystemScheme = system;
    usePreferencesStore.setState({ theme: 'system' });
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('probe').props.children).toBe(expected);
  });

  it('the scheme prop overrides the preference', async () => {
    usePreferencesStore.setState({ theme: 'dark' });
    await render(
      <ThemeProvider scheme="light">
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('probe').props.children).toBe('light');
  });

  it('re-themes at once when the preference changes', async () => {
    setSpy();
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await act(async () => usePreferencesStore.setState({ theme: 'light' }));
    expect(screen.getByTestId('probe').props.children).toBe('light');
  });

  it.each([
    ['dark', 'dark'],
    ['light', 'light'],
    ['system', 'auto'],
  ] as const)('the root provider sets the native colour scheme %s as %s', async (pref, native) => {
    const spy = setSpy();
    usePreferencesStore.setState({ theme: pref });
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(spy).toHaveBeenCalledWith(native);
  });

  it('a provider with a scheme prop does not touch the native colour scheme', async () => {
    const spy = setSpy();
    await render(
      <ThemeProvider scheme="light">
        <Probe />
      </ThemeProvider>,
    );
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not fail when Appearance.setColorScheme is missing', async () => {
    (Appearance as unknown as { setColorScheme: unknown }).setColorScheme = undefined;
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('probe').props.children).toBe('dark');
  });
});

describe('useThemePreference', () => {
  it('exposes the preference, the setter and saveFailed', async () => {
    function Reader() {
      const { preference, setPreference, saveFailed } = useThemePreference();
      return <Text testID="reader">{`${preference}|${saveFailed}|${typeof setPreference}`}</Text>;
    }
    usePreferencesStore.setState({ theme: 'system', saveFailed: true });
    await render(<Reader />);
    expect(screen.getByTestId('reader').props.children).toBe('system|true|function');
  });
});

describe('makeStyles', () => {
  const useStyles = makeStyles((t) => ({ box: { backgroundColor: t.colors.background } }));

  function Box() {
    const styles = useStyles();
    return <Text testID="box" style={styles.box} />;
  }

  it('gives styles for the current theme and keeps them while the theme is unchanged', async () => {
    const seen: unknown[] = [];
    function Spy() {
      seen.push(useStyles());
      return null;
    }
    const { rerender } = await render(
      <ThemeProvider scheme="dark">
        <Box />
        <Spy />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('box').props.style).toEqual(
      expect.objectContaining({ backgroundColor: '#0F1419' }),
    );
    await rerender(
      <ThemeProvider scheme="dark">
        <Box />
        <Spy />
      </ThemeProvider>,
    );
    expect(seen[0]).toBe(seen[seen.length - 1]);
    await rerender(
      <ThemeProvider scheme="light">
        <Box />
        <Spy />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('box').props.style).toEqual(
      expect.objectContaining({ backgroundColor: '#F5F7FA' }),
    );
  });
});
