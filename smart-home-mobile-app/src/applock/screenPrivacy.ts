// The only file that imports expo-screen-capture (design 004, 4.4). While the app lock is on the
// window is marked secure (FLAG_SECURE): the recent-apps thumbnail is blank and screenshots are
// blocked. The key makes repeated calls harmless.
import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';

const KEY = 'app-lock';

/** Never throws: a failure only means the thumbnail may show the last screen. */
export async function setScreenPrivacy(on: boolean): Promise<void> {
  try {
    if (on) await preventScreenCaptureAsync(KEY);
    else await allowScreenCaptureAsync(KEY);
  } catch (error) {
    if (__DEV__) console.warn('[applock] could not change screen privacy', error);
  }
}
