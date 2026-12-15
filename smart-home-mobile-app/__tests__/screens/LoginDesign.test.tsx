import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { screen } from '@testing-library/react-native';

import { queryClient } from '../../src/api/queryClient';
import LoginScreen from '../../src/screens/LoginScreen';
import { useAuthStore } from '../../src/store/authStore';
import { DARK_THEME } from '../../src/theme/theme';
import { renderWithProviders, seedActiveServer } from '../testUtils';

const Stack = createNativeStackNavigator();

beforeEach(() => {
  queryClient.clear();
  useAuthStore.setState({ status: 'signedOut', token: null, tokenServerId: null, notice: null });
  seedActiveServer('http://192.168.1.20:8000');
});

describe('LoginScreen design (design 003, 7.6)', () => {
  it('has one filled primary button (Sign in) and an outlined Create an account', async () => {
    await renderWithProviders(
      <Stack.Navigator>
        <Stack.Screen name="Login" component={LoginScreen as never} />
      </Stack.Navigator>,
    );
    expect(screen.getByRole('button', { name: 'Sign in' })).toHaveStyle({
      backgroundColor: DARK_THEME.colors.primaryFill,
    });
    const create = screen.getByRole('button', { name: 'Create an account' });
    expect(create.props.testID).toBe('button-create-an-account');
    expect(create).toHaveStyle({
      backgroundColor: 'transparent',
      borderColor: DARK_THEME.colors.outlineStrong,
    });
    expect(screen.getByText('Server: http://192.168.1.20:8000')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Welcome back' })).toBeOnTheScreen();
  });
});
