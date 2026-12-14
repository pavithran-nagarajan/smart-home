import { NavigationContainer } from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ME_QUERY_KEY } from './api/me';
import { queryClient } from './api/queryClient';
import RootNavigator from './navigation/RootNavigator';
import { useAuthStore } from './store/authStore';
import { bootstrapApp } from './store/bootstrap';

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
      <QueryClientProvider client={queryClient}>
        <NavigationContainer>
          <RootNavigator />
        </NavigationContainer>
        <StatusBar style="auto" />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
