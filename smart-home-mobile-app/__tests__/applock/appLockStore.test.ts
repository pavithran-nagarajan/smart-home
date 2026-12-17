import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';

import { LOCK_AFTER_MS, useAppLockStore } from '../../src/applock/appLockStore';
import * as biometrics from '../../src/applock/biometrics';
import { useAuthStore } from '../../src/store/authStore';
import { usePreferencesStore } from '../../src/store/preferencesStore';
import { resetStoresReady, trackStoresReady } from '../../src/store/storesReady';

jest.mock('../../src/applock/biometrics');
const mockedBio = jest.mocked(biometrics);

const signOutEverywhere = jest.fn(async () => undefined);
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const get = () => useAppLockStore.getState();

beforeEach(() => {
  jest.clearAllMocks();
  mockedBio.getLockAvailability.mockResolvedValue('available');
  mockedBio.authenticate.mockResolvedValue('success');
  useAppLockStore.setState({
    phase: 'off',
    everUnlocked: false,
    covered: false,
    prompting: false,
    error: null,
    backgroundAt: null,
    pendingOffer: false,
  });
  usePreferencesStore.setState({
    status: 'ready',
    theme: 'dark',
    appLockEnabled: true,
    appLockOffered: true,
    saveFailed: false,
  });
  useAuthStore.setState({ signOutEverywhere });
  resetStoresReady();
  trackStoresReady(Promise.resolve());
});

describe('start', () => {
  it('locks and sets screen privacy when the lock is on', () => {
    get().start(true);
    expect(get()).toMatchObject({ phase: 'locked', everUnlocked: false, covered: false });
    expect(preventScreenCaptureAsync).toHaveBeenCalledWith('app-lock');
  });

  it('is off and already unlocked when the lock is off', () => {
    get().start(false);
    expect(get()).toMatchObject({ phase: 'off', everUnlocked: true });
    expect(preventScreenCaptureAsync).not.toHaveBeenCalled();
  });
});

describe('unlock', () => {
  beforeEach(() => get().start(true));

  it('opens the app on success and uses the unlock prompt', async () => {
    await get().unlock();
    expect(mockedBio.authenticate).toHaveBeenCalledWith('unlock');
    expect(get()).toMatchObject({ phase: 'unlocked', everUnlocked: true, prompting: false });
  });

  it('stays locked without an error when the prompt is cancelled', async () => {
    mockedBio.authenticate.mockResolvedValue('cancelled');
    await get().unlock();
    expect(get()).toMatchObject({ phase: 'locked', error: null, prompting: false });
  });

  it('shows the too-many-attempts text on lockout', async () => {
    mockedBio.authenticate.mockResolvedValue('lockout');
    await get().unlock();
    expect(get()).toMatchObject({
      phase: 'locked',
      error: 'Too many attempts. Wait a moment, then try again.',
    });
  });

  it('shows the generic text on a failure', async () => {
    mockedBio.authenticate.mockResolvedValue('failed');
    await get().unlock();
    expect(get().error).toBe("Couldn't unlock. Try again.");
  });

  it('unavailable but still enrolled is a generic error', async () => {
    mockedBio.authenticate.mockResolvedValue('unavailable');
    await get().unlock();
    expect(get()).toMatchObject({ phase: 'locked', error: "Couldn't unlock. Try again." });
    expect(signOutEverywhere).not.toHaveBeenCalled();
  });

  it('unavailable and now removed runs the removed path', async () => {
    mockedBio.getLockAvailability
      .mockResolvedValueOnce('available')
      .mockResolvedValueOnce('noFingerprint');
    mockedBio.authenticate.mockResolvedValue('unavailable');
    await get().unlock();
    expect(signOutEverywhere).toHaveBeenCalledTimes(1);
    expect(get().phase).toBe('off');
  });

  it.each(['noHardware', 'noScreenLock', 'noFingerprint'] as const)(
    'availability %s before the prompt runs the removed path without prompting',
    async (availability) => {
      mockedBio.getLockAvailability.mockResolvedValue(availability);
      await get().unlock();
      expect(mockedBio.authenticate).not.toHaveBeenCalled();
      expect(signOutEverywhere).toHaveBeenCalledTimes(1);
      expect(get()).toMatchObject({ phase: 'off', everUnlocked: true, error: null });
    },
  );

  it('availability unknown goes on to the prompt and never signs out', async () => {
    mockedBio.getLockAvailability.mockResolvedValue('unknown');
    await get().unlock();
    expect(mockedBio.authenticate).toHaveBeenCalled();
    expect(signOutEverywhere).not.toHaveBeenCalled();
    expect(get().phase).toBe('unlocked');
  });

  it('does nothing when not locked or when a prompt is already open', async () => {
    useAppLockStore.setState({ phase: 'unlocked' });
    await get().unlock();
    useAppLockStore.setState({ phase: 'locked', prompting: true });
    await get().unlock();
    expect(mockedBio.authenticate).not.toHaveBeenCalled();
  });

  it('two quick calls open one prompt', async () => {
    await Promise.all([get().unlock(), get().unlock()]);
    expect(mockedBio.authenticate).toHaveBeenCalledTimes(1);
  });
});

describe('onAppState', () => {
  const T0 = 1_000_000;

  beforeEach(() => useAppLockStore.setState({ phase: 'unlocked', everUnlocked: true }));

  it('covers the app and remembers the time on background', () => {
    get().onAppState('background', T0);
    expect(get()).toMatchObject({ backgroundAt: T0, covered: true });
  });

  it('does not lock after 59.999 s and uncovers', async () => {
    get().onAppState('background', T0);
    get().onAppState('active', T0 + LOCK_AFTER_MS - 1);
    await flush();
    expect(get()).toMatchObject({ phase: 'unlocked', covered: false, backgroundAt: null });
    expect(mockedBio.authenticate).not.toHaveBeenCalled();
  });

  it('does not lock at exactly 60 s', async () => {
    get().onAppState('background', T0);
    get().onAppState('active', T0 + LOCK_AFTER_MS);
    await flush();
    expect(get().phase).toBe('unlocked');
  });

  it('locks after 60.001 s and prompts at once', async () => {
    mockedBio.authenticate.mockResolvedValue('cancelled');
    get().onAppState('background', T0);
    get().onAppState('active', T0 + LOCK_AFTER_MS + 1);
    expect(get().phase).toBe('locked');
    expect(get().covered).toBe(true); // stays until the lock screen is up
    await flush();
    expect(mockedBio.authenticate).toHaveBeenCalledWith('unlock');
  });

  it('a successful unlock after the resume lock removes the cover', async () => {
    get().onAppState('background', T0);
    get().onAppState('active', T0 + 2 * LOCK_AFTER_MS);
    await flush();
    expect(get()).toMatchObject({ phase: 'unlocked', covered: false });
  });

  it('a clock moved back counts as away too long', async () => {
    mockedBio.authenticate.mockResolvedValue('cancelled');
    get().onAppState('background', T0);
    get().onAppState('active', T0 - 5_000);
    expect(get().phase).toBe('locked');
    await flush();
  });

  it('ignores every event while a prompt is open', () => {
    useAppLockStore.setState({ prompting: true });
    get().onAppState('background', T0);
    get().onAppState('active', T0 + 10 * LOCK_AFTER_MS);
    expect(get()).toMatchObject({ phase: 'unlocked', covered: false, backgroundAt: null });
  });

  it('ignores events when the lock is off', () => {
    useAppLockStore.setState({ phase: 'off' });
    get().onAppState('background', T0);
    expect(get()).toMatchObject({ covered: false, backgroundAt: null });
  });

  it('an active event without a recorded background does nothing', async () => {
    get().onAppState('active', T0);
    await flush();
    expect(get().phase).toBe('unlocked');
    expect(mockedBio.getLockAvailability).not.toHaveBeenCalled();
  });

  it('inactive is ignored', () => {
    get().onAppState('inactive', T0);
    expect(get().backgroundAt).toBeNull();
  });

  it('a quick return runs a quiet check that signs out when fingerprints are gone', async () => {
    mockedBio.getLockAvailability.mockResolvedValue('noFingerprint');
    get().onAppState('background', T0);
    get().onAppState('active', T0 + 1_000);
    await flush();
    expect(signOutEverywhere).toHaveBeenCalledTimes(1);
    expect(get().phase).toBe('off');
  });

  it('a quick return with an unknown check never signs out', async () => {
    mockedBio.getLockAvailability.mockResolvedValue('unknown');
    get().onAppState('background', T0);
    get().onAppState('active', T0 + 1_000);
    await flush();
    expect(signOutEverywhere).not.toHaveBeenCalled();
    expect(get().phase).toBe('unlocked');
  });

  it('while locked, coming back asks again', async () => {
    useAppLockStore.setState({ phase: 'locked' });
    mockedBio.authenticate.mockResolvedValue('cancelled');
    get().onAppState('background', T0);
    get().onAppState('active', T0 + 1_000);
    await flush();
    expect(mockedBio.authenticate).toHaveBeenCalledTimes(1);
  });
});

describe('enrolment removed', () => {
  beforeEach(() => get().start(true));

  it('waits for the stores, signs out everywhere, turns the lock off and clears privacy', async () => {
    let finish: () => void = () => undefined;
    resetStoresReady();
    trackStoresReady(new Promise<void>((resolve) => (finish = resolve)));
    mockedBio.getLockAvailability.mockResolvedValue('noScreenLock');

    const pending = get().unlock();
    await flush();
    expect(signOutEverywhere).not.toHaveBeenCalled();

    finish();
    await pending;
    expect(signOutEverywhere).toHaveBeenCalledWith({
      message:
        "Fingerprint unlock was turned off because this phone's fingerprints or screen lock were removed. Please sign in again.",
      tone: 'info',
    });
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
    expect(allowScreenCaptureAsync).toHaveBeenCalledWith('app-lock');
    expect(get()).toMatchObject({ phase: 'off', everUnlocked: true, covered: false, error: null });
  });
});

describe('enable', () => {
  it('confirms with the fingerprint, then turns the lock on', async () => {
    usePreferencesStore.setState({ appLockEnabled: false });
    expect(await get().enable()).toBe('enabled');
    expect(mockedBio.authenticate).toHaveBeenCalledWith('confirm');
    expect(usePreferencesStore.getState().appLockEnabled).toBe(true);
    expect(preventScreenCaptureAsync).toHaveBeenCalledWith('app-lock');
    expect(get()).toMatchObject({ phase: 'unlocked', everUnlocked: true, prompting: false });
  });

  it('leaves everything alone when the prompt is cancelled', async () => {
    usePreferencesStore.setState({ appLockEnabled: false });
    mockedBio.authenticate.mockResolvedValue('cancelled');
    expect(await get().enable()).toBe('cancelled');
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
    expect(get().phase).toBe('off');
    expect(preventScreenCaptureAsync).not.toHaveBeenCalled();
  });

  it('is unavailable without a prompt when the phone has no fingerprint', async () => {
    mockedBio.getLockAvailability.mockResolvedValue('noFingerprint');
    expect(await get().enable()).toBe('unavailable');
    expect(mockedBio.authenticate).not.toHaveBeenCalled();
  });

  it.each([
    ['lockout', 'failed'],
    ['failed', 'failed'],
    ['unavailable', 'unavailable'],
  ] as const)('maps the prompt outcome %s to %s', async (outcome, expected) => {
    usePreferencesStore.setState({ appLockEnabled: false });
    mockedBio.authenticate.mockResolvedValue(outcome);
    expect(await get().enable()).toBe(expected);
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
  });
});

describe('disable', () => {
  it('turns the lock off and allows screenshots again, without a prompt', async () => {
    useAppLockStore.setState({ phase: 'unlocked', everUnlocked: true, covered: true });
    await get().disable();
    expect(usePreferencesStore.getState().appLockEnabled).toBe(false);
    expect(allowScreenCaptureAsync).toHaveBeenCalledWith('app-lock');
    expect(get()).toMatchObject({ phase: 'off', covered: false });
    expect(mockedBio.authenticate).not.toHaveBeenCalled();
  });
});

describe('offer flag', () => {
  it('requestOffer and clearOffer set and clear pendingOffer', () => {
    get().requestOffer();
    expect(get().pendingOffer).toBe(true);
    get().clearOffer();
    expect(get().pendingOffer).toBe(false);
  });
});
