import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as FileSystem from 'expo-file-system';
import type { ComponentProps } from 'react';
import { Appearance } from 'react-native';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut } from '../../src/api/types';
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

async function renderSettings() {
  const props = { navigation: { navigate } } as unknown as ComponentProps<typeof SettingsScreen>;
  return await renderWithProviders(
    <ThemeProvider>
      <SettingsScreen {...props} />
    </ThemeProvider>,
  );
}

beforeEach(() => {
  navigate.mockReset();
  fs.__reset();
  (Appearance as unknown as { setColorScheme: unknown }).setColorScheme = jest.fn();
  usePreferencesStore.setState({ status: 'ready', theme: 'dark', saveFailed: false });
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
    expect(screen.queryByText(/Couldn't save your choice/)).toBeNull();
    await fireEvent.press(screen.getByTestId('theme-option-light'));
    expect(
      await screen.findByText(
        "Couldn't save your choice on this phone. It applies until you close the app.",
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

  it('has no filled primary button', async () => {
    await renderSettings();
    expect(screen.queryByTestId('button-sign-in')).toBeNull();
    for (const row of screen.getAllByRole('button')) {
      expect(row).not.toHaveStyle({ backgroundColor: DARK_THEME.colors.primaryFill });
    }
  });

  it('has the Developer section with the design preview row in development', async () => {
    await renderSettings();
    expect(screen.getByText('Developer')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('settings-design-preview'));
    expect(navigate).toHaveBeenLastCalledWith('DesignPreview');
    expect(screen.getByText('Components in both themes')).toBeOnTheScreen();
  });

  it('hides the Developer section in a release build', async () => {
    const globals = globalThis as { __DEV__?: boolean };
    const previous = globals.__DEV__;
    globals.__DEV__ = false;
    try {
      await renderSettings();
      expect(screen.queryByTestId('settings-design-preview')).toBeNull();
      expect(screen.queryByText('Developer')).toBeNull();
    } finally {
      globals.__DEV__ = previous;
    }
  });
});

afterEach(async () => {
  await act(async () => undefined);
});
