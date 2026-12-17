import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';

import { setScreenPrivacy } from '../../src/applock/screenPrivacy';

beforeEach(() => jest.clearAllMocks());

describe('setScreenPrivacy', () => {
  it('prevents screen capture with the app-lock key when on', async () => {
    await setScreenPrivacy(true);
    expect(preventScreenCaptureAsync).toHaveBeenCalledWith('app-lock');
    expect(allowScreenCaptureAsync).not.toHaveBeenCalled();
  });

  it('allows screen capture with the app-lock key when off', async () => {
    await setScreenPrivacy(false);
    expect(allowScreenCaptureAsync).toHaveBeenCalledWith('app-lock');
    expect(preventScreenCaptureAsync).not.toHaveBeenCalled();
  });

  it('swallows errors', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    (preventScreenCaptureAsync as jest.Mock).mockRejectedValueOnce(new Error('native'));
    (allowScreenCaptureAsync as jest.Mock).mockRejectedValueOnce(new Error('native'));
    await expect(setScreenPrivacy(true)).resolves.toBeUndefined();
    await expect(setScreenPrivacy(false)).resolves.toBeUndefined();
  });
});
