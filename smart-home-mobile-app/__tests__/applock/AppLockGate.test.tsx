import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { AppState, BackHandler, Text, type AppStateStatus } from 'react-native';

import AppLockGate from '../../src/applock/AppLockGate';
import { useAppLockStore } from '../../src/applock/appLockStore';
import * as biometrics from '../../src/applock/biometrics';
import { ThemeProvider } from '../../src/theme/ThemeProvider';

jest.mock('../../src/applock/biometrics');
const mockedBio = jest.mocked(biometrics);

type Listener = (state: AppStateStatus) => void;
let appStateListener: Listener | null;
const removeListener = jest.fn();
const backListeners: (() => boolean)[] = [];
const mount = jest.fn();

/** A stand-in for the navigator: counts mounts and keeps local state. */
function Navigator() {
  const [count, setCount] = useState(0);
  mount();
  return (
    <Text testID="navigator" onPress={() => setCount(count + 1)}>
      {`navigator ${count}`}
    </Text>
  );
}

const renderGate = () =>
  render(
    <ThemeProvider>
      <AppLockGate>
        <Navigator />
      </AppLockGate>
    </ThemeProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  appStateListener = null;
  backListeners.length = 0;
  mockedBio.getLockAvailability.mockResolvedValue('available');
  mockedBio.authenticate.mockResolvedValue('cancelled');
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateListener = handler as Listener;
    return { remove: removeListener } as never;
  });
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_type, handler) => {
    backListeners.push(handler as () => boolean);
    return { remove: jest.fn() } as never;
  });
  jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => undefined);
  useAppLockStore.setState({
    phase: 'locked',
    everUnlocked: false,
    covered: false,
    prompting: false,
    error: null,
    backgroundAt: null,
  });
});

afterEach(() => jest.restoreAllMocks());

describe('AppLockGate at a cold start with the lock on', () => {
  it('shows the lock screen and does not mount the app', async () => {
    await renderGate();
    expect(screen.getByTestId('screen-app-lock')).toBeOnTheScreen();
    expect(screen.queryByTestId('navigator')).toBeNull();
    expect(mount).not.toHaveBeenCalled();
  });

  it('asks for the fingerprint once, on its own', async () => {
    await renderGate();
    await act(async () => undefined);
    expect(mockedBio.authenticate).toHaveBeenCalledTimes(1);
    expect(mockedBio.authenticate).toHaveBeenCalledWith('unlock');
  });

  it('mounts the app after a successful unlock', async () => {
    mockedBio.authenticate.mockResolvedValue('success');
    await renderGate();
    expect(await screen.findByTestId('navigator')).toBeOnTheScreen();
    expect(screen.queryByTestId('screen-app-lock')).toBeNull();
  });

  it('stays locked after a cancel, and the Unlock button asks again', async () => {
    await renderGate();
    await act(async () => undefined);
    expect(screen.getByTestId('screen-app-lock')).toBeOnTheScreen();
    mockedBio.authenticate.mockResolvedValue('success');
    await fireEvent.press(screen.getByTestId('button-unlock'));
    expect(await screen.findByTestId('navigator')).toBeOnTheScreen();
    expect(mockedBio.authenticate).toHaveBeenCalledTimes(2);
  });

  it('Back exits the app and is handled', async () => {
    await renderGate();
    expect(backListeners).toHaveLength(1);
    expect(backListeners[0]()).toBe(true);
    expect(BackHandler.exitApp).toHaveBeenCalled();
  });

  it('does not prompt when the app is not in the foreground', async () => {
    const original = AppState.currentState;
    Object.defineProperty(AppState, 'currentState', { value: 'background', configurable: true });
    try {
      await renderGate();
      await act(async () => undefined);
      expect(mockedBio.authenticate).not.toHaveBeenCalled();
      await act(async () => appStateListener?.('active')); // not recorded as away: nothing yet
    } finally {
      Object.defineProperty(AppState, 'currentState', { value: original, configurable: true });
    }
  });
});

describe('AppLockGate after the first unlock', () => {
  beforeEach(() => useAppLockStore.setState({ phase: 'unlocked', everUnlocked: true }));

  it('shows the app and no lock', async () => {
    await renderGate();
    expect(screen.getByTestId('navigator')).toBeOnTheScreen();
    expect(screen.queryByTestId('screen-app-lock')).toBeNull();
    expect(screen.queryByTestId('app-lock-cover')).toBeNull();
    expect(mockedBio.authenticate).not.toHaveBeenCalled();
  });

  it('draws an opaque cover over the still-mounted app on background', async () => {
    await renderGate();
    await act(async () => appStateListener?.('background'));
    expect(screen.getByTestId('app-lock-cover')).toBeOnTheScreen();
    expect(screen.getByTestId('navigator')).toBeOnTheScreen();
  });

  it('a quick return removes the cover without a prompt', async () => {
    await renderGate();
    await act(async () => appStateListener?.('background'));
    await act(async () => appStateListener?.('active'));
    expect(screen.queryByTestId('app-lock-cover')).toBeNull();
    expect(mockedBio.authenticate).not.toHaveBeenCalled();
  });

  it('a long absence locks over the mounted app, which keeps its state', async () => {
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    await renderGate();
    await fireEvent.press(screen.getByTestId('navigator'));
    expect(screen.getByText('navigator 1')).toBeOnTheScreen();
    await act(async () => appStateListener?.('background'));
    now.mockReturnValue(1_000_000 + 61_000);
    await act(async () => appStateListener?.('active'));
    expect(screen.getByTestId('screen-app-lock')).toBeOnTheScreen();
    expect(screen.getByText('navigator 1')).toBeOnTheScreen(); // mounted, not remounted
    expect(mount).toHaveBeenCalledTimes(2); // the press and the first render
    expect(mockedBio.authenticate).toHaveBeenCalledTimes(1);

    mockedBio.authenticate.mockResolvedValue('success');
    await fireEvent.press(screen.getByTestId('button-unlock'));
    await act(async () => undefined);
    expect(screen.queryByTestId('screen-app-lock')).toBeNull();
    expect(screen.getByText('navigator 1')).toBeOnTheScreen();
  });

  it('Back on the lock Modal exits the app', async () => {
    useAppLockStore.setState({ phase: 'locked' });
    await renderGate();
    screen.getByTestId('app-lock-modal').props.onRequestClose();
    expect(BackHandler.exitApp).toHaveBeenCalled();
  });

  it('stops listening when it unmounts', async () => {
    const view = await renderGate();
    await view.unmount();
    expect(removeListener).toHaveBeenCalled();
  });
});
