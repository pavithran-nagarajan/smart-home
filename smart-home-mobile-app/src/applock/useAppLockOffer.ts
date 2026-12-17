import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Alert } from 'react-native';

import { useAuthStore } from '../store/authStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { useAppLockStore } from './appLockStore';
import { getLockAvailability } from './biometrics';
import { LOCK_TURNED_ON, OFFER_MESSAGE, OFFER_NOT_NOW, OFFER_TITLE, OFFER_YES } from './messages';

/**
 * Called by Login and Register after a successful password sign-in: ask MainTabs to offer the
 * fingerprint once. Opening a saved server with a stored sign-in is not a login and never calls
 * this (design 004, 4.8).
 */
export function requestOfferAfterSignIn(): void {
  if (useAuthStore.getState().status === 'signedIn') useAppLockStore.getState().requestOffer();
}

/**
 * Shows the one-time "Unlock Smart Home with your fingerprint?" alert after a login. Runs in
 * MainTabs, which exists only while signed in. Never shown when the phone has no fingerprint (a
 * later login offers it once the user has set one up), when the lock is already on, or when it
 * has been offered before.
 */
export function useAppLockOffer(): void {
  const pendingOffer = useAppLockStore((state) => state.pendingOffer);
  const phase = useAppLockStore((state) => state.phase);
  const offered = usePreferencesStore((state) => state.appLockOffered);

  // Not tied to the effect below: clearing the request re-runs that effect, which must not cancel
  // the offer that is on its way.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    // The live store value, so a repeated effect run (development double-invoke) is a no-op.
    if (!pendingOffer || !useAppLockStore.getState().pendingOffer) return;
    // Clear first, so a re-render cannot show a second alert.
    useAppLockStore.getState().clearOffer();
    if (phase !== 'off' || offered) return;

    void (async () => {
      if ((await getLockAvailability()) !== 'available' || !mounted.current) return;
      Alert.alert(
        OFFER_TITLE,
        OFFER_MESSAGE,
        [
          {
            text: OFFER_NOT_NOW,
            style: 'cancel',
            onPress: () => void usePreferencesStore.getState().markAppLockOffered(),
          },
          {
            text: OFFER_YES,
            onPress: () => {
              void usePreferencesStore.getState().markAppLockOffered();
              void useAppLockStore
                .getState()
                .enable()
                .then((result) => {
                  if (result === 'enabled')
                    AccessibilityInfo.announceForAccessibility(LOCK_TURNED_ON);
                });
            },
          },
        ],
        { cancelable: false },
      );
    })();
  }, [pendingOffer, phase, offered]);
}
