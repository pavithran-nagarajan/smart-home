import { act, render, screen } from '@testing-library/react-native';
import * as ExpoFont from 'expo-font';
import { StatusBar } from 'expo-status-bar';

import App from '../src/App';
import { useAppLockStore } from '../src/applock/appLockStore';
import { usePreferencesStore } from '../src/store/preferencesStore';
import { useAuthStore } from '../src/store/authStore';
import { useServerStore } from '../src/store/serverStore';

jest.mock('../src/store/bootstrap', () => ({ bootstrapApp: jest.fn(async () => undefined) }));
jest.mock('expo-status-bar', () => ({ StatusBar: jest.fn(() => null) }));
jest.mock('../src/navigation/RootNavigator', () => {
  const { Text } = jest.requireActual('react-native');
  return { __esModule: true, default: () => <Text>navigator</Text> };
});

// The root __mocks__ fake, imported the same way the app does.
const fontMock = ExpoFont as unknown as {
  __setUseFontsResult: (r: [boolean, Error | null]) => void;
  __resetUseFontsResult: () => void;
};

beforeEach(() => {
  fontMock.__resetUseFontsResult();
  jest.mocked(StatusBar).mockClear();
  useServerStore.setState({ status: 'ready' });
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
  usePreferencesStore.setState({ status: 'ready', theme: 'dark', saveFailed: false });
  useAppLockStore.setState({ phase: 'off', everUnlocked: true, covered: false });
});

describe('App shell', () => {
  it('shows the splash until the fonts are loaded', async () => {
    fontMock.__setUseFontsResult([false, null]);
    await render(<App />);
    expect(screen.getByLabelText('Loading Smart Home')).toBeTruthy();
    expect(screen.queryByText('navigator')).toBeNull();
  });

  it('shows the splash until the preferences are ready', async () => {
    usePreferencesStore.setState({ status: 'booting' });
    await render(<App />);
    expect(screen.getByLabelText('Loading Smart Home')).toBeTruthy();
    expect(screen.queryByText('navigator')).toBeNull();
    await act(async () => usePreferencesStore.setState({ status: 'ready' }));
    expect(screen.getByText('navigator')).toBeTruthy();
  });

  it('shows the splash until the lock phase is known, even when the preferences are ready', async () => {
    useAppLockStore.setState({ phase: 'starting', everUnlocked: false });
    await render(<App />);
    expect(screen.getByLabelText('Loading Smart Home')).toBeTruthy();
    expect(screen.queryByText('navigator')).toBeNull();
    expect(screen.queryByTestId('screen-app-lock')).toBeNull();
    await act(async () => useAppLockStore.setState({ phase: 'off', everUnlocked: true }));
    expect(screen.getByText('navigator')).toBeTruthy();
  });

  it('shows the app when fonts and preferences are ready', async () => {
    await render(<App />);
    expect(screen.getByText('navigator')).toBeTruthy();
    expect(jest.mocked(ExpoFont.useFonts)).toHaveBeenCalled();
  });

  it('continues with the system font when the fonts fail to load', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    fontMock.__setUseFontsResult([false, new Error('boom')]);
    await render(<App />);
    expect(screen.getByText('navigator')).toBeTruthy();
  });

  it('the status bar style follows the scheme', async () => {
    await render(<App />);
    expect(jest.mocked(StatusBar).mock.calls.at(-1)?.[0]).toMatchObject({ style: 'light' });
    jest.mocked(StatusBar).mockClear();
    await act(async () => usePreferencesStore.setState({ theme: 'light' }));
    expect(jest.mocked(StatusBar).mock.calls.at(-1)?.[0]).toMatchObject({ style: 'dark' });
  });
});
