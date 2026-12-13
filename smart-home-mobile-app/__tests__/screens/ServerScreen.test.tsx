import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Keychain from 'react-native-keychain';

import ServerScreen, { type ServerScreenMode } from '../../src/screens/ServerScreen';
import { checkServer, ServerCheckError } from '../../src/server/checkServer';
import { E1, E10, E11, E6, E7, E8, E9 } from '../../src/server/messages';
import { ServerStorageError } from '../../src/server/serverStorage';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { renderWithProviders } from '../testUtils';

jest.mock('../../src/server/checkServer', () => ({
  ...jest.requireActual('../../src/server/checkServer'),
  checkServer: jest.fn(),
}));

const checkMock = jest.mocked(checkServer);
const goBack = jest.fn();
const ID_A = '5b0c8f7e-0c1e-4c39-9a51-0f3f2b7d4a10';
const ID_B = '7d1f2a3b-1111-4222-8333-444455556666';

const Stack = createNativeStackNavigator();

async function renderServer(mode: ServerScreenMode) {
  function Screen() {
    return <ServerScreen mode={mode} navigation={{ goBack }} />;
  }
  return await renderWithProviders(
    <Stack.Navigator>
      <Stack.Screen name="Server" component={Screen} />
    </Stack.Navigator>,
  );
}

function seedServers() {
  useServerStore.setState({
    status: 'ready',
    activeServerId: ID_A,
    servers: [
      {
        id: ID_A,
        baseUrl: 'http://192.168.1.20:8000',
        homeName: "Priya's Home",
        addedAt: '2026-12-01T10:00:00Z',
        lastUsedAt: '2026-12-10T10:00:00Z',
      },
      {
        id: ID_B,
        baseUrl: 'https://home.example.com',
        homeName: null,
        addedAt: '2026-12-02T10:00:00Z',
        lastUsedAt: '2026-12-12T10:00:00Z',
      },
    ],
  });
}

async function typeAddressAndRegister(text: string) {
  await fireEvent.changeText(screen.getByTestId('input-server-address'), text);
  await fireEvent.press(screen.getByTestId('button-register-my-server'));
}

beforeEach(() => {
  (Keychain as unknown as { __reset: () => void }).__reset();
  jest.clearAllMocks();
  checkMock.mockReset();
  useServerStore.setState({ status: 'ready', servers: [], activeServerId: null });
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null });
});

describe('ServerScreen firstRun', () => {
  it('shows the heading, intro, field and button, and no list', async () => {
    await renderServer('firstRun');
    expect(screen.getByText('Connect your Smart Home server')).toBeOnTheScreen();
    expect(
      screen.getByText('Enter the address of the Smart Home server in your home.'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('input-server-address')).toBeOnTheScreen();
    expect(screen.getByTestId('button-register-my-server')).toBeOnTheScreen();
    expect(
      screen.getByText('For example 192.168.1.20:8000 or https://home.example.com'),
    ).toBeOnTheScreen();
    expect(screen.queryByText('Saved servers')).toBeNull();
  });

  it('does not show saved servers even when some exist', async () => {
    seedServers();
    await renderServer('firstRun');
    expect(screen.queryByText('Saved servers')).toBeNull();
  });

  it.each([
    ['empty address (E1)', E1],
    ['unreachable (E6)', E6],
    ['not a Smart Home server (E7)', E7],
    ['wrong version (E8)', E8],
  ])('shows %s under the field and stays', async (_name, message) => {
    checkMock.mockRejectedValue(new ServerCheckError(message));
    await renderServer('firstRun');
    await typeAddressAndRegister('192.168.1.20:8000');
    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(screen.getByTestId('input-server-address').props.value).toBe('192.168.1.20:8000');
    expect(useServerStore.getState().activeServerId).toBeNull();
    expect(goBack).not.toHaveBeenCalled();
  });

  it('disables inputs and shows loading while checking', async () => {
    let resolve!: (v: { serverId: string; baseUrl: string }) => void;
    checkMock.mockReturnValue(new Promise((r) => (resolve = r)));
    await renderServer('firstRun');
    await typeAddressAndRegister('192.168.1.20:8000');
    expect(screen.getByTestId('input-server-address').props.editable).toBe(false);
    expect(screen.getByTestId('button-register-my-server')).toBeDisabled();
    await act(async () => resolve({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' }));
  });

  it('on success saves and activates the server', async () => {
    checkMock.mockResolvedValue({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    await renderServer('firstRun');
    await typeAddressAndRegister(' 192.168.1.20:8000 ');
    await waitFor(() => expect(useServerStore.getState().activeServerId).toBe(ID_A));
    expect(checkMock).toHaveBeenCalledWith(' 192.168.1.20:8000 ');
    expect(useServerStore.getState().servers[0]?.baseUrl).toBe('http://192.168.1.20:8000');
    expect(goBack).not.toHaveBeenCalled();
  });

  it('shows E9 when the keychain refuses and keeps the old state', async () => {
    checkMock.mockResolvedValue({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    jest.mocked(Keychain).setGenericPassword.mockResolvedValueOnce(false);
    await renderServer('firstRun');
    await typeAddressAndRegister('192.168.1.20:8000');
    expect(await screen.findByText(E9)).toBeOnTheScreen();
    expect(useServerStore.getState().activeServerId).toBeNull();
  });

  it('shows E11 at the 20-server cap', async () => {
    useServerStore.setState({
      servers: Array.from({ length: 20 }, (_, i) => ({
        id: `id-${i}`,
        baseUrl: `http://10.0.0.${i + 1}`,
        homeName: null,
        addedAt: 'x',
        lastUsedAt: 'x',
      })),
    });
    checkMock.mockResolvedValue({ serverId: ID_B, baseUrl: 'http://10.0.9.9' });
    await renderServer('firstRun');
    await typeAddressAndRegister('10.0.9.9');
    expect(await screen.findByText(E11)).toBeOnTheScreen();
  });

  it('submits from the keyboard Go key', async () => {
    checkMock.mockResolvedValue({ serverId: ID_A, baseUrl: 'http://192.168.1.20:8000' });
    await renderServer('firstRun');
    await fireEvent.changeText(screen.getByTestId('input-server-address'), '192.168.1.20:8000');
    await fireEvent(screen.getByTestId('input-server-address'), 'submitEditing');
    await waitFor(() => expect(useServerStore.getState().activeServerId).toBe(ID_A));
  });

  it('maps an unexpected error to E9 (no raw text)', async () => {
    checkMock.mockRejectedValue(new ServerStorageError('raw secret detail'));
    await renderServer('firstRun');
    await typeAddressAndRegister('x');
    expect(await screen.findByText(E9)).toBeOnTheScreen();
    expect(screen.queryByText('raw secret detail')).toBeNull();
  });
});

describe('ServerScreen change mode', () => {
  beforeEach(seedServers);

  it('lists saved servers newest first and marks the current one', async () => {
    await renderServer('change');
    expect(screen.getByText('Choose a server')).toBeOnTheScreen();
    expect(screen.getByText('Saved servers')).toBeOnTheScreen();
    const rows = screen.getAllByTestId(/^server-row-/);
    expect(rows.map((r) => r.props.testID)).toEqual([`server-row-${ID_B}`, `server-row-${ID_A}`]);
    expect(screen.getByText("Priya's Home")).toBeOnTheScreen();
    expect(screen.getByText('http://192.168.1.20:8000')).toBeOnTheScreen();
    // the unnamed server shows its address (no https://) as the title
    expect(screen.getAllByText('home.example.com').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Current')).toHaveLength(1);
    expect(
      screen.getByLabelText("Priya's Home, http://192.168.1.20:8000, current server"),
    ).toBeOnTheScreen();
  });

  it('tapping the current row only goes back', async () => {
    await renderServer('change');
    await fireEvent.press(screen.getByTestId(`server-row-${ID_A}`));
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(checkMock).not.toHaveBeenCalled();
  });

  it('choosing another saved server checks it, activates it and goes back', async () => {
    checkMock.mockResolvedValue({ serverId: ID_B, baseUrl: 'https://home.example.com' });
    await renderServer('change');
    await fireEvent.press(screen.getByTestId(`server-row-${ID_B}`));
    await waitFor(() => expect(goBack).toHaveBeenCalledTimes(1));
    expect(checkMock).toHaveBeenCalledWith('https://home.example.com');
    expect(useServerStore.getState().activeServerId).toBe(ID_B);
  });

  it('shows E10 and changes nothing when a saved address now answers as another server', async () => {
    checkMock.mockResolvedValue({ serverId: ID_A, baseUrl: 'https://home.example.com' });
    await renderServer('change');
    await fireEvent.press(screen.getByTestId(`server-row-${ID_B}`));
    expect(await screen.findByText(E10)).toBeOnTheScreen();
    expect(useServerStore.getState().activeServerId).toBe(ID_A);
    expect(useServerStore.getState().servers).toHaveLength(2);
    expect(goBack).not.toHaveBeenCalled();
  });

  it('shows E6 under the list and changes nothing when a saved server is unreachable', async () => {
    checkMock.mockRejectedValue(new ServerCheckError(E6));
    await renderServer('change');
    await fireEvent.press(screen.getByTestId(`server-row-${ID_B}`));
    expect(await screen.findByText(E6)).toBeOnTheScreen();
    expect(useServerStore.getState().activeServerId).toBe(ID_A);
  });

  it('a newly registered address is activated, then goes back', async () => {
    checkMock.mockResolvedValue({
      serverId: '9e9e9e9e-1111-4222-8333-444455556666',
      baseUrl: 'http://10.0.0.7',
    });
    await renderServer('change');
    await typeAddressAndRegister('10.0.0.7');
    await waitFor(() => expect(goBack).toHaveBeenCalledTimes(1));
    expect(useServerStore.getState().activeServerId).toBe('9e9e9e9e-1111-4222-8333-444455556666');
    expect(useServerStore.getState().servers).toHaveLength(3);
  });

  it('shows no list when nothing is saved', async () => {
    useServerStore.setState({ servers: [], activeServerId: null });
    await renderServer('change');
    expect(screen.queryByText('Saved servers')).toBeNull();
  });
});

describe('ServerScreen switch mode', () => {
  const switchMock = jest.fn();

  beforeEach(() => {
    seedServers();
    switchMock.mockReset();
    useAuthStore.setState({ switchToServer: switchMock });
  });

  it('a chosen saved server runs switchToServer and stays open when switched', async () => {
    switchMock.mockResolvedValue('switched');
    checkMock.mockResolvedValue({ serverId: ID_B, baseUrl: 'https://home.example.com' });
    await renderServer('switch');
    await fireEvent.press(screen.getByTestId(`server-row-${ID_B}`));
    await waitFor(() =>
      expect(switchMock).toHaveBeenCalledWith({
        serverId: ID_B,
        baseUrl: 'https://home.example.com',
      }),
    );
    expect(goBack).not.toHaveBeenCalled();
  });

  it('a new address runs switchToServer; same goes back', async () => {
    switchMock.mockResolvedValue('same');
    checkMock.mockResolvedValue({ serverId: ID_A, baseUrl: 'http://192.168.1.20:9000' });
    await renderServer('switch');
    await typeAddressAndRegister('192.168.1.20:9000');
    await waitFor(() => expect(goBack).toHaveBeenCalledTimes(1));
    expect(switchMock).toHaveBeenCalledTimes(1);
  });

  it('shows E9 when switchToServer fails to save', async () => {
    switchMock.mockRejectedValue(new ServerStorageError());
    checkMock.mockResolvedValue({ serverId: ID_B, baseUrl: 'http://10.0.0.9' });
    await renderServer('switch');
    await typeAddressAndRegister('10.0.0.9');
    expect(await screen.findByText(E9)).toBeOnTheScreen();
  });

  it('tapping the current row goes back without switching', async () => {
    await renderServer('switch');
    await fireEvent.press(screen.getByTestId(`server-row-${ID_A}`));
    expect(goBack).toHaveBeenCalledTimes(1);
    expect(switchMock).not.toHaveBeenCalled();
  });
});
