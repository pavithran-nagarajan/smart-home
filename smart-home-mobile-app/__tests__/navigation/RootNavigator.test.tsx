import { act, screen } from '@testing-library/react-native';

import RootNavigator from '../../src/navigation/RootNavigator';
import { useAuthStore } from '../../src/store/authStore';
import { renderWithProviders } from '../testUtils';

async function renderNavigator() {
  return await renderWithProviders(<RootNavigator />);
}

beforeEach(() => {
  // The Dashboard fetches /me when shown; keep that request pending.
  globalThis.fetch = jest.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;
  useAuthStore.setState({ status: 'booting', token: null });
});

describe('RootNavigator', () => {
  it('shows the splash while booting, never Login', async () => {
    await renderNavigator();
    expect(screen.getByLabelText('Loading Smart Home')).toBeOnTheScreen();
    expect(screen.queryByText('Welcome back')).toBeNull();
  });

  it('shows Login when signed out', async () => {
    useAuthStore.setState({ status: 'signedOut' });
    await renderNavigator();
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Loading Smart Home')).toBeNull();
  });

  it('shows the Dashboard when signed in, never Login', async () => {
    useAuthStore.setState({ status: 'signedIn', token: 't' });
    await renderNavigator();
    expect(screen.getByText('Cameras')).toBeOnTheScreen();
    expect(screen.queryByText('Welcome back')).toBeNull();
  });

  it('switches stacks when the status changes, with no navigate call', async () => {
    useAuthStore.setState({ status: 'signedOut' });
    await renderNavigator();
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();

    await act(async () => useAuthStore.setState({ status: 'signedIn', token: 't' }));
    expect(screen.getByText('Cameras')).toBeOnTheScreen();

    await act(async () => useAuthStore.setState({ status: 'signedOut', token: null }));
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();
  });
});
