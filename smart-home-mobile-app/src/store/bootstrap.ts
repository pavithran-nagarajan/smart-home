import { useAuthStore } from './authStore';
import { useServerStore } from './serverStore';

/**
 * Start-up order (design 8.4): the saved servers first, then the token for the active server.
 * No network call is made, so a signed-in user lands on the Dashboard even when offline.
 */
export async function bootstrapApp(): Promise<void> {
  await useServerStore.getState().bootstrap();
  await useAuthStore.getState().bootstrap(useServerStore.getState().activeServerId);
}
