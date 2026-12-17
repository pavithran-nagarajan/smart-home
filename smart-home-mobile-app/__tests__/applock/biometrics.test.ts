import * as LocalAuthentication from 'expo-local-authentication';

import { authenticate, getLockAvailability } from '../../src/applock/biometrics';

const mock = LocalAuthentication as unknown as {
  __setHasHardware: (value: boolean | Error) => void;
  __setLevel: (value: number | Error) => void;
  __setResult: (value: unknown) => void;
  __reset: () => void;
};
const { SecurityLevel } = LocalAuthentication;

beforeEach(() => mock.__reset());

describe('getLockAvailability', () => {
  it('is noHardware without a sensor, and does not look at the level', async () => {
    mock.__setHasHardware(false);
    expect(await getLockAvailability()).toBe('noHardware');
    expect(LocalAuthentication.getEnrolledLevelAsync).not.toHaveBeenCalled();
  });

  it.each([
    [SecurityLevel.NONE, 'noScreenLock'],
    [SecurityLevel.SECRET, 'noFingerprint'],
    [SecurityLevel.BIOMETRIC_WEAK, 'available'],
    [SecurityLevel.BIOMETRIC_STRONG, 'available'],
  ])('maps level %s to %s', async (level, expected) => {
    mock.__setLevel(level);
    expect(await getLockAvailability()).toBe(expected);
  });

  it('is unknown for a level it does not know', async () => {
    mock.__setLevel(99);
    expect(await getLockAvailability()).toBe('unknown');
  });

  it('is unknown, never "removed", when either native call throws', async () => {
    mock.__setHasHardware(new Error('native'));
    expect(await getLockAvailability()).toBe('unknown');
    mock.__setHasHardware(true);
    mock.__setLevel(new Error('native'));
    expect(await getLockAvailability()).toBe('unknown');
  });
});

describe('authenticate', () => {
  it('passes the options exactly: weak biometrics, fallback on, no cancel label', async () => {
    await authenticate('unlock');
    await authenticate('confirm');
    expect(LocalAuthentication.authenticateAsync).toHaveBeenNthCalledWith(1, {
      promptMessage: 'Unlock Smart Home',
      biometricsSecurityLevel: 'weak',
      disableDeviceFallback: false,
      requireConfirmation: false,
    });
    expect(LocalAuthentication.authenticateAsync).toHaveBeenNthCalledWith(2, {
      promptMessage: 'Turn on fingerprint unlock',
      biometricsSecurityLevel: 'weak',
      disableDeviceFallback: false,
      requireConfirmation: false,
    });
    const options = (LocalAuthentication.authenticateAsync as jest.Mock).mock.calls[0][0] as object;
    expect(options).not.toHaveProperty('cancelLabel');
  });

  it('maps success', async () => {
    expect(await authenticate('unlock')).toBe('success');
  });

  it.each([
    ['user_cancel', 'cancelled'],
    ['system_cancel', 'cancelled'],
    ['app_cancel', 'cancelled'],
    ['lockout', 'lockout'],
    ['not_enrolled', 'unavailable'],
    ['not_available', 'unavailable'],
    ['passcode_not_set', 'unavailable'],
    ['authentication_failed', 'failed'],
    ['timeout', 'failed'],
    ['unknown', 'failed'],
  ])('maps the error %s to %s', async (error, expected) => {
    mock.__setResult({ success: false, error });
    expect(await authenticate('unlock')).toBe(expected);
  });

  it('maps a rejected promise to failed', async () => {
    mock.__setResult(new Error('native'));
    expect(await authenticate('unlock')).toBe('failed');
  });
});
