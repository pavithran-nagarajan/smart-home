// Lets code that runs while start-up is still going (the app lock) wait until the saved servers
// and the active server's sign-in have been read, without importing bootstrap.ts (which imports
// the lock store).
let release: () => void = () => undefined;
let ready: Promise<void> = new Promise<void>((resolve) => {
  release = resolve;
});

/** Called once by bootstrapApp with the promise of the servers-then-auth start-up. */
export function trackStoresReady(startup: Promise<void>): void {
  void startup.then(release, release);
}

/** Resolves when the servers and the active sign-in have been read. Never rejects. */
export function storesReady(): Promise<void> {
  return ready;
}

/** Test helper: forget a previous start-up. */
export function resetStoresReady(): void {
  ready = new Promise<void>((resolve) => {
    release = resolve;
  });
}
