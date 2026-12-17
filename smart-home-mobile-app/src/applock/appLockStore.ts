import { create } from 'zustand';

import { useAuthStore } from '../store/authStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { storesReady } from '../store/storesReady';
import { authenticate, getLockAvailability, type LockAvailability } from './biometrics';
import { LOCK_FAILED, LOCK_REMOVED_NOTICE, LOCK_TOO_MANY_ATTEMPTS } from './messages';
import { setScreenPrivacy } from './screenPrivacy';

/** The app asks again when it comes back after more than this long in the background. */
export const LOCK_AFTER_MS = 60_000;

/** `starting` is only the time before bootstrap has read the setting; the app shows its splash. */
export type LockPhase = 'starting' | 'off' | 'locked' | 'unlocked';
export type EnableResult = 'enabled' | 'cancelled' | 'unavailable' | 'failed';

export interface AppLockState {
  phase: LockPhase;
  /** The navigator has been mounted in this process. */
  everUnlocked: boolean;
  /** An opaque cover is up while the app is in the background (unlocked phase only). */
  covered: boolean;
  /** A system prompt is open. */
  prompting: boolean;
  /** Shown on the lock screen. */
  error: string | null;
  backgroundAt: number | null;
  /** Login or Register just succeeded; MainTabs offers the fingerprint once. */
  pendingOffer: boolean;

  /** Called once by bootstrap after the preferences are read. */
  start: (enabled: boolean) => void;
  /** Ask for the fingerprint (automatic on lock, and the Unlock button). */
  unlock: () => Promise<void>;
  /** From the gate's AppState listener. `now` is Date.now(). */
  onAppState: (next: string, now: number) => void;
  /** Settings switch and the offer's "Yes": confirm once, then turn the lock on. */
  enable: () => Promise<EnableResult>;
  /** Settings switch off. No prompt: the app is already unlocked. */
  disable: () => Promise<void>;
  requestOffer: () => void;
  clearOffer: () => void;
}

/** What "the phone's fingerprints or screen lock were removed" looks like. */
export function isRemoved(availability: LockAvailability): boolean {
  return (
    availability === 'noHardware' ||
    availability === 'noScreenLock' ||
    availability === 'noFingerprint'
  );
}

// Guards against two overlapping unlock checks and two overlapping "removed" runs.
let unlockRunning = false;
let enrolmentLostRunning = false;
let enableRunning = false;

export const useAppLockStore = create<AppLockState>()((set, get) => {
  /**
   * The phone's fingerprints or screen lock are gone: sign out of every saved server, turn the
   * lock off and let the user see Login with a notice (ADR 0015).
   */
  const enrolmentLost = async (): Promise<void> => {
    if (enrolmentLostRunning) return;
    enrolmentLostRunning = true;
    try {
      await storesReady();
      await useAuthStore
        .getState()
        .signOutEverywhere({ message: LOCK_REMOVED_NOTICE, tone: 'info' });
      await usePreferencesStore.getState().setAppLockEnabled(false);
      await setScreenPrivacy(false);
      set({ phase: 'off', everUnlocked: true, covered: false, error: null, backgroundAt: null });
    } finally {
      enrolmentLostRunning = false;
    }
  };

  const unlock = async (): Promise<void> => {
    if (unlockRunning || get().prompting || get().phase !== 'locked') return;
    unlockRunning = true;
    try {
      const availability = await getLockAvailability();
      if (isRemoved(availability)) {
        await enrolmentLost();
        return;
      }
      set({ prompting: true, error: null });
      const outcome = await authenticate('unlock');
      set({ prompting: false, backgroundAt: null });
      if (get().phase !== 'locked') return;
      switch (outcome) {
        case 'success':
          set({ phase: 'unlocked', everUnlocked: true, covered: false });
          break;
        case 'cancelled':
          break;
        case 'lockout':
          set({ error: LOCK_TOO_MANY_ATTEMPTS });
          break;
        case 'unavailable':
          if (isRemoved(await getLockAvailability())) await enrolmentLost();
          else set({ error: LOCK_FAILED });
          break;
        case 'failed':
          set({ error: LOCK_FAILED });
          break;
      }
    } finally {
      unlockRunning = false;
    }
  };

  return {
    phase: 'starting',
    everUnlocked: false,
    covered: false,
    prompting: false,
    error: null,
    backgroundAt: null,
    pendingOffer: false,

    start: (enabled) => {
      if (enabled) {
        set({ phase: 'locked', everUnlocked: false, covered: false });
        void setScreenPrivacy(true);
      } else {
        set({ phase: 'off', everUnlocked: true });
      }
    },

    unlock,

    onAppState: (next, now) => {
      const state = get();
      // The system prompt (and, on Android 9 and older, its credential screen) moves the app
      // through background and active; those events are not the user leaving.
      if (state.prompting || state.phase === 'off' || state.phase === 'starting') return;
      if (next === 'background') {
        set({ backgroundAt: now, covered: state.phase === 'unlocked' ? true : state.covered });
        return;
      }
      if (next !== 'active' || state.backgroundAt === null) return;
      const elapsed = now - state.backgroundAt;
      set({ backgroundAt: null });
      if (state.phase === 'locked') {
        void unlock();
        return;
      }
      if (elapsed > LOCK_AFTER_MS || elapsed < 0) {
        set({ phase: 'locked' }); // the cover stays until the lock screen is up
        void unlock();
        return;
      }
      set({ covered: false });
      void (async () => {
        const availability = await getLockAvailability();
        if (isRemoved(availability) && get().phase === 'unlocked') await enrolmentLost();
      })();
    },

    enable: async () => {
      if (enableRunning || get().prompting) return 'cancelled';
      enableRunning = true;
      try {
        if ((await getLockAvailability()) !== 'available') return 'unavailable';
        set({ prompting: true });
        const outcome = await authenticate('confirm');
        set({ prompting: false, backgroundAt: null });
        if (outcome === 'cancelled') return 'cancelled';
        if (outcome === 'unavailable') return 'unavailable';
        if (outcome !== 'success') return 'failed';
        const saved = await usePreferencesStore.getState().setAppLockEnabled(true);
        if (!saved) {
          // The choice could not be written: never claim a lock that would be gone after a restart.
          await usePreferencesStore.getState().setAppLockEnabled(false);
          await setScreenPrivacy(false);
          return 'failed';
        }
        await setScreenPrivacy(true);
        set({ phase: 'unlocked', everUnlocked: true });
        return 'enabled';
      } finally {
        enableRunning = false;
      }
    },

    disable: async () => {
      set({ phase: 'off', covered: false, backgroundAt: null });
      await usePreferencesStore.getState().setAppLockEnabled(false);
      await setScreenPrivacy(false);
    },

    requestOffer: () => set({ pendingOffer: true }),
    clearOffer: () => set({ pendingOffer: false }),
  };
});
