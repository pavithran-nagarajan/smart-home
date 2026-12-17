import { useEffect, type ReactNode } from 'react';
import { AppState, BackHandler, Modal } from 'react-native';

import LockScreen from '../screens/LockScreen';
import { useAppLockStore } from './appLockStore';

/** Back never reaches the app behind the lock: it sends the app to the background instead. */
function exitApp(): void {
  BackHandler.exitApp();
}

function onHardwareBack(): boolean {
  exitApp();
  return true; // handled: nothing behind the lock sees the press
}

/**
 * Wraps the NavigationContainer (design 004, 4.6). Cold start: the app behind is not mounted until
 * the first unlock. Resume: the app stays mounted and a full-screen Modal covers every window of
 * it, so the user comes back to the screen they left.
 */
export default function AppLockGate({ children }: { children: ReactNode }) {
  const phase = useAppLockStore((state) => state.phase);
  const everUnlocked = useAppLockStore((state) => state.everUnlocked);
  const covered = useAppLockStore((state) => state.covered);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      useAppLockStore.getState().onAppState(next, Date.now());
    });
    return () => subscription.remove();
  }, []);

  // The automatic prompt when the app starts. Only a start in the background (for example from a
  // service) waits: the prompt then comes with the first `active` event.
  useEffect(() => {
    if (useAppLockStore.getState().phase === 'locked' && AppState.currentState !== 'background') {
      void useAppLockStore.getState().unlock();
    }
  }, []);

  useEffect(() => {
    if (everUnlocked) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
    return () => subscription.remove();
  }, [everUnlocked]);

  if (!everUnlocked) return <LockScreen mode="locked" />;

  return (
    <>
      {children}
      <Modal
        testID="app-lock-modal"
        visible={phase === 'locked' || covered}
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={exitApp}
      >
        <LockScreen mode={phase === 'locked' ? 'locked' : 'cover'} />
      </Modal>
    </>
  );
}
