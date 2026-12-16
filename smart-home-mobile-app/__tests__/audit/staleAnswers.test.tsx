// A late answer from the old server must not land in the new server's cache.
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { ComponentProps } from 'react';

import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut } from '../../src/api/types';
import EditDetailsScreen from '../../src/screens/EditDetailsScreen';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { apiResponse, renderWithProviders, seedSignedIn, TEST_SERVER_ID } from '../testUtils';

const OTHER = '7d1f2a3b-1111-4222-8333-444455556666';
const ME_A: MeOut = {
  user: {
    id: 'u-a',
    name: 'Priya Sharma',
    email: 'priya@example.com',
    phone: null,
    created_at: 'x',
  },
  home: { server_id: TEST_SERVER_ID, name: 'Home A', role: 'owner' },
};
const ME_B: MeOut = {
  user: { id: 'u-b', name: 'Ravi Kumar', email: 'ravi@example.com', phone: null, created_at: 'x' },
  home: { server_id: OTHER, name: 'Home B', role: 'owner' },
};
const Stack = createNativeStackNavigator();
const Screen = () => (
  <EditDetailsScreen
    {...({ navigation: { goBack: jest.fn() } } as unknown as ComponentProps<
      typeof EditDetailsScreen
    >)}
  />
);

afterEach(() => queryClient.clear());

describe('PATCH /me answered after the user moved to another server', () => {
  it("A's answer is not written into B's me cache", async () => {
    let answer: (r: unknown) => void = () => undefined;
    globalThis.fetch = jest.fn(
      () => new Promise((resolve) => (answer = resolve)),
    ) as unknown as typeof fetch;
    queryClient.clear();
    seedSignedIn('tok-A');
    queryClient.setQueryData(ME_QUERY_KEY, ME_A);
    const view = await renderWithProviders(
      <Stack.Navigator>
        <Stack.Screen name="Edit" component={Screen} />
      </Stack.Navigator>,
    );
    await fireEvent.changeText(screen.getByTestId('input-name'), 'Priya Changed');
    await fireEvent.press(screen.getByTestId('button-save-changes'));
    // The user leaves the screen and opens server B before the answer arrives.
    await act(async () => view.unmount());
    await act(async () => {
      await queryClient.cancelQueries();
      useServerStore.setState({
        servers: [
          ...useServerStore.getState().servers,
          {
            id: OTHER,
            baseUrl: 'http://192.168.1.30:8000',
            homeName: null,
            addedAt: 'x',
            lastUsedAt: 'x',
          },
        ],
        activeServerId: OTHER,
      });
      queryClient.clear();
      useAuthStore.setState({ status: 'signedIn', token: 'tok-B', tokenServerId: OTHER });
      queryClient.setQueryData(ME_QUERY_KEY, ME_B);
    });
    await act(async () => {
      answer(apiResponse(200, { ...ME_A, user: { ...ME_A.user, name: 'Priya Changed' } }));
      await new Promise<void>((r) => setImmediate(() => r()));
    });
    expect(queryClient.getQueryData<MeOut>(ME_QUERY_KEY)?.home.server_id).toBe(OTHER);
  });
});
