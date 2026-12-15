import { useAuthStore } from './authStore';
import { usePreferencesStore } from './preferencesStore';
import { useServerStore } from './serverStore';

/** The saved servers first, then the token for the active server (design 001, 8.4). */
async function serversThenAuth(): Promise<void> {
  await useServerStore.getState().bootstrap();
  await useAuthStore.getState().bootstrap(useServerStore.getState().activeServerId);
}

/**
 * Start-up: the theme choice is read in parallel with the servers and the token. No network call
 * is made, so a signed-in user lands on Home even when offline.
 */
export async function bootstrapApp(): Promise<void> {
  await Promise.all([usePreferencesStore.getState().bootstrap(), serversThenAuth()]);
}
