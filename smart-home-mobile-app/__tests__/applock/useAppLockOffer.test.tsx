import { act, render, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { AccessibilityInfo, Alert, Text, type AlertButton } from 'react-native';

import { useAppLockStore } from '../../src/applock/appLockStore';
import { requestOfferAfterSignIn, useAppLockOffer } from '../../src/applock/useAppLockOffer';
import { useAuthStore } from '../../src/store/authStore';
import { usePreferencesStore } from '../../src/store/preferencesStore';

const authMock = LocalAuthentication as unknown as {
  __setLevel: (value: number | Error) => void;
  __setResult: (value: unknown) => void;
  __reset: () => void;
};

function Host() {
  useAppLockOffer();
  return <Text>tabs</Text>;
}

let alertSpy: jest.SpyInstance;
const buttons = () => alertSpy.mock.calls[0][2] as AlertButton[];
const press = (text: string) =>
  act(async () => {
    buttons()
      .find((b) => b.text === text)
      ?.onPress?.();
  });

beforeEach(() => {
  jest.clearAllMocks();
  authMock.__reset();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  useAppLockStore.setState({ phase: 'off', everUnlocked: true, pendingOffer: false });
  usePreferencesStore.setState({
    status: 'ready',
    appLockEnabled: false,
    appLockOffered: false,
    saveFailed: false,
  });
  useAuthStore.setState({ status: 'signedIn' });
});

afterEach(() => jest.restoreAllMocks());

describe('useAppLockOffer', () => {
  it('shows nothing until an offer is requested', async () => {
    await render(<Host />);
    await act(async () => undefined);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('shows the offer once with the exact texts, not cancelable', async () => {
    await render(<Host />);
    await act(async () => useAppLockStore.getState().requestOffer());
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
    const [title, message, , options] = alertSpy.mock.calls[0] as [string, string, unknown, object];
    expect(title).toBe('Unlock Smart Home with your fingerprint?');
    expect(message).toBe(
      "You'll open the app with your fingerprint, or your phone's PIN, pattern or password.",
    );
    expect(buttons().map((b) => b.text)).toEqual(['Not now', 'Yes']);
    expect(buttons()[0].style).toBe('cancel');
    expect(options).toEqual({ cancelable: false });
    expect(useAppLockStore.getState().pendingOffer).toBe(false);
  });

  it('a re-render does not show a second alert', async () => {
    const view = await render(<Host />);
    await act(async () => useAppLockStore.getState().requestOffer());
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
    await view.rerender(<Host />);
    await act(async () => undefined);
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('Not now remembers that it was offered and does not turn the lock on', async () => {
    await render(<Host />);
    await act(async () => useAppLockStore.getState().requestOffer());
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    await press('Not now');
    expect(usePreferencesStore.getState()).toMatchObject({
      appLockOffered: true,
      appLockEnabled: false,
    });
    expect(LocalAuthentication.authenticateAsync).not.toHaveBeenCalled();
  });

  it('Yes confirms with the fingerprint, turns the lock on and announces it', async () => {
    await render(<Host />);
    await act(async () => useAppLockStore.getState().requestOffer());
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    await press('Yes');
    await waitFor(() => expect(usePreferencesStore.getState().appLockEnabled).toBe(true));
    expect(usePreferencesStore.getState().appLockOffered).toBe(true);
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(useAppLockStore.getState().phase).toBe('unlocked');
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(
      'Fingerprint unlock is on.',
    );
  });

  it('Yes with a cancelled prompt leaves the lock off, announces nothing, and is not offered again', async () => {
    authMock.__setResult({ success: false, error: 'user_cancel' });
    await render(<Host />);
    await act(async () => useAppLockStore.getState().requestOffer());
    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    await press('Yes');
    await waitFor(() => expect(LocalAuthentication.authenticateAsync).toHaveBeenCalled());
    expect(usePreferencesStore.getState()).toMatchObject({
      appLockEnabled: false,
      appLockOffered: true,
    });
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
  });

  it.each([
    ['already offered', () => usePreferencesStore.setState({ appLockOffered: true })],
    ['the lock is already on', () => useAppLockStore.setState({ phase: 'unlocked' })],
    ['the phone has no fingerprint', () => authMock.__setLevel(1)],
    ['the check fails', () => authMock.__setLevel(new Error('native'))],
  ])('is not shown when %s, and the request is dropped', async (_name, arrange) => {
    arrange();
    await render(<Host />);
    await act(async () => useAppLockStore.getState().requestOffer());
    await act(async () => undefined);
    expect(alertSpy).not.toHaveBeenCalled();
    expect(useAppLockStore.getState().pendingOffer).toBe(false);
    expect(usePreferencesStore.getState().appLockOffered).toBe(arrangeOffered(_name));
  });

  it('a phone without a fingerprint is offered later, once it has one', async () => {
    authMock.__setLevel(1);
    await render(<Host />);
    await act(async () => useAppLockStore.getState().requestOffer());
    await act(async () => undefined);
    expect(alertSpy).not.toHaveBeenCalled();

    authMock.__setLevel(3);
    await act(async () => useAppLockStore.getState().requestOffer());
    await waitFor(() => expect(alertSpy).toHaveBeenCalledTimes(1));
  });
});

function arrangeOffered(name: string): boolean {
  return name === 'already offered';
}

describe('requestOfferAfterSignIn', () => {
  it('requests the offer only when the user ended up signed in', () => {
    useAuthStore.setState({ status: 'signedOut' });
    requestOfferAfterSignIn();
    expect(useAppLockStore.getState().pendingOffer).toBe(false);
    useAuthStore.setState({ status: 'signedIn' });
    requestOfferAfterSignIn();
    expect(useAppLockStore.getState().pendingOffer).toBe(true);
  });
});
