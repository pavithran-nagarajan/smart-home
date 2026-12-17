# 004 Fingerprint unlock and lasting sign-in
Date: 2026-12-17

Goal: Once signed in, a user stays signed in for good, and opens the app with their fingerprint instead of a password.

Builds on 001 (one sign-in per saved server) and 002 (account delete, members).

In scope:
1. Sign-ins never expire (changes 001):
   - A sign-in made on a phone stays valid until the user logs out, removes the server, deletes their account,
     or an owner deletes their account. There is no time limit and no idle limit.
   - Existing sign-ins on the server also stop expiring.
2. Fingerprint unlock:
   - After signing in, the app offers once: "Unlock Smart Home with your fingerprint?" (Yes / Not now).
   - A switch in Settings turns fingerprint unlock on or off at any time.
   - When it is on, the app asks for the fingerprint every time it starts, and when it returns after more than
     1 minute in the background. Quick switches to another app do not ask.
   - Fallback: Android's own prompt offers the phone's screen-lock PIN, pattern or password.
   - Until unlocked, nothing from the home is shown (no names, addresses or data), including in the recent-apps view.
   - The setting is for this phone (all saved servers), not per server, and is kept when the app restarts.
   - If the phone has no fingerprint or screen lock set up, the option is not offered, and Settings explains why.
   - If fingerprint unlock is on and the phone's fingerprints or screen lock are later removed, the app asks the
     user to sign in with their password again.
   - The user can cancel the prompt; the app then stays locked with an "Unlock" button to try again.

Out of scope (later stages):
- Face unlock or other biometrics beyond what Android's prompt offers.
- "Sign out all devices" and a list of signed-in devices.
- iOS.

Acceptance criteria:
- A sign-in still works after the server has been running for longer than the old expiry time; it stops working
  only after logout, server removal or account deletion.
- After login the app offers fingerprint unlock once; "Not now" does not ask again (Settings still has the switch).
- With fingerprint unlock on, a fresh start shows the lock screen before anything else; a correct fingerprint or
  phone PIN opens the app where it would normally open.
- Returning after more than 1 minute away asks again; returning within 1 minute does not.
- The lock screen shows no household data.
- Turning the switch off in Settings stops the prompts; turning it on asks for the fingerprint once to confirm.
- On a phone without a fingerprint or screen lock, the option is unavailable and explained.
- Works on Android.

Notes / decisions (2026-12-17, confirmed by the user):
- Ask on start and after 1 minute in the background.
- Fallback is the phone's PIN/pattern/password through Android's prompt.
- The Expo package expo-local-authentication may be added; it needs one native rebuild of the app.
