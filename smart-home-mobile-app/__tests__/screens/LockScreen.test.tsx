import { fireEvent, render, screen } from '@testing-library/react-native';

import { useAppLockStore } from '../../src/applock/appLockStore';
import * as biometrics from '../../src/applock/biometrics';
import { queryClient } from '../../src/api/queryClient';
import { ME_QUERY_KEY } from '../../src/api/me';
import LockScreen from '../../src/screens/LockScreen';
import { useAuthStore } from '../../src/store/authStore';
import { useServerStore } from '../../src/store/serverStore';
import { ThemeProvider } from '../../src/theme/ThemeProvider';
import { DARK_THEME } from '../../src/theme/theme';
import { TEST_SERVER_ID } from '../testUtils';

jest.mock('../../src/applock/biometrics');
const mockedBio = jest.mocked(biometrics);

const renderLock = (mode: 'locked' | 'cover') =>
  render(
    <ThemeProvider>
      <LockScreen mode={mode} />
    </ThemeProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockedBio.getLockAvailability.mockResolvedValue('available');
  mockedBio.authenticate.mockResolvedValue('cancelled');
  useAppLockStore.setState({
    phase: 'locked',
    everUnlocked: false,
    prompting: false,
    error: null,
  });
});

describe('LockScreen locked mode', () => {
  it('shows the title, the text and one Unlock button', async () => {
    await renderLock('locked');
    expect(screen.getByTestId('screen-app-lock')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Smart Home is locked' })).toBeOnTheScreen();
    expect(
      screen.getByText("Unlock with your fingerprint or your phone's screen lock."),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('button-unlock')).toBeOnTheScreen();
    expect(screen.queryByTestId('app-lock-error')).toBeNull();
  });

  it('Unlock asks for the fingerprint', async () => {
    await renderLock('locked');
    await fireEvent.press(screen.getByTestId('button-unlock'));
    expect(mockedBio.authenticate).toHaveBeenCalledWith('unlock');
  });

  it('shows the error as a polite live region in the alert colour', async () => {
    useAppLockStore.setState({ error: "Couldn't unlock. Try again." });
    await renderLock('locked');
    const error = screen.getByTestId('app-lock-error');
    expect(error).toHaveTextContent("Couldn't unlock. Try again.");
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(error).toHaveStyle({ color: DARK_THEME.colors.alertText });
  });

  it('shows the button as busy while a prompt is open', async () => {
    useAppLockStore.setState({ prompting: true });
    await renderLock('locked');
    expect(screen.getByTestId('button-unlock').props.accessibilityState).toMatchObject({
      busy: true,
    });
  });
});

describe('LockScreen cover mode', () => {
  it('is the icon only, with a label and no button', async () => {
    await renderLock('cover');
    expect(screen.getByTestId('app-lock-cover')).toBeOnTheScreen();
    expect(screen.getByLabelText('Smart Home is locked')).toBeOnTheScreen();
    expect(screen.queryByTestId('button-unlock')).toBeNull();
    expect(screen.queryByTestId('screen-app-lock')).toBeNull();
  });
});

describe('LockScreen shows no household data', () => {
  it.each(['locked', 'cover'] as const)(
    'in %s mode, even when the stores hold data',
    async (mode) => {
      useServerStore.setState({
        status: 'ready',
        activeServerId: TEST_SERVER_ID,
        servers: [
          {
            id: TEST_SERVER_ID,
            baseUrl: 'http://192.168.77.5:8000',
            homeName: 'Marigold Cottage',
            addedAt: 'x',
            lastUsedAt: 'x',
          },
        ],
      });
      useAuthStore.setState({ status: 'signedIn', token: 'tok', tokenServerId: TEST_SERVER_ID });
      queryClient.setQueryData(ME_QUERY_KEY, {
        user: {
          id: 'u',
          name: 'Zoya Pemberton',
          email: 'zoya@example.com',
          phone: null,
          created_at: 'x',
        },
        home: { server_id: TEST_SERVER_ID, name: 'Marigold Cottage', role: 'owner' },
      });
      useAppLockStore.setState({ error: "Couldn't unlock. Try again." });
      await renderLock(mode);
      const everything = JSON.stringify(screen.toJSON());
      for (const secret of [
        'Marigold',
        '192.168.77.5',
        'Zoya',
        'Pemberton',
        'zoya@example.com',
        'tok',
      ]) {
        expect(everything).not.toContain(secret);
      }
      queryClient.clear();
    },
  );
});
