# 0015 App lock: a UI gate with expo-local-authentication, FLAG_SECURE through expo-screen-capture, a phone-level setting in preferences.json

Date: 2026-12-17
Status: Proposed
Requirement: [004 Fingerprint unlock and lasting sign-in](../requirements/004-fingerprint-unlock-and-lasting-sign-in.md) (item 2)
Design: [004 Fingerprint unlock and lasting sign-in](../design/004-fingerprint-unlock-and-lasting-sign-in.md)
Related: [0009 Theme tokens and preference storage](0009-theme-tokens-and-preference-storage.md), [0012 One sign-in per saved server](0012-one-sign-in-per-saved-server.md), [0014 Sign-ins never expire](0014-sign-ins-never-expire.md)

## Context
Requirement 004 asks for fingerprint unlock with the phone's PIN, pattern or password as fallback through Android's
own prompt; a prompt on every start and after more than 1 minute in the background; nothing from the home shown
until unlocked, including in the recent-apps view; one setting per phone, kept across restarts; not offered on a
phone without a fingerprint or screen lock; and "sign in with your password again" when the phone's fingerprints
or screen lock are removed while the lock is on. The user approved `expo-local-authentication` and one native rebuild,
and asked for the fewest native changes.

Facts:
- Tokens live in `react-native-keychain` (ADR 0012), one entry per server, without user-authentication binding.
- `expo-local-authentication` (SDK 58) on Android: `hasHardwareAsync` and `isEnrolledAsync` use `BiometricManager`
  with class `BIOMETRIC_WEAK`; `getEnrolledLevelAsync` returns `NONE` (0), `SECRET` (1, screen lock only),
  `BIOMETRIC_WEAK` (2) or `BIOMETRIC_STRONG` (3); `authenticateAsync` returns `not_enrolled` when there is no screen
  lock, `app_cancel` for a second concurrent call, `user_cancel`, `system_cancel`, `lockout` and others; device
  credential fallback is on unless `disableDeviceFallback: true`. Its library manifest adds `USE_BIOMETRIC` and
  `USE_FINGERPRINT`; the config plugin only sets the iOS Face ID text. The expo `ReactActivity` is a
  `FragmentActivity`, which the module needs.
- Android exposes no "fingerprints changed" signal to apps except through Keystore keys created with
  `setInvalidatedByBiometricEnrollment`, which `expo-local-authentication` does not create.
- A JavaScript cover drawn on `AppState` `background` is not guaranteed to be in the recent-apps thumbnail: Android
  takes the snapshot as the activity pauses, often before React commits. `FLAG_SECURE` on the window is the
  reliable way; it also blocks screenshots while set. Setting it at runtime needs native code; `expo-screen-capture`
  (an Expo SDK package, no config plugin, no permission needed to prevent capture) sets and clears it on the
  activity window with `preventScreenCaptureAsync(key)` / `allowScreenCaptureAsync(key)`.
- `preferences.json` (ADR 0009) already holds the phone-level theme choice through `expo-file-system`.

Options for the lock model:
1. **UI gate**: the app keeps working as today; a lock layer hides everything until `authenticateAsync` succeeds.
2. **Cryptographic binding**: store every token in the keychain with biometric access control, so a token cannot be
   decrypted without a fresh authentication (and Android invalidates the keys when fingerprints change).
   Stronger, and it would detect added or changed fingerprints, but: one prompt per keychain read unless a validity
   window is configured, the per-server reads during switching and start-up would each need care, react-native-keychain
   access-control behaviour differs per Android version, every existing token must be re-encrypted, and turning the
   lock off must re-encrypt them again. Far more moving parts for a household app.

Options for hiding content in recent apps:
a. **`expo-screen-capture` while the lock is on** (FLAG_SECURE, on and off at runtime).
b. A local config plugin that sets `FLAG_SECURE` in `MainActivity` for good: no new package, but screenshots are
   blocked even when the user never turned the lock on, and it is native code we own.
c. JavaScript cover only: no native change, not reliable for the thumbnail.

## Decision
- **Option 1, the UI gate.** `expo-local-authentication` with `biometricsSecurityLevel: 'weak'` (the default, works on
  Android 7 to 15 with the PIN fallback; `strong` plus device credential is not supported on Android 9 and 10),
  `disableDeviceFallback: false`, `requireConfirmation: false`.
- **Option a** for recent apps: `preventScreenCaptureAsync('app-lock')` whenever the setting is on (from start-up,
  before the first screen), `allowScreenCaptureAsync('app-lock')` when it is turned off. In addition the lock layer
  draws an opaque cover as soon as the app goes to the background, so returning never flashes the previous screen.
  This adds a second package to the same rebuild (open question Q1 in the design; option c is the fallback if the
  user declines, documented as best effort).
- **Setting** in `preferences.json`, one record for the phone: `{ "v": 1, "theme": …, "appLock": { "enabled": bool,
  "offered": bool } }`. Missing `appLock` means off and not yet offered. Not cleared on sign-out or server change.
- **Availability** = `hasHardwareAsync()` and `getEnrolledLevelAsync() >= BIOMETRIC_WEAK`. A phone with only a screen
  lock (`SECRET`) does not get the option; Settings says why.
- **Enrolment removed** is detected by the same check, run before every prompt and every time the app returns to
  the foreground while the lock is on. If both native calls succeed and report "no fingerprint" (level `SECRET` or
  `NONE`) or "no hardware", the app signs out of every saved server on this phone (tokens deleted at once, revoke
  best effort), turns the lock off and shows Login with a notice. If a call throws, nothing is decided and the normal
  prompt runs (fail closed, not destructive).
- **Not detectable**: a fingerprint added or replaced while at least one remains. `expo-local-authentication` and the
  plain Android APIs give no signal for it. The fallback is the threat model below; option 2 is the path if it is
  ever needed.

## Consequences
- What the lock protects against: someone holding the unlocked phone (a child, a borrowed phone, a phone left on a
  table), and the recent-apps thumbnail. What it does not: anyone who knows the phone's PIN (the requirement's own
  fallback), a rooted phone (the setting is a plain file; tokens are not bound to authentication), or a fingerprint
  added by someone who knows the PIN. With sign-ins that never expire (ADR 0014) this is acceptable for one household
  and is stated in the README.
- A missing, wholly unreadable or wrongly versioned `preferences.json` gives the defaults (lock off), the same rule as
  the theme. It needs a bug or root access; the next change in Settings rewrites the file.
  Update 2026-12-17 (review fixes): the lock must not fail open on partial damage. (a) The file is written atomically
  (`preferences.json.tmp`, then moved over `preferences.json`); if `preferences.json` is missing or unparsable and a
  valid tmp file exists, the tmp file is read. (b) A file whose `appLock` entry is present but damaged reads as
  `{ enabled: true, offered: true }` (lock ON); a phone that cannot authenticate is then signed out by the normal
  "removed" path. A file without an `appLock` key (written by the theme-only version) still means lock off.
  (c) `enable()` reports `failed` and rolls back when the setting could not be saved.
- Screenshots and screen recording of the app are blocked while the lock is on (Settings says so). Maestro still reads
  the view hierarchy; only its screenshots are black.
- Android Auto Backup restores `preferences.json` to a new phone but not the Keystore keys, so the restored phone has
  the lock on and no tokens; the first check either prompts (fingerprint set up) or runs the "removed" path, which
  has nothing to sign out of. No data is exposed.
- Native changes: two Expo packages, one `plugins` entry, one rebuild (`npx expo prebuild --platform android --clean`,
  then `npx expo run:android`). No hand-written native code, no new permission request at runtime.
- Scale-up path: option 2 (keychain biometric binding) if a later stage stores more sensitive secrets on the phone
  (for example stream signing keys) or needs to react to new fingerprints.
