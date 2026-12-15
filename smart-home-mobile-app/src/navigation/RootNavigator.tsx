import type { ComponentType } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import AccountScreen from '../screens/AccountScreen';
import LoginScreen from '../screens/LoginScreen';
import MembersScreen from '../screens/MembersScreen';
import RegisterScreen from '../screens/RegisterScreen';
import { ChangeServerScreen, ServerSetupScreen, SwitchServerScreen } from '../screens/ServerScreen';
import SplashScreen from '../screens/SplashScreen';
import { useAuthStore } from '../store/authStore';
import { useServerStore } from '../store/serverStore';
import { useTheme } from '../theme/ThemeProvider';
import { stackScreenOptions } from '../theme/navigationTheme';
import MainTabs from './MainTabs';
import type { AppStackParamList, AuthStackParamList, ServerSetupStackParamList } from './types';

// Development only. Production Metro folds `__DEV__` to false, so the screen is not bundled.
const DesignPreviewScreen: ComponentType | null = __DEV__
  ? // The design requires a conditional require so release bundles do not contain the screen.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../screens/DesignPreviewScreen').default
  : null;

const ServerSetupStack = createNativeStackNavigator<ServerSetupStackParamList>();
const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();

/**
 * Picks the phase from both stores (design 8.4): booting, noServer, signedOut or signedIn.
 * Screens never navigate between these stacks by hand.
 */
export default function RootNavigator() {
  const serverStatus = useServerStore((state) => state.status);
  const activeServerId = useServerStore((state) => state.activeServerId);
  const authStatus = useAuthStore((state) => state.status);
  const theme = useTheme();
  const screenOptions = stackScreenOptions(theme);

  if (serverStatus === 'booting' || authStatus === 'booting') return <SplashScreen />;

  if (activeServerId === null) {
    return (
      <ServerSetupStack.Navigator screenOptions={screenOptions}>
        <ServerSetupStack.Screen
          name="ServerSetup"
          component={ServerSetupScreen}
          options={{ headerShown: false }}
        />
      </ServerSetupStack.Navigator>
    );
  }

  if (authStatus === 'signedOut') {
    return (
      <AuthStack.Navigator initialRouteName="Login" screenOptions={screenOptions}>
        <AuthStack.Screen name="Login" component={LoginScreen} options={{ title: 'Sign in' }} />
        <AuthStack.Screen
          name="Register"
          component={RegisterScreen}
          options={{ title: 'Create account' }}
        />
        <AuthStack.Screen
          name="ChangeServer"
          component={ChangeServerScreen}
          options={{ title: 'Change server' }}
        />
      </AuthStack.Navigator>
    );
  }

  return (
    <AppStack.Navigator screenOptions={screenOptions}>
      <AppStack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
      <AppStack.Screen
        name="SwitchServer"
        component={SwitchServerScreen}
        options={{ title: 'Switch server' }}
      />
      <AppStack.Screen name="Members" component={MembersScreen} options={{ title: 'Members' }} />
      <AppStack.Screen name="Account" component={AccountScreen} options={{ title: 'Account' }} />
      {DesignPreviewScreen ? (
        <AppStack.Screen
          name="DesignPreview"
          component={DesignPreviewScreen}
          options={{ title: 'Design preview' }}
        />
      ) : null}
    </AppStack.Navigator>
  );
}
