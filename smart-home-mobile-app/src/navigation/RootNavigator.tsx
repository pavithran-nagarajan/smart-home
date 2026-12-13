import { createNativeStackNavigator } from '@react-navigation/native-stack';

import DashboardScreen from '../screens/DashboardScreen';
import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import SplashScreen from '../screens/SplashScreen';
import { useAuthStore } from '../store/authStore';
import type { AppStackParamList, AuthStackParamList } from './types';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();

/**
 * Switches stacks purely from the auth status (React Navigation auth-flow pattern).
 * Screens never navigate between the auth and app stacks by hand.
 */
export default function RootNavigator() {
  const status = useAuthStore((state) => state.status);

  if (status === 'booting') return <SplashScreen />;

  if (status === 'signedOut') {
    return (
      <AuthStack.Navigator initialRouteName="Login">
        <AuthStack.Screen name="Login" component={LoginScreen} options={{ title: 'Sign in' }} />
        <AuthStack.Screen
          name="Register"
          component={RegisterScreen}
          options={{ title: 'Create account' }}
        />
      </AuthStack.Navigator>
    );
  }

  return (
    <AppStack.Navigator>
      <AppStack.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{ headerShown: false }}
      />
    </AppStack.Navigator>
  );
}
