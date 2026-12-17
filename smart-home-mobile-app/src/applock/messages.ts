// User-facing strings of the app lock (design 004, 4.11).

// Lock screen
export const LOCK_TITLE = 'Smart Home is locked';
export const LOCK_TEXT = "Unlock with your fingerprint or your phone's screen lock.";
export const UNLOCK_BUTTON = 'Unlock';
export const LOCK_TOO_MANY_ATTEMPTS = 'Too many attempts. Wait a moment, then try again.';
export const LOCK_FAILED = "Couldn't unlock. Try again.";

// Notices and announcements
export const LOCK_REMOVED_NOTICE =
  "Fingerprint unlock was turned off because this phone's fingerprints or screen lock were removed. Please sign in again.";
export const LOCK_TURNED_ON = 'Fingerprint unlock is on.';

// One-time offer after sign-in
export const OFFER_TITLE = 'Unlock Smart Home with your fingerprint?';
export const OFFER_MESSAGE =
  "You'll open the app with your fingerprint, or your phone's PIN, pattern or password.";
export const OFFER_NOT_NOW = 'Not now';
export const OFFER_YES = 'Yes';

// System prompt titles
export const PROMPT_UNLOCK = 'Unlock Smart Home';
export const PROMPT_CONFIRM = 'Turn on fingerprint unlock';

// Settings
export const SETTINGS_SECTION = 'App lock';
export const SETTINGS_SWITCH_TITLE = 'Fingerprint unlock';
export const SETTINGS_SWITCH_SUBTITLE = 'Ask when the app opens and after 1 minute away';
export const SETTINGS_ON_NOTE =
  'The app also hides its screens in recent apps and blocks screenshots while this is on.';
export const UNAVAILABLE_NO_HARDWARE =
  "This phone has no fingerprint sensor, so fingerprint unlock isn't available.";
export const UNAVAILABLE_NO_SCREEN_LOCK =
  "Set up a screen lock and add a fingerprint in your phone's settings to use fingerprint unlock.";
export const UNAVAILABLE_NO_FINGERPRINT =
  "Add a fingerprint in your phone's settings to use fingerprint unlock.";
export const UNAVAILABLE_UNKNOWN =
  "Couldn't check this phone's fingerprint settings. Try again later.";
export const TURN_ON_FAILED = "Couldn't confirm your fingerprint. Fingerprint unlock is still off.";
