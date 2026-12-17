import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as FileSystem from 'expo-file-system';
import * as LocalAuthentication from 'expo-local-authentication';
import type { ComponentProps } from 'react';
import { Appearance, AppState, type AppStateStatus } from 'react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut } from '../../src/api/types';
import { useAppLockStore } from '../../src/applock/appLockStore';
import SettingsScreen from '../../src/screens/SettingsScreen';
import { usePreferencesStore } from '../../src/store/preferencesStore';
import { useServerStore } from '../../src/store/serverStore';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { DARK_THEME, LIGHT_THEME } from '../../src/theme/theme';
import { renderWithProviders, seedSignedIn, TEST_SERVER_ID } from '../testUtils';

const fs = FileSystem as unknown as {
  __files: Map<string, string>;
  __failures: { read: boolean; write: boolean };
  __reset: () => void;
};

const ME: MeOut = {
  user: { id: 'u1', name: 'Asha Rao', email: 'a@example.com', phone: null, created_at: 'x' },
  home: { server_id: TEST_SERVER_ID, name: "Asha's Home", role: 'owner' },
};
const MEMBER_ME: MeOut = { ...ME, home: { ...ME.home, role: 'member' } };

const navigate = jest.fn();
const focusListeners: (() => void)[] = [];
const addListener = jest.fn((_event: string, callback: () => void) => {
  focusListeners.push(callback);
  return () => undefined;
});
const authMock = LocalAuthentication as unknown as {
  __setHasHardware: (value: boolean | Error) => void;
  __setLevel: (value: number | Error) => void;
  __setResult: (value: unknown) => void;
  __reset: () => void;
};

async function renderSettings() {
  const props = { navigation: { navigate, addListener } } as unknown as ComponentProps<
    typeof SettingsScreen
  >;
  return await renderWithProviders(
    <ThemeProvider>
      <SettingsScreen {...props} />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  navigate.mockReset();
  addListener.mockClear();
  focusListeners.length = 0;
  authMock.__reset();
  fs.__reset();
  (Appearance as unknown as { setColorScheme: unknown }).setColorScheme = jest.fn();
  usePreferencesStore.setState({
    status: 'ready',
    theme: 'dark',
    appLockEnabled: false,
    appLockOffered: false,
    saveFailed: false,
  });
  useAppLockStore.setState({ phase: 'off', everUnlocked: true, prompting: false, error: null });
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  seedSignedIn();
  useServerStore.setState({
    servers: [
      {
        id: TEST_SERVER_ID,
        baseUrl: 'http://192.168.1.20:8000',
        homeName: null,
        addedAt: 'x',
        lastUsedAt: 'x',
      },
    ],
  });
  queryClient.setQueryData(ME_QUERY_KEY, ME);
});

describe('SettingsScreen theme choice', () => {
  it('shows a Theme radio group with three radios and Dark checked', async () => {
    await renderSettings();
    expect(screen.getByTestId('screen-settings')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Settings' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Theme').props.accessibilityRole).toBe('radiogroup');
    const states = ['dark', 'light', 'system'].map(
      (key) => screen.getByTestId(`theme-option-${key}`).props.accessibilityState.checked,
    );
    expect(states).toEqual([true, false, false]);
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'Use device setting' })).toBeOnTheScreen();
    expect(
      screen.getByText("Use device setting follows your phone's dark mode."),
    ).toBeOnTheScreen();
  });

  it('tapping Light re-themes the screen at once and saves the choice', async () => {
    await renderSettings();
    expect(screen.getByText('Appearance')).toHaveStyle({ color: DARK_THEME.colors.textPrimary });
    await fireEvent.press(screen.getByTestId('theme-option-light'));
    expect(screen.getByTestId('theme-option-light').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('theme-option-dark').props.accessibilityState.checked).toBe(false);
    expect(screen.getByText('Appearance')).toHaveStyle({ color: LIGHT_THEME.colors.textPrimary });
    expect(usePreferencesStore.getState().theme).toBe('light');
    await waitFor(() =>
      expect(JSON.parse(fs.__files.get('file:///document/preferences.json') ?? '{}')).toEqual({
        v: 1,
        theme: 'light',
        appLock: { enabled: false, offered: false },
      }),
    );
  });

  it('tapping Use device setting selects it', async () => {
    await renderSettings();
    await fireEvent.press(screen.getByTestId('theme-option-system'));
    expect(screen.getByTestId('theme-option-system').props.accessibilityState.checked).toBe(true);
    expect(Appearance.setColorScheme).toHaveBeenCalledWith('auto');
  });

  it('shows the save-failed text when the choice cannot be saved, and still applies it', async () => {
    fs.__failures.write = true;
    await renderSettings();
    expect(screen.queryByText(/Couldn't save this setting/)).toBeNull();
    await fireEvent.press(screen.getByTestId('theme-option-light'));
    expect(
      await screen.findByText(
        "Couldn't save this setting on this phone. It applies until you close the app.",
      ),
    ).toHaveStyle({ color: LIGHT_THEME.colors.alertText });
    expect(screen.getByTestId('theme-option-light').props.accessibilityState.checked).toBe(true);
  });
});

describe('SettingsScreen Your home rows', () => {
  it('shows Account, Members and Switch server to an owner, and each opens its screen', async () => {
    await renderSettings();
    await fireEvent.press(screen.getByTestId('settings-account'));
    expect(navigate).toHaveBeenLastCalledWith('Account');
    await fireEvent.press(screen.getByTestId('settings-members'));
    expect(navigate).toHaveBeenLastCalledWith('Members');
    await fireEvent.press(screen.getByTestId('settings-switch-server'));
    expect(navigate).toHaveBeenLastCalledWith('SwitchServer');
  });

  it('shows the subtitles and the server address', async () => {
    await renderSettings();
    expect(screen.getByText('Your details and account')).toBeOnTheScreen();
    expect(screen.getByText('Manage people and registration')).toBeOnTheScreen();
    expect(screen.getByText('http://192.168.1.20:8000')).toBeOnTheScreen();
  });

  it('hides Members from a member', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    await renderSettings();
    expect(screen.queryByTestId('settings-members')).toBeNull();
    expect(screen.getByTestId('settings-account')).toBeOnTheScreen();
  });

  it('shows or hides Members when the role in /me changes', async () => {
    queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    await renderSettings();
    expect(screen.queryByTestId('settings-members')).toBeNull();
    await act(async () => queryClient.setQueryData(ME_QUERY_KEY, ME));
    expect(await screen.findByTestId('settings-members')).toBeOnTheScreen();
    await act(async () => queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME));
    await waitFor(() => expect(screen.queryByTestId('settings-members')).toBeNull());
  });

  it('has no filled primary button', async () => {
    await renderSettings();
    expect(screen.queryByTestId('button-sign-in')).toBeNull();
    for (const row of screen.getAllByRole('button')) {
      expect(row).not.toHaveStyle({ backgroundColor: DARK_THEME.colors.primaryFill });
    }
  });

  it('has no Developer section and no design preview row', async () => {
    await renderSettings();
    expect(screen.queryByText('Developer')).toBeNull();
    expect(screen.queryByTestId('settings-design-preview')).toBeNull();
  });
});

describe('SettingsScreen App lock section', () => {
  const { SecurityLevel } = LocalAuthentication;
  const switchEl = () => screen.getByTestId('switch-app-lock');

  it('shows the section, the row texts and an enabled switch that is off', async () => {
    await renderSettings();
    expect(await screen.findByText('App lock')).toBeOnTheScreen();
    expect(screen.getByText('Fingerprint unlock')).toBeOnTheScreen();
    expect(screen.getByText('Ask when the app opens and after 1 minute away')).toBeOnTheScreen();
    expect(switchEl().props.accessibilityLabel).toBe('Fingerprint unlock');
    await waitFor(() => expect(switchEl().props.accessibilityState.disabled).toBe(false));
    expect(switchEl().props.accessibilityState.checked).toBe(false);
    expect(screen.queryByTestId('app-lock-unavailable')).toBeNull();
    expect(screen.queryByTestId('app-lock-note')).toBeNull();
  });

  it('sits between Appearance and Your home', async () => {
    await renderSettings();
    const order = ['Appearance', 'App lock', 'Your home'].map((t) =>
      JSON.stringify(screen.toJSON()).indexOf(`"${t}"`),
    );
    expect(order[0]).toBeGreaterThan(-1);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  it.each([
    [
      'no sensor',
      () => authMock.__setHasHardware(false),
      "This phone has no fingerprint sensor, so fingerprint unlock isn't available.",
    ],
    [
      'no screen lock',
      () => authMock.__setLevel(SecurityLevel.NONE),
      "Set up a screen lock and add a fingerprint in your phone's settings to use fingerprint unlock.",
    ],
    [
      'screen lock only',
      () => authMock.__setLevel(SecurityLevel.SECRET),
      "Add a fingerprint in your phone's settings to use fingerprint unlock.",
    ],
    [
      'a native error',
      () => authMock.__setLevel(new Error('native')),
      "Couldn't check this phone's fingerprint settings. Try again later.",
    ],
  ])('disables the switch and explains: %s', async (_name, arrange, text) => {
    arrange();
    await renderSettings();
    expect(await screen.findByTestId('app-lock-unavailable')).toHaveTextContent(text);
    expect(switchEl().props.accessibilityState.disabled).toBe(true);
    expect(screen.queryByTestId('app-lock-note')).toBeNull();
  });

  it('turning it on confirms once and shows on only after success', async () => {
    await renderSettings();
    await waitFor(() => expect(switchEl().props.accessibilityState.disabled).toBe(false));
    await fireEvent(switchEl(), 'valueChange', true);
    await waitFor(() => expect(switchEl().props.accessibilityState.checked).toBe(true));
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(usePreferencesStore.getState().appLockEnabled).toBe(true);
    expect(screen.getByTestId('app-lock-note')).toHaveTextContent(
      'The app also hides its screens in recent apps and blocks screenshots while this is on.',
    );
  });

  it('a cancelled prompt leaves it off and shows no message', async () => {
    authMock.__setResult({ success: false, error: 'user_cancel' });
    await renderSettings();
    await waitFor(() => expect(switchEl().props.accessibilityState.disabled).toBe(false));
    await fireEvent(switchEl(), 'valueChange', true);
    await waitFor(() => expect(LocalAuthentication.authenticateAsync).toHaveBeenCalled());
    expect(switchEl().props.accessibilityState.checked).toBe(false);
    expect(screen.queryByTestId('app-lock-error')).toBeNull();
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
  });

  it('a failed confirmation says the lock is still off', async () => {
    authMock.__setResult({ success: false, error: 'lockout' });
    await renderSettings();
    await waitFor(() => expect(switchEl().props.accessibilityState.disabled).toBe(false));
    await fireEvent(switchEl(), 'valueChange', true);
    expect(await screen.findByTestId('app-lock-error')).toHaveTextContent(
      "Couldn't confirm your fingerprint. Fingerprint unlock is still off.",
    );
    expect(switchEl().props.accessibilityState.checked).toBe(false);
  });

  it('turning it off stops the lock at once, without a prompt', async () => {
    usePreferencesStore.setState({ appLockEnabled: true });
    useAppLockStore.setState({ phase: 'unlocked' });
    await renderSettings();
    await fireEvent(switchEl(), 'valueChange', false);
    await waitFor(() => expect(switchEl().props.accessibilityState.checked).toBe(false));
    expect(LocalAuthentication.authenticateAsync).not.toHaveBeenCalled();
    expect(useAppLockStore.getState().phase).toBe('off');
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
  });

  it('keeps an on switch usable even when availability is bad, so it can be turned off', async () => {
    usePreferencesStore.setState({ appLockEnabled: true });
    authMock.__setLevel(SecurityLevel.SECRET);
    await renderSettings();
    await act(async () => undefined);
    expect(switchEl().props.accessibilityState.disabled).toBe(false);
  });

  it('reads availability again on focus and when the app becomes active', async () => {
    let appStateListener: ((state: AppStateStatus) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateListener = handler as (state: AppStateStatus) => void;
      return { remove: jest.fn() } as never;
    });
    authMock.__setLevel(SecurityLevel.SECRET);
    await renderSettings();
    expect(await screen.findByTestId('app-lock-unavailable')).toBeOnTheScreen();

    authMock.__setLevel(SecurityLevel.BIOMETRIC_STRONG); // the user added a fingerprint
    await act(async () => focusListeners.forEach((l) => l()));
    await waitFor(() => expect(screen.queryByTestId('app-lock-unavailable')).toBeNull());

    authMock.__setLevel(SecurityLevel.NONE);
    await act(async () => (appStateListener as unknown as (s: AppStateStatus) => void)('active'));
    expect(await screen.findByTestId('app-lock-unavailable')).toBeOnTheScreen();
  });

  it('keeps the lock off and says so when the lock setting cannot be saved', async () => {
    fs.__failures.write = true;
    await renderSettings();
    await waitFor(() => expect(switchEl().props.accessibilityState.disabled).toBe(false));
    await fireEvent(switchEl(), 'valueChange', true);
    expect(await screen.findByTestId('app-lock-error')).toBeOnTheScreen();
    expect(switchEl().props.accessibilityState.checked).toBe(false);
  });
});

afterEach(async () => {
  await act(async () => undefined);
});
