// The only file that imports expo-local-authentication (design 004, 4.4).
import * as LocalAuthentication from 'expo-local-authentication';

import { PROMPT_CONFIRM, PROMPT_UNLOCK } from './messages';

export type LockAvailability =
  'available' | 'noHardware' | 'noScreenLock' | 'noFingerprint' | 'unknown';

/**
 * What this phone can do right now. A native error gives 'unknown', which callers never treat as
 * "fingerprints removed".
 */
export async function getLockAvailability(): Promise<LockAvailability> {
  try {
    if (!(await LocalAuthentication.hasHardwareAsync())) return 'noHardware';
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level === LocalAuthentication.SecurityLevel.NONE) return 'noScreenLock';
    if (level === LocalAuthentication.SecurityLevel.SECRET) return 'noFingerprint';
    if (
      level === LocalAuthentication.SecurityLevel.BIOMETRIC_WEAK ||
      level === LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG
    ) {
      return 'available';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export type AuthOutcome = 'success' | 'cancelled' | 'lockout' | 'unavailable' | 'failed';

/** Opens Android's own prompt: fingerprint, with the phone's PIN, pattern or password as fallback. */
export async function authenticate(purpose: 'unlock' | 'confirm'): Promise<AuthOutcome> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: purpose === 'unlock' ? PROMPT_UNLOCK : PROMPT_CONFIRM,
      biometricsSecurityLevel: 'weak',
      disableDeviceFallback: false,
      requireConfirmation: false,
      // No cancelLabel: Android ignores the negative button when device credential is allowed.
    });
    if (result.success) return 'success';
    switch (result.error) {
      case 'user_cancel':
      case 'system_cancel':
      case 'app_cancel':
        return 'cancelled';
      case 'lockout':
        return 'lockout';
      case 'not_enrolled':
      case 'not_available':
      case 'passcode_not_set':
        return 'unavailable';
      default:
        return 'failed';
    }
  } catch {
    return 'failed';
  }
}
