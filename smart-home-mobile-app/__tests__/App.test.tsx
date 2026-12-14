import { act, render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import App from '../src/App';
import { ME_QUERY_KEY } from '../src/api/me';
import { queryClient } from '../src/api/queryClient';
import { useAuthStore } from '../src/store/authStore';
import { useServerStore } from '../src/store/serverStore';

jest.mock('../src/store/bootstrap', () => ({ bootstrapApp: jest.fn(async () => undefined) }));

type Listener = (state: AppStateStatus) => void;
let listener: Listener | null;
const remove = jest.fn();

beforeEach(() => {
  listener = null;
  remove.mockReset();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    listener = handler as Listener;
    return { remove } as never;
  });
  useServerStore.setState({ status: 'booting' });
  useAuthStore.setState({ status: 'booting', token: null, tokenServerId: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('App foreground refresh', () => {
  it('invalidates the me query when the app becomes active while signed in', async () => {
    const spy = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    useAuthStore.setState({ status: 'signedIn' });
    await render(<App />);
    await act(async () => listener?.('active'));
    expect(spy).toHaveBeenCalledWith({ queryKey: ME_QUERY_KEY });
  });

  it('does nothing when signed out', async () => {
    const spy = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    useAuthStore.setState({ status: 'signedOut' });
    await render(<App />);
    await act(async () => listener?.('active'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('does nothing when the app goes to the background', async () => {
    const spy = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    useAuthStore.setState({ status: 'signedIn' });
    await render(<App />);
    await act(async () => listener?.('background'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('removes the listener on unmount', async () => {
    const { unmount } = await render(<App />);
    await unmount();
    expect(remove).toHaveBeenCalled();
  });
});
