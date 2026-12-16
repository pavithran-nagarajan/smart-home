import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';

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
import EditDetailsScreen from '../screens/EditDetailsScreen';
import MainTabs from './MainTabs';
import type { AppStackParamList, AuthStackParamList, ServerSetupStackParamList } from './types';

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
  const tokenServerId = useAuthStore((state) => state.tokenServerId);
  const theme = useTheme();
  // The navigator state lives in the container and survives a remount with the same screens, so
  // after a server change one render shows the splash: the old stack unmounts (dropping its
  // state, for example a Switch server page left open) before the new server's stack mounts.
  const [shownServerId, setShownServerId] = useState(activeServerId);
  useEffect(() => {
    if (shownServerId === activeServerId) return;
    const timer = setTimeout(() => setShownServerId(activeServerId), 0);
    return () => clearTimeout(timer);
  }, [activeServerId, shownServerId]);
  const screenOptions = stackScreenOptions(theme);

  if (serverStatus === 'booting' || authStatus === 'booting') return <SplashScreen />;

  if (activeServerId !== null && shownServerId !== null && shownServerId !== activeServerId) {
    return <SplashScreen />;
  }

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
      <AuthStack.Navigator
        key={activeServerId}
        initialRouteName="Login"
        screenOptions={screenOptions}
      >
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

  // Signed in, but the token belongs to another server: only for the render between two store
  // updates (openServer sets both together), never show one server's Home for another.
  if (tokenServerId !== activeServerId) return <SplashScreen />;

  return (
    <AppStack.Navigator key={activeServerId} screenOptions={screenOptions}>
      <AppStack.Screen name="Main" component={MainTabs} options={{ headerShown: false }} />
      <AppStack.Screen
        name="SwitchServer"
        component={SwitchServerScreen}
        options={{ title: 'Switch server' }}
      />
      <AppStack.Screen name="Members" component={MembersScreen} options={{ title: 'Members' }} />
      <AppStack.Screen name="Account" component={AccountScreen} options={{ title: 'Account' }} />
      <AppStack.Screen
        name="EditDetails"
        component={EditDetailsScreen}
        options={{ title: 'Edit details' }}
      />
    </AppStack.Navigator>
  );
}
