import { NavigationContainer } from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ME_QUERY_KEY } from './api/me';
import AppLockGate from './applock/AppLockGate';
import { useAppLockStore } from './applock/appLockStore';
import { queryClient } from './api/queryClient';
import RootNavigator from './navigation/RootNavigator';
import SplashScreen from './screens/SplashScreen';
import { useAuthStore } from './store/authStore';
import { bootstrapApp } from './store/bootstrap';
import { usePreferencesStore } from './store/preferencesStore';
import { FONT_MAP } from './theme/fonts';
import { toNavigationTheme } from './theme/navigationTheme';
import { ThemeProvider, useTheme } from './theme/ThemeProvider';

function ThemedStatusBar() {
  const theme = useTheme();
  return <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />;
}

function AppContent() {
  const theme = useTheme();
  const [fontsLoaded, fontError] = useFonts(FONT_MAP);
  const preferencesStatus = usePreferencesStore((state) => state.status);
  const lockPhase = useAppLockStore((state) => state.phase);

  useEffect(() => {
    // The app goes on with the system font rather than hanging on the splash.
    if (__DEV__ && fontError) console.warn('[theme] fonts failed to load', fontError);
  }, [fontError]);

  // The lock phase is set right after the preferences are read; wait for it so nothing shows early.
  const ready =
    (fontsLoaded || fontError != null) && preferencesStatus === 'ready' && lockPhase !== 'starting';

  return (
    <>
      {ready ? (
        <AppLockGate>
          <NavigationContainer theme={toNavigationTheme(theme)}>
            <RootNavigator />
          </NavigationContainer>
        </AppLockGate>
      ) : (
        <SplashScreen />
      )}
      <ThemedStatusBar />
    </>
  );
}

export default function App() {
  useEffect(() => {
    void bootstrapApp();
  }, []);

  // Catch up on role changes made on another phone: refetch /me when the app comes back.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && useAuthStore.getState().status === 'signedIn') {
        void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      }
    });
    return () => subscription.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AppContent />
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
