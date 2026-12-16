import { migrateLegacySession, sweepOrphanTokens } from '../auth/tokenStorage';
import { useAuthStore } from './authStore';
import { usePreferencesStore } from './preferencesStore';
import { useServerStore } from './serverStore';

/** The saved servers first, then the legacy token migration, then the token for the active server (design 001, 8.4). */
async function serversThenAuth(): Promise<void> {
  await useServerStore.getState().bootstrap();
  const { servers, activeServerId } = useServerStore.getState();
  const savedIds = servers.map((s) => s.id);
  await migrateLegacySession(savedIds);
  await useAuthStore.getState().bootstrap(activeServerId);
  void sweepOrphanTokens(() => useServerStore.getState().servers.map((s) => s.id)); // never blocks the first screen
}

/**
 * Start-up: the theme choice is read in parallel with the servers and the token. No network call
 * is made, so a signed-in user lands on Home even when offline.
 */
export async function bootstrapApp(): Promise<void> {
  await Promise.all([usePreferencesStore.getState().bootstrap(), serversThenAuth()]);
}
