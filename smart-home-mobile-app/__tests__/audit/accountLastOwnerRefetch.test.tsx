import type { ComponentProps } from 'react';
import { screen, waitFor } from '@testing-library/react-native';

import { MEMBERS_QUERY_KEY } from '../../src/api/members';
import { ME_QUERY_KEY } from '../../src/api/me';
import { queryClient } from '../../src/api/queryClient';
import type { MeOut } from '../../src/api/types';
import AccountScreen from '../../src/screens/AccountScreen';
import { apiResponse, renderWithProviders, seedSignedIn, TEST_SERVER_ID } from '../testUtils';

// Explains the flaky "design rules (dark) > Account (last owner)" failure seen in full runs: the
// Account screen refetches /members on mount (staleTime 0, refetchOnMount 'always'), so the
// seeded "last owner" answer is replaced by whatever the fetch mock returns. A test that looks
// for the last-owner button passes only if it looks BEFORE that refetch lands.
const OWNER: MeOut = {
  user: { id: 'u1', name: 'Asha Rao', email: 'a@x.test', phone: null, created_at: 'x' },
  home: { server_id: TEST_SERVER_ID, name: "Asha's Home", role: 'owner' },
};
const asha = {
  user_id: 'u1',
  name: 'Asha Rao',
  email: 'a@x.test',
  role: 'owner',
  is_you: true,
  actions: [],
};

it('the last-owner button is replaced once the on-mount refetch answers with two owners', async () => {
  globalThis.fetch = jest.fn(async () =>
    apiResponse(200, { members: [asha], owner_count: 2 }),
  ) as unknown as typeof fetch;
  queryClient.clear();
  seedSignedIn();
  queryClient.setQueryData(ME_QUERY_KEY, OWNER);
  queryClient.setQueryData(MEMBERS_QUERY_KEY, { members: [asha], owner_count: 1 });
  const props = { navigation: { navigate: jest.fn() } } as unknown as ComponentProps<
    typeof AccountScreen
  >;
  await renderWithProviders(<AccountScreen {...props} />);
  await waitFor(() => expect(screen.queryByTestId('button-delete-my-account')).toBeOnTheScreen());
  expect(screen.queryByTestId('button-go-to-members')).toBeNull();
  expect(globalThis.fetch).toHaveBeenCalled();
  queryClient.clear();
});
