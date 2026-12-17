import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import type { ComponentProps, ComponentType } from 'react';

import { ME_QUERY_KEY } from '../../src/api/me';
import { MEMBERS_QUERY_KEY } from '../../src/api/members';
import { queryClient } from '../../src/api/queryClient';
import { REGISTRATION_QUERY_KEY, REGISTRATION_STATUS_QUERY_KEY } from '../../src/api/registration';
import type { MemberOut, MeOut } from '../../src/api/types';
import AccountScreen from '../../src/screens/AccountScreen';
import { useAppLockStore } from '../../src/applock/appLockStore';
import AutomationsScreen from '../../src/screens/AutomationsScreen';
import DashboardScreen from '../../src/screens/DashboardScreen';
import EditDetailsScreen from '../../src/screens/EditDetailsScreen';
import LockScreen from '../../src/screens/LockScreen';
import LoginScreen from '../../src/screens/LoginScreen';
import MembersScreen from '../../src/screens/MembersScreen';
import RegisterScreen from '../../src/screens/RegisterScreen';
import RoomsScreen from '../../src/screens/RoomsScreen';
import { ServerSetupScreen, SwitchServerScreen } from '../../src/screens/ServerScreen';
import SettingsScreen from '../../src/screens/SettingsScreen';
import SplashScreen from '../../src/screens/SplashScreen';
import { useAuthStore } from '../../src/store/authStore';
import { usePreferencesStore } from '../../src/store/preferencesStore';
import { useServerStore } from '../../src/store/serverStore';
import { stackScreenOptions } from '../../src/theme/navigationTheme';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { DARK_THEME, LIGHT_THEME, type Scheme } from '../../src/theme/theme';
import {
  apiResponse,
  renderWithProviders,
  seedActiveServer,
  seedSignedIn,
  TEST_SERVER_ID,
} from '../testUtils';
import { assertAtMostOnePrimary, assertInterOnly, assertTouchTargets } from './helpers';

// Every screen state of design 003, 6.2, rendered in both themes and checked for the three
// design rules: 48 x 48 touch targets, at most one filled primary button per surface, and Inter
// (or the icon font) for all text.

const SERVER_B = '7d1f2a3b-1111-4222-8333-444455556666';
const OWNER_ME: MeOut = {
  user: {
    id: 'u-me',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: '+919876543210',
    created_at: 'x',
  },
  home: { server_id: TEST_SERVER_ID, name: "Asha's Home", role: 'owner' },
};
const MEMBER_ME: MeOut = { ...OWNER_ME, home: { ...OWNER_ME.home, role: 'member' } };

const asha: MemberOut = {
  user_id: 'u-me',
  name: 'Asha Rao',
  email: 'asha@example.com',
  role: 'owner',
  is_you: true,
  actions: ['make_member'],
};
const ravi: MemberOut = {
  user_id: 'u-ravi',
  name: 'Ravi Kumar',
  email: 'ravi@example.com',
  role: 'member',
  is_you: false,
  actions: ['make_owner', 'delete'],
};
const sam: MemberOut = {
  user_id: 'u-sam',
  name: 'Sam Owner',
  email: 'sam@example.com',
  role: 'owner',
  is_you: false,
  actions: [],
};

const navigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn(() => () => undefined),
};
const fetchMock = jest.fn();
const Stack = createNativeStackNavigator();

function withNav<P extends object>(Screen: ComponentType<P>) {
  const props = { navigation } as unknown as P;
  return <Screen {...props} />;
}

function inStack(Screen: ComponentType<never>, scheme: Scheme) {
  const theme = scheme === 'dark' ? DARK_THEME : LIGHT_THEME;
  return (
    <Stack.Navigator screenOptions={stackScreenOptions(theme)}>
      <Stack.Screen name="Screen" component={Screen as ComponentType} />
    </Stack.Navigator>
  );
}

// The members the fetch route answers with; a scenario can narrow it so a refetch keeps its view.
let routedMembers: { members: (typeof asha)[]; owner_count: number } | null = null;

function route(method: string, path: string): unknown {
  if (path === '/api/v1/members') {
    return apiResponse(200, routedMembers ?? { members: [asha, ravi, sam], owner_count: 2 });
  }
  if (path === '/api/v1/server/registration')
    return apiResponse(200, { open: true, locked: false });
  if (path === '/api/v1/auth/registration') return apiResponse(200, { open: true });
  if (path === '/api/v1/me') return apiResponse(200, OWNER_ME);
  return apiResponse(404, { error: { code: 'not_found', message: 'x' } });
}

beforeEach(() => {
  routedMembers = null;
  for (const mock of Object.values(navigation)) mock.mockClear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
    route(init?.method ?? 'GET', url.replace('https://api.test.example', '')),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5 * 60 * 1000 } });
  usePreferencesStore.setState({
    status: 'ready',
    theme: 'dark',
    appLockEnabled: false,
    saveFailed: false,
  });
  (LocalAuthentication as unknown as { __reset: () => void }).__reset();
  useAuthStore.setState({ notice: null });
});

interface State {
  name: string;
  setup: () => void;
  ui: (scheme: Scheme) => ReturnType<typeof inStack>;
  /** Wait until the state is fully shown. */
  ready: () => Promise<unknown>;
  after?: () => Promise<void>;
}

const STATES: State[] = [
  {
    name: 'Server (first run)',
    setup: () => useServerStore.setState({ status: 'ready', servers: [], activeServerId: null }),
    ui: (s) => inStack(ServerSetupScreen as ComponentType<never>, s),
    ready: () => screen.findByText('Connect your Smart Home server'),
  },
  {
    name: 'Server (switch with two saved servers)',
    setup: () => {
      seedSignedIn();
      const now = '2026-12-13T10:00:00Z';
      useServerStore.setState({
        servers: [
          {
            id: TEST_SERVER_ID,
            baseUrl: 'http://192.168.1.20:8000',
            homeName: 'Home',
            addedAt: now,
            lastUsedAt: now,
          },
          {
            id: SERVER_B,
            baseUrl: 'https://cabin.example.com',
            homeName: null,
            addedAt: now,
            lastUsedAt: '2026-12-12T10:00:00Z',
          },
        ],
      });
    },
    ui: (s) => inStack(SwitchServerScreen as ComponentType<never>, s),
    ready: () => screen.findByText('Saved servers'),
  },
  {
    name: 'Login (with notice)',
    setup: () => {
      seedActiveServer();
      useAuthStore.setState({
        status: 'signedOut',
        notice: { message: "You've been signed out.", tone: 'info' },
      });
    },
    ui: (s) => inStack(LoginScreen as ComponentType<never>, s),
    ready: () => screen.findByText("You've been signed out."),
  },
  {
    name: 'Register (form)',
    setup: () => {
      seedActiveServer();
      useAuthStore.setState({ status: 'signedOut' });
    },
    ui: (s) => inStack(RegisterScreen as ComponentType<never>, s),
    ready: () => screen.findByText('Create your account'),
  },
  {
    name: 'Register (closed)',
    setup: () => {
      seedActiveServer();
      useAuthStore.setState({ status: 'signedOut' });
      queryClient.setQueryData(REGISTRATION_STATUS_QUERY_KEY, { open: false });
      fetchMock.mockImplementation(async () => apiResponse(200, { open: false }));
    },
    ui: (s) => inStack(RegisterScreen as ComponentType<never>, s),
    ready: () => screen.findByTestId('register-closed'),
  },
  {
    name: 'Home (owner, connected)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
    },
    ui: () => withNav(DashboardScreen as ComponentType<ComponentProps<typeof DashboardScreen>>),
    ready: () => screen.findByTestId('security-cameras'),
  },
  {
    name: 'Home (member)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    },
    ui: () => withNav(DashboardScreen as ComponentType<ComponentProps<typeof DashboardScreen>>),
    ready: () => screen.findByTestId('security-cameras'),
  },
  {
    name: 'Home (offline with banner)',
    setup: () => {
      seedSignedIn();
      fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    },
    ui: () => withNav(DashboardScreen as ComponentType<ComponentProps<typeof DashboardScreen>>),
    ready: () => screen.findByText("Can't reach your home server"),
  },
  {
    name: 'Home (loading)',
    setup: () => {
      seedSignedIn();
      fetchMock.mockReturnValue(new Promise(() => undefined));
    },
    ui: () => withNav(DashboardScreen as ComponentType<ComponentProps<typeof DashboardScreen>>),
    ready: () => screen.findByLabelText('Loading your home'),
  },
  {
    name: 'Rooms',
    setup: () => undefined,
    ui: () => <RoomsScreen />,
    ready: () => screen.findByTestId('screen-rooms'),
  },
  {
    name: 'Automations',
    setup: () => undefined,
    ui: () => <AutomationsScreen />,
    ready: () => screen.findByTestId('screen-automations'),
  },
  {
    name: 'Settings (owner)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
    },
    ui: () => withNav(SettingsScreen as ComponentType<ComponentProps<typeof SettingsScreen>>),
    ready: () => screen.findByTestId('screen-settings'),
  },
  {
    name: 'Settings (app lock available)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
    },
    ui: () => withNav(SettingsScreen as ComponentType<ComponentProps<typeof SettingsScreen>>),
    ready: async () => {
      const toggle = await screen.findByTestId('switch-app-lock');
      await waitFor(() => expect(toggle.props.accessibilityState.disabled).toBe(false));
    },
  },
  {
    name: 'Settings (app lock unavailable)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
      (LocalAuthentication as unknown as { __setLevel: (v: number) => void }).__setLevel(0);
    },
    ui: () => withNav(SettingsScreen as ComponentType<ComponentProps<typeof SettingsScreen>>),
    ready: () => screen.findByTestId('app-lock-unavailable'),
  },
  {
    name: 'Settings (app lock on)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
      usePreferencesStore.setState({ appLockEnabled: true });
    },
    ui: () => withNav(SettingsScreen as ComponentType<ComponentProps<typeof SettingsScreen>>),
    ready: () => screen.findByTestId('app-lock-note'),
  },
  {
    name: 'Settings (member)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    },
    ui: () => withNav(SettingsScreen as ComponentType<ComponentProps<typeof SettingsScreen>>),
    ready: () => screen.findByTestId('settings-account'),
  },
  {
    name: 'Members (list with actions)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
      queryClient.setQueryData(MEMBERS_QUERY_KEY, { members: [asha, ravi, sam], owner_count: 2 });
      queryClient.setQueryData(REGISTRATION_QUERY_KEY, { open: true, locked: false });
    },
    ui: () => withNav(MembersScreen as ComponentType<ComponentProps<typeof MembersScreen>>),
    ready: () => screen.findByTestId('member-u-ravi'),
  },
  {
    name: 'Account (member)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    },
    ui: () => withNav(AccountScreen as ComponentType<ComponentProps<typeof AccountScreen>>),
    ready: () => screen.findByTestId('button-delete-my-account'),
  },
  {
    name: 'Account (last owner)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
      routedMembers = { members: [asha], owner_count: 1 };
      queryClient.setQueryData(MEMBERS_QUERY_KEY, routedMembers);
    },
    ui: () => withNav(AccountScreen as ComponentType<ComponentProps<typeof AccountScreen>>),
    ready: () => screen.findByTestId('button-go-to-members'),
  },
  {
    name: 'Account (sheet open)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, MEMBER_ME);
    },
    ui: () => withNav(AccountScreen as ComponentType<ComponentProps<typeof AccountScreen>>),
    ready: () => screen.findByTestId('button-delete-my-account'),
    after: async () => {
      await fireEvent.press(screen.getByTestId('button-delete-my-account'));
      await screen.findByText('Delete your account?');
    },
  },
  {
    name: 'Account (owner, details and Rename)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
      queryClient.setQueryData(MEMBERS_QUERY_KEY, { members: [asha, sam], owner_count: 2 });
    },
    ui: () => withNav(AccountScreen as ComponentType<ComponentProps<typeof AccountScreen>>),
    ready: () => screen.findByTestId('button-rename-home'),
  },
  {
    name: 'Account (rename sheet open)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
      queryClient.setQueryData(MEMBERS_QUERY_KEY, { members: [asha, sam], owner_count: 2 });
    },
    ui: () => withNav(AccountScreen as ComponentType<ComponentProps<typeof AccountScreen>>),
    ready: () => screen.findByTestId('button-rename-home'),
    after: async () => {
      await fireEvent.press(screen.getByTestId('button-rename-home'));
      await screen.findByText('Rename your home');
      await fireEvent.changeText(screen.getByTestId('input-home-name'), '   ');
      await fireEvent.press(screen.getByTestId('button-save-home-name'));
      await screen.findByText('Enter a name for your home.');
    },
  },
  {
    name: 'Edit details (no phone)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, {
        ...OWNER_ME,
        user: { ...OWNER_ME.user, phone: null },
      });
    },
    ui: (s) => inStack(EditDetailsScreen as ComponentType<never>, s),
    ready: () => screen.findByTestId('button-save-changes'),
  },
  {
    name: 'Edit details (with errors)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
    },
    ui: (s) => inStack(EditDetailsScreen as ComponentType<never>, s),
    ready: () => screen.findByTestId('button-save-changes'),
    after: async () => {
      await fireEvent.changeText(screen.getByTestId('input-name'), '');
      await fireEvent.changeText(screen.getByTestId('input-phone-optional'), '12');
      await fireEvent.press(screen.getByTestId('button-save-changes'));
      await screen.findByText('Enter your name.');
    },
  },
  {
    name: 'Edit details (email changed, password field shown)',
    setup: () => {
      seedSignedIn();
      queryClient.setQueryData(ME_QUERY_KEY, OWNER_ME);
    },
    ui: (s) => inStack(EditDetailsScreen as ComponentType<never>, s),
    ready: () => screen.findByTestId('button-save-changes'),
    after: async () => {
      await fireEvent.changeText(screen.getByTestId('input-email'), 'new@example.com');
      await screen.findByTestId('input-current-password');
      await fireEvent.press(screen.getByTestId('button-save-changes'));
      await screen.findByText('Enter your current password to change your email.');
    },
  },
  {
    name: 'Server (switch, Remove buttons)',
    setup: () => {
      seedSignedIn();
    },
    ui: (s) => inStack(SwitchServerScreen as ComponentType<never>, s),
    ready: () => screen.findByTestId('button-remove-server-' + TEST_SERVER_ID),
  },
  {
    name: 'Lock screen (locked)',
    setup: () => useAppLockStore.setState({ phase: 'locked', error: null, prompting: false }),
    ui: () => <LockScreen mode="locked" />,
    ready: () => screen.findByTestId('screen-app-lock'),
  },
  {
    name: 'Lock screen (with error)',
    setup: () =>
      useAppLockStore.setState({ phase: 'locked', error: "Couldn't unlock. Try again." }),
    ui: () => <LockScreen mode="locked" />,
    ready: () => screen.findByTestId('app-lock-error'),
  },
  {
    name: 'Lock screen (cover)',
    setup: () => useAppLockStore.setState({ phase: 'unlocked', error: null }),
    ui: () => <LockScreen mode="cover" />,
    ready: () => screen.findByTestId('app-lock-cover'),
  },
  {
    name: 'Splash',
    setup: () => undefined,
    ui: () => <SplashScreen />,
    ready: () => screen.findByLabelText('Loading Smart Home'),
  },
];

describe.each([
  ['dark', DARK_THEME],
  ['light', LIGHT_THEME],
] as const)('design rules (%s)', (scheme, theme) => {
  it.each(STATES.map((state) => [state.name, state] as const))('%s', async (_name, state) => {
    state.setup();
    await renderWithProviders(<ThemeProvider scheme={scheme}>{state.ui(scheme)}</ThemeProvider>);
    await state.ready();
    await state.after?.();
    await waitFor(() => expect(screen.root).toBeTruthy());

    const root = screen.root;
    if (!root) throw new Error('nothing rendered');
    assertTouchTargets(root);
    assertAtMostOnePrimary(root, theme);
    assertInterOnly(root);
  });
});
