# Design 004: Fingerprint unlock and lasting sign-in

Requirement: [docs/requirements/004-fingerprint-unlock-and-lasting-sign-in.md](../requirements/004-fingerprint-unlock-and-lasting-sign-in.md)
Also covers: [requirement 003 section 6b](../requirements/003-ui-design-system.md) (remove "Your home" from Home), designed in
[design 003 section 15](003-ui-design-system.md) (task V20) and scheduled in the task list below.
Also reads: [000](../requirements/000-product-goals.md), [001](../requirements/001-user-registration.md), [002](../requirements/002-user-management.md), [requirements README](../requirements/README.md), [design 001](001-user-registration.md), [design 002](002-user-management.md), [design 003](003-ui-design-system.md), [001/002 update](001-002-update-sign-ins-and-edit-details.md).
ADRs: [0014 Sign-ins never expire](../adr/0014-sign-ins-never-expire.md) (new), [0015 App lock](../adr/0015-app-lock-with-local-authentication.md) (new), [0001](../adr/0001-opaque-server-side-session-tokens.md) (amended by 0014), [0009](../adr/0009-theme-tokens-and-preference-storage.md), [0012](../adr/0012-one-sign-in-per-saved-server.md).
Status: Draft for review. Date: 2026-12-17. Built on commit bd8b57d (W1 to W11, V16 to V19 done). Alembic head `0003_multiple_owners`.

---

## 1. Goal and scope

### 1.1 Goal
- A sign-in made on a phone never expires on the server. It ends only by Logout, Remove server, account deletion
  (own or by an owner), or the "fingerprints removed" rule below.
- The app can be locked with the phone's fingerprint, with the phone's PIN, pattern or password as fallback through
  Android's prompt. When the lock is on, the app asks on every start and after more than 60 seconds in the background,
  and shows nothing from any home until unlocked, including in recent apps.
- The setting is for the phone (all saved servers), offered once after a password sign-in, and switchable in Settings.

### 1.2 Out of scope (requirement)
Face unlock beyond what Android's prompt offers, "sign out all devices" and a device list, iOS.

### 1.3 What changes where
| Area | Change |
| --- | --- |
| Backend | `sessions.expires_at` nullable, migration `0004_sessions_never_expire`; validity rule; two settings removed; `AuthOut.expires_at` always null. No new endpoint |
| Mobile, JS | Preferences record gains `appLock`; new `src/applock/` (store, gate, biometrics, privacy, offer); `LockScreen`; Settings "App lock" section; `authStore.signOutEverywhere`; Login/Register request the offer; message text; Home loses "Your home" (V20) |
| Mobile, native | `expo-local-authentication` and `expo-screen-capture` (Q1), one `plugins` entry, **one rebuild**. No hand-written native code, no `AndroidManifest` edit by hand |
| E2E | Optional "dismiss offer" step in the sign-in and register subflows; new `app-lock-unavailable.yaml`; separate `e2e/applock/app-lock.yaml` for an emulator with a screen lock; card selectors replaced (V20) |

---

## 2. Decisions and open questions

| # | Question | Decision (default the developer uses) |
| --- | --- | --- |
| D1 | Remove `expires_at` or make it nullable? | Nullable, NULL = never (ADR 0014). `AuthOut.expires_at` stays, always `null` |
| D2 | Existing rows | Still-valid rows become NULL; already-expired rows keep their past date and stay ended |
| D3 | Lock model | UI gate over the app, not keychain biometric binding (ADR 0015) |
| D4 | Where the lock lives | Outside React Navigation: an `AppLockGate` around the `NavigationContainer`. Cold start: the navigator is **not mounted** until unlocked. Resume: a full-screen `Modal` over the mounted app, so the user returns to the same screen (3.5) |
| D5 | Background time | Wall clock (`Date.now()`) saved on `background`; on `active`, lock when elapsed `> 60_000` ms **or negative** (clock moved back). Uptime clocks are not used because they stop while the phone sleeps |
| D6 | Recent apps | `FLAG_SECURE` through `expo-screen-capture` while the setting is on, plus an opaque cover drawn on `background` (ADR 0015) |
| D7 | Is the lock also shown when signed out? | Yes. The server list and Login show home names and addresses, so the lock covers every phase when on |
| D8 | Fingerprint vs. screen lock only | Offered only when a biometric is enrolled (`getEnrolledLevelAsync() >= BIOMETRIC_WEAK`). A phone with only a PIN gets the explanation instead |
| D9 | Turning the switch off | No prompt (the app is already unlocked) |
| Q1 | Add `expo-screen-capture` in the same rebuild (second package, beyond the one the user approved)? | **Yes** (recommended): the only reliable way to keep household data out of the recent-apps thumbnail, and it is an Expo SDK package with no config plugin. If declined: drop task X4's second package and `screenPrivacy.ts`; keep the cover; the README states the thumbnail may show the last screen |
| Q2 | Fingerprints removed: sign out of the current server or of every saved server? | **Every saved server on this phone** (the setting covers all of them; anyone who could remove the fingerprint could otherwise open every home) |
| Q3 | Should already-expired sessions be revived by the migration? | **No** (D2). Phones that already got a 401 deleted their token anyway |

---

## 3. Backend (`smart-home-api/`)

### 3.1 Files
```
alembic/versions/0004_sessions_never_expire.py   new
app/models/session.py          expires_at: Mapped[datetime | None], default None
app/services/auth_service.py   new_session: expires_at=None; resolve_session: new rule, touch only last_used_at
app/core/config.py             remove session_idle_days, session_max_days
app/schemas/auth.py            AuthOut.expires_at: datetime | None = None
.env.example, README.md        remove the two variables; "Sign-ins" and "Lost phone" sections
tests/test_sessions.py         expiry tests replaced (3.4)
tests/test_auth_service.py, tests/test_health.py, tests/api/test_auth_api.py, tests/test_migrations.py
```

### 3.2 Validity rule (`auth_service.resolve_session`)
Same single query (session, user, role). Reject with the existing 401 `not_authenticated` ("Please sign in again.")
when any of:
- no row (unknown token, user deleted, or no `home_members` row),
- `revoked_at is not None`,
- `expires_at is not None and expires_at <= now` (only rows that expired before migration 0004 have a date),
- `not user.is_active`.

Touch: `if now - last_used_at >= SESSION_TOUCH_INTERVAL_MINUTES: last_used_at = now; commit`. `expires_at` is never
written. The `max_expiry` computation and every use of `session_idle_days` / `session_max_days` are deleted.
`new_session(...)` sets `expires_at=None` (the `settings` parameter stays only if still needed for another field;
otherwise remove it and update its callers).

`AuthOut.expires_at` is `datetime | None` and is always `null`. The OpenAPI schema shows it nullable. `api_version`
stays 1.

### 3.3 Migration `0004_sessions_never_expire` (down_revision `0003_multiple_owners`)
- Module-level `sessions_t = sa.table("sessions", sa.column("expires_at", UTCDateTime()), sa.column("revoked_at",
  UTCDateTime()), sa.column("created_at", UTCDateTime()))` for the data updates (SQLAlchemy constructs, no raw SQL,
  as in 0002 and 0003).
- A module-level `_sessions_copy(nullable: bool) -> sa.Table` that declares the full `sessions` table exactly as
  0001 created it (columns, `pk_sessions`, `fk_sessions_user_id_users` with `ondelete="CASCADE"`,
  `uq_sessions_token_hash`, `ix_sessions_user_id`), with `expires_at` nullable or not. Passed as
  `copy_from=` to `op.batch_alter_table("sessions", copy_from=..., recreate="auto")`, so SQLite's rebuild does not
  depend on reflection (0003 notes that batch reflection misses CHECK constraints; being explicit removes the doubt
  for the FK's `ON DELETE CASCADE`). On PostgreSQL `recreate="auto"` issues a plain `ALTER COLUMN ... DROP NOT NULL`.
  The developer checks the names against `0001_initial_auth.py` and `PRAGMA index_list` / `foreign_key_list` on a
  fresh database.
- `upgrade()`:
  1. Batch: `alter_column("expires_at", existing_type=UTCDateTime(), nullable=True)`.
  2. `now = datetime.now(UTC)`; `UPDATE sessions SET expires_at = NULL WHERE revoked_at IS NULL AND expires_at > :now`.
  3. Log through `alembic.runtime.migration`: "N sessions no longer expire; M already-expired sessions stay ended."
- `downgrade()`:
  1. `UPDATE sessions SET expires_at = :now + 30 days WHERE expires_at IS NULL`.
  2. Batch: `alter_column("expires_at", nullable=False)` with the NOT NULL copy.
  3. Log: "Sessions now expire again after 30 idle days; sessions older than 180 days end at the next request."
- Before upgrading the real database (README, as for 0002): stop the API, back up `data/smart_home.db` with its
  `-wal`/`-shm` (or `sqlite3 ... ".backup ..."`), `alembic upgrade head`, check `alembic current` and that the
  phone is still signed in.

### 3.4 Docs and settings
- `.env.example` and the README settings table: remove `SESSION_IDLE_DAYS` and `SESSION_MAX_DAYS`; keep
  `SESSION_TOUCH_INTERVAL_MINUTES` ("throttles `last_used_at` writes"). README note: an old `.env` that still sets
  them is ignored.
- README "Sign-ins": a sign-in lasts until Logout, Remove server, account deletion or the app's fingerprint-removed
  rule; `expires_at` is always null.
- README "Lost phone" (until "sign out all devices" exists): with the API running or stopped, run on the server machine
  `sqlite3 data/smart_home.db "DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'person@example.com');"`
  which signs that person out on every phone (the next request gets 401). Mention the owner alternative (delete a
  lost member's account) and that the person then signs in again on their other phones.

### 3.5 Security notes (backend)
- Covered in ADR 0014: a copied token works until revoked; mitigations are the app lock, Keystore, revoke on
  Logout/Remove, owner deletion and the README recipe. "Sign out all devices" is the first item under Later.
- No change to token generation, hashing, rate limits, error bodies or logging.

---

## 4. Mobile (`smart-home-mobile-app/`)

### 4.1 Native changes (task X4, the only rebuild)
- `npx expo install expo-local-authentication expo-screen-capture` (SDK 58 versions; record the exact versions in the
  report). Q1 decides the second package.
- `app.config.ts`: add `'expo-local-authentication'` to `plugins` (it only sets the iOS Face ID text; harmless on
  Android, documents the iOS step). `expo-screen-capture` has no plugin.
- **Permissions**: `USE_BIOMETRIC` and `USE_FINGERPRINT` come from the library manifest through manifest merging;
  nothing is added to `app.config.ts`. `USE_FINGERPRINT` is kept: androidx.biometric needs it on Android 7 to 8.1
  (minSdk 24). Check the merged manifest (`android/app/build/intermediates/merged_manifests/.../AndroidManifest.xml`
  or `aapt dump permissions`) contains both and **no** `READ_MEDIA_IMAGES` / `READ_EXTERNAL_STORAGE` /
  `DETECT_SCREEN_CAPTURE`. If `expo-screen-capture` brings any of those, add them to `android.blockedPermissions`
  (the app never uses the screenshot listener).
  **Correction (2026-12-17):** `DETECT_SCREEN_CAPTURE` must NOT be blocked. On Android 14+ `expo-screen-capture`
  registers its screenshot observer when the module loads; without the permission that call throws and the JS
  bundle never starts (found on the emulator). It is a normal install-time permission that only reports that a
  screenshot was taken, so it stays; only the two storage permissions are blocked.
- No other native change: `MainActivity` is already a `FragmentActivity` (ReactActivity), no new activity, no
  `FLAG_SECURE` in code, no change to the CMake plugin.
- Rebuild: `npx expo prebuild --platform android --clean`, then `npx expo run:android` (emulator and the phone). The
  `android/` folder is git-ignored (CNG), so `--clean` loses nothing.
- Jest: new manual mocks `__mocks__/expo-local-authentication.js` (controllable `hasHardwareAsync`,
  `getEnrolledLevelAsync`, `authenticateAsync`, `SecurityLevel`) and `__mocks__/expo-screen-capture.js`
  (`preventScreenCaptureAsync`, `allowScreenCaptureAsync` as `jest.fn()`), like the existing expo-file-system mock.

### 4.2 Files
```
src/preferences/preferencesStorage.ts  new; replaces src/theme/themePreferenceStorage.ts (deleted)
src/store/preferencesStore.ts          + appLockEnabled, appLockOffered, setAppLockEnabled(), markAppLockOffered(); one write queue
src/applock/biometrics.ts              getLockAvailability(), authenticate(purpose)
src/applock/screenPrivacy.ts           setScreenPrivacy(on)
src/applock/appLockStore.ts            runtime state machine (4.5)
src/applock/AppLockGate.tsx            gate + resume overlay (4.6)
src/applock/useAppLockOffer.ts         one-time offer after login (4.8)
src/applock/messages.ts                strings (4.11)
src/screens/LockScreen.tsx             lock UI, also used as the cover (4.7)
src/screens/SettingsScreen.tsx         + "App lock" section (4.9)
src/screens/LoginScreen.tsx, RegisterScreen.tsx   request the offer after a successful sign-in
src/navigation/MainTabs.tsx            calls useAppLockOffer()
src/store/authStore.ts                 + signOutEverywhere(notice)
src/store/bootstrap.ts                 exports storesReady(); starts the lock after preferences are read
src/App.tsx                            AppLockGate around the NavigationContainer
src/server/messages.ts                 sessionEndedNotice text (4.10)
src/api/types.ts                       AuthOut.expires_at: string | null
```

### 4.3 Preferences record (`src/preferences/preferencesStorage.ts`)
- File unchanged: `new File(Paths.document, 'preferences.json')`.
- Content: `{ "v": 1, "theme": "dark" | "light" | "system", "appLock"?: { "enabled": boolean, "offered": boolean } }`.
  `v` stays 1: the change is additive and old files (no `appLock`) read as `{ enabled: false, offered: false }`.
- `readPreferences(): Promise<Preferences>` never throws. Parsing is per field: a bad `theme` gives `'dark'`, a bad or
  missing `appLock` gives the defaults, so a damaged lock entry never loses the theme and vice versa. Unreadable file
  or bad JSON: all defaults (dev warning).
- `writePreferences(p: Preferences): Promise<void>` writes the **whole** record (today's theme writer would drop
  `appLock`). Rethrows errors.
- `preferencesStore`:
  - State adds `appLockEnabled: boolean` (false), `appLockOffered: boolean` (false). `saveFailed` covers both settings.
  - `setTheme`, `setAppLockEnabled(on)`, `markAppLockOffered()`: set state at once, then enqueue a write of the
    current full state. Writes run one after another through one promise chain, so a fast theme change and a lock
    change cannot interleave. Failure sets `saveFailed`, success clears it (today's rule).
  - Still never cleared by sign-out, server switch or removal.

**Deviation (2026-12-17, review fixes; see ADR 0015).** (1) `writePreferences` is atomic: it writes `preferences.json.tmp`
and moves it over `preferences.json` (`File.move(dest, { overwrite: true })`). `readPreferences` uses the tmp file when
`preferences.json` is missing or unparsable. (2) A present but damaged `appLock` entry reads as `{ enabled: true,
offered: true }` (fail closed); a missing file or a file without an `appLock` key still means lock off. (3)
`setAppLockEnabled` resolves `true` when saved and `false` when the save failed; `appLockStore.enable()` then returns
`'failed'` and rolls back (phase stays `off`, `appLockEnabled` false, screen privacy off). `enable()` is re-entrancy
guarded. (4) `signOutEverywhere` bumps a generation counter; `openServer` and `signIn` drop their result and the token
they hold when it changed.

### 4.4 Biometrics and privacy helpers
`src/applock/biometrics.ts` (the only file importing `expo-local-authentication`):
```
type LockAvailability = 'available' | 'noHardware' | 'noScreenLock' | 'noFingerprint' | 'unknown'
getLockAvailability(): Promise<LockAvailability>
  hasHardwareAsync() false            -> 'noHardware'
  getEnrolledLevelAsync() NONE        -> 'noScreenLock'
  getEnrolledLevelAsync() SECRET      -> 'noFingerprint'
  BIOMETRIC_WEAK or BIOMETRIC_STRONG  -> 'available'
  either call throws                  -> 'unknown' (never treated as "removed")

type AuthOutcome = 'success' | 'cancelled' | 'lockout' | 'unavailable' | 'failed'
authenticate(purpose: 'unlock' | 'confirm'): Promise<AuthOutcome>
  authenticateAsync({ promptMessage: purpose === 'unlock' ? 'Unlock Smart Home' : 'Turn on fingerprint unlock',
                      biometricsSecurityLevel: 'weak', disableDeviceFallback: false, requireConfirmation: false })
  // no cancelLabel: Android ignores the negative button when device credential is allowed
  success                                   -> 'success'
  user_cancel, system_cancel, app_cancel    -> 'cancelled'
  lockout                                   -> 'lockout'
  not_enrolled, not_available, passcode_not_set -> 'unavailable'
  anything else, or a rejected promise      -> 'failed'
```
`src/applock/screenPrivacy.ts`: `setScreenPrivacy(on: boolean): Promise<void>` calls
`preventScreenCaptureAsync('app-lock')` or `allowScreenCaptureAsync('app-lock')`; errors are swallowed (dev warning).
Idempotent by the library's key rule.

### 4.5 Lock state machine (`src/applock/appLockStore.ts`, zustand)
State:
```
phase: 'off' | 'locked' | 'unlocked'
everUnlocked: boolean     // the navigator has been mounted in this process
covered: boolean          // opaque cover while in the background (unlocked phase only)
prompting: boolean        // a system prompt is open
error: string | null      // shown on the lock screen
backgroundAt: number | null
pendingOffer: boolean
```
Constant `LOCK_AFTER_MS = 60_000`.

Actions (all are no-ops when their preconditions do not hold):
- `start(enabled)`: called once by bootstrap after preferences are read. `enabled`: `phase = 'locked'`,
  `everUnlocked = false`, `setScreenPrivacy(true)`. Otherwise `phase = 'off'`, `everUnlocked = true`.
- `unlock()` (auto on lock, and the Unlock button):
  1. If `prompting` or `phase !== 'locked'`: return.
  2. `availability = await getLockAvailability()`. If `noHardware`, `noScreenLock` or `noFingerprint`:
     `await enrolmentLost()` and return. (`unknown` goes on to the prompt.)
  3. `prompting = true, error = null`; `outcome = await authenticate('unlock')`; `prompting = false`,
     `backgroundAt = null`.
  4. `success`: `phase = 'unlocked'`, `everUnlocked = true`, `covered = false`.
     `cancelled`: stay locked, no error. `lockout`: error L2. `unavailable`: re-check availability; if it is now
     one of the three "removed" values, `enrolmentLost()`, else error L3. `failed`: error L3.
- `onAppState(next, now)` (from the gate's `AppState` listener):
  - Ignored while `prompting` (the system prompt, and on Android 9 and older the confirm-credential activity, move
    the app through `background`/`active`) and when `phase === 'off'`.
  - `background`: `backgroundAt = now`; if `unlocked`, `covered = true`.
  - `active`, only if `backgroundAt !== null` (so a trailing `active` from a just-closed prompt does nothing):
    - `locked`: `backgroundAt = null`, then `unlock()` (ask again when the user comes back).
    - `unlocked`: `elapsed = now - backgroundAt`, `backgroundAt = null`. If `elapsed > LOCK_AFTER_MS` or
      `elapsed < 0`: `phase = 'locked'` (keep `covered` until the lock UI is up), then `unlock()`. Otherwise
      `covered = false`, then a quiet `getLockAvailability()`: a "removed" value runs `enrolmentLost()`.
- `enrolmentLost()`:
  1. `await storesReady()` (servers and auth bootstrapped).
  2. `await useAuthStore.getState().signOutEverywhere({ message: L6, tone: 'info' })`.
  3. `await usePreferencesStore.getState().setAppLockEnabled(false)`; `await setScreenPrivacy(false)`.
  4. `phase = 'off'`, `everUnlocked = true`, `covered = false`, `error = null`.
- `enable()` (Settings switch and the offer's "Yes"): returns `'enabled' | 'cancelled' | 'unavailable' | 'failed'`.
  Availability must be `available` (else `'unavailable'`). `prompting = true`; `authenticate('confirm')`;
  `prompting = false`, `backgroundAt = null`. On success: `setAppLockEnabled(true)`, `setScreenPrivacy(true)`,
  `phase = 'unlocked'`, `everUnlocked = true`. Otherwise nothing changes.
- `disable()`: `setAppLockEnabled(false)`, `setScreenPrivacy(false)`, `phase = 'off'`, `covered = false`.
- `requestOffer()` / `clearOffer()`: set or clear `pendingOffer`.

`authStore.signOutEverywhere(notice)` (new):
1. `servers = serverStore.servers`; read every saved server's token (the active one from memory, others with
   `getToken`).
2. `set({ status: 'signedOut', token: null, tokenServerId: null, notice })`, `queryClient.clear()`.
3. `await Promise.all(servers.map(s => clearToken(s.id)))` (never throws).
4. Not awaited: for each token, `checkServer(baseUrl, 5_000)`; only if it answers with that server id,
   `revokeSession(baseUrl, id, token)`. Errors ignored. Tokens are held only in this closure.
- The server list is kept. With no active server the app is on the server page (the notice is not shown there).

### 4.6 Where the lock lives (`AppLockGate`, `App.tsx`)
```
AppContent:
  ready ? <AppLockGate><NavigationContainer …><RootNavigator/></NavigationContainer></AppLockGate>
        : <SplashScreen/>
AppLockGate:
  !everUnlocked                       -> <LockScreen mode="locked"/>        (navigator not mounted)
  otherwise                           -> children
                                         + <Modal visible={phase === 'locked' || covered} animationType="none"
                                                  statusBarTranslucent navigationBarTranslucent
                                                  onRequestClose={() => BackHandler.exitApp()}>
                                             <LockScreen mode={phase === 'locked' ? 'locked' : 'cover'}/>
                                           </Modal>
```
- **Cold start**: native splash, JS `SplashScreen` (fonts and preferences), then `LockScreen`; the navigator, its
  queries and the Home screen do not exist until the unlock succeeds. Servers and the token are read in parallel
  (no network), so after unlock the app lands exactly where it normally would (splash for one render, then Home,
  Login or the server page).
- **Resume after > 60 s**: the navigator stays mounted, so the user returns to the screen they left. The `Modal` is a
  separate window above every other window of the app, including an open `BottomSheet`, `CountryCodeSelect` or a
  native `Alert` that was open when the app went away (a window added later is drawn above it). React Native copies
  `FLAG_SECURE` from the activity to `Modal` windows; the manual check in X14 confirms the thumbnail is blank with a
  sheet open.
- The gate registers the only new `AppState` listener and, on mount with `phase === 'locked'` and
  `AppState.currentState === 'active'`, calls `unlock()` once (the cold-start auto prompt).
- **Back button**: on the cold-start `LockScreen` a `BackHandler` listener returns `true` and calls
  `BackHandler.exitApp()`; in the `Modal`, `onRequestClose` does the same. Back never reaches React Navigation
  behind the lock.
- **Accessibility**: the `Modal` is modal for TalkBack, so nothing behind it is reachable.
- **Bootstrap order** (`src/store/bootstrap.ts`): unchanged parallel `Promise.all([preferences, serversThenAuth])`;
  the preferences branch becomes `await preferencesStore.bootstrap(); appLockStore.start(appLockEnabled)`, so the lock
  phase is set before `AppContent` leaves its splash (it waits for preferences). `storesReady()` returns the
  `serversThenAuth` promise (memoised) for `enrolmentLost`.
- **Network while locked**: the existing `App.tsx` foreground refetch of `['me']` still runs on `active`; its answer
  lands behind the lock (a 401 signs out behind it, and Login shows after unlock). No request is added or blocked.
- **Server switching, Logout, Remove server, account deletion**: unchanged; they can only be started while unlocked
  and never touch the lock. A switch that is running when the app goes to the background finishes behind the cover.
- **Deep links**: the app has no `linking` configuration today (only the dev-client scheme). Because the navigator
  mounts only after the cold-start unlock, a later `linking` config would naturally open its target after unlock; links
  received while the resume lock is up must be queued until unlock (Later, with push notifications).
- **Development**: a Metro reload is a cold start and asks again; keep the lock off while developing.

### 4.7 Lock screen (`src/screens/LockScreen.tsx`)
- `mode: 'locked' | 'cover'`. Full-screen `background` colour, safe-area padding, centred column like `SplashScreen`:
  the app icon (`assets/splash-icon.png`, `size.splashLogo`), so the hand-over from the splash does not jump.
- `cover`: icon only, `testID="app-lock-cover"`, `accessible`, label "Smart Home is locked".
- `locked` (`testID="screen-app-lock"`): title L1a (`title`, role header), text L1b (`body`, textSecondary),
  `PrimaryButton` "Unlock" (`testID` derived: `button-unlock`, the only primary; `loading` while `prompting`), and,
  when `error` is set, `AppText label alertText` with `accessibilityLiveRegion="polite"` (`testID="app-lock-error"`).
- **No household data**: the screen reads no store except `appLockStore` and the theme. A unit test renders it with
  seeded servers and `me` data and asserts none of their names or addresses appear.
- Design rules (design 003, 6.2): add `LockScreen` (both modes, with error) to `screens.test.tsx` in both themes.

### 4.8 One-time offer after login (`useAppLockOffer`)
- Trigger: `LoginScreen` and `RegisterScreen` `onSuccess`: `await signIn(auth, serverId)`, then, only if
  `useAuthStore.getState().status === 'signedIn'`, `useAppLockStore.getState().requestOffer()`. Opening a saved
  server with a stored sign-in (`openServer`) is not a login and does not trigger it.
- `useAppLockOffer()` runs in `MainTabs` (mounted only when signed in). Effect: when `pendingOffer` and
  `phase === 'off'` and `!appLockOffered`:
  - `clearOffer()` first (so a re-render cannot show a second alert).
  - `getLockAvailability()`: anything but `available`: stop silently (not offered; `offered` stays false, so a later
    login offers once the user has set up a fingerprint).
  - `Alert.alert(O1, O2, [{ text: 'Not now', style: 'cancel', onPress: markAppLockOffered },
    { text: 'Yes', onPress: () => { markAppLockOffered(); void enable(); } }], { cancelable: false })`.
  - `enable()` result: `enabled`: announce L7; anything else: nothing (Settings still has the switch).
- Once per phone: `appLockOffered` is persisted and never reset (not by sign-out, switch, remove or the
  "fingerprints removed" path).

### 4.9 Settings (`SettingsScreen`)
New section between "Appearance" and "Your home":
- `SectionHeader` S1 ("App lock").
- A `ListGroup` with one `ListRow` (`icon="fingerprint"`, title S2, subtitle S3) whose `trailing` is a `Toggle`
  (`testID="switch-app-lock"`, label S2, `value = appLockEnabled`, `disabled` when availability is not `available`
  and the lock is off, or while a prompt runs). The row itself is not pressable; the toggle is the control.
- Under the group (`label`, textSecondary): when on, S4 (`testID="app-lock-note"`); when unavailable, the reason
  (`testID="app-lock-unavailable"`): S5 `noHardware`, S6 `noScreenLock`, S7 `noFingerprint`, S8 `unknown`.
  Error after a failed attempt to turn on (`alertText`): S9 for `lockout`/`failed`; nothing for `cancelled`.
  `saveFailed` shows the existing save-failed line, worded for both settings (S10).
- Availability is read on mount, on screen focus and on `AppState` `active` (the user may come back from the phone's
  settings after adding a fingerprint).
- Toggle on: `enable()`; the switch shows on only after success. Toggle off: `disable()` at once.
- If the lock is on but availability is now a "removed" value, the screen does not handle it; the gate's next
  `active` check does (4.5).
- Icon: add `fingerprint` to the icon list in `scripts/build-icon-font.py` and regenerate the two subset fonts and
  `iconGlyphs.ts` (JS assets only; design 003 4.2). Fallback name if missing: `lock`.

### 4.10 Sign-in ended message and 401 handling
- 401 handling is unchanged (global sign-out of the current server with "You've been signed out. Please sign in
  again.").
- `sessionEndedNotice(name)` becomes "Your sign-in to {name} has ended. Your account may have been removed. Please
  sign in again." (`session-ended.yaml` matches `Your sign-in to .* has ended.*` and still passes).
- `AuthOut.expires_at: string | null`; test fixtures use `null`.

### 4.11 Strings (exact; `src/applock/messages.ts`)
| Id | Text |
| --- | --- |
| L1a | Smart Home is locked |
| L1b | Unlock with your fingerprint or your phone's screen lock. |
| L1c | Unlock (button) |
| L2 | Too many attempts. Wait a moment, then try again. |
| L3 | Couldn't unlock. Try again. |
| L6 | Fingerprint unlock was turned off because this phone's fingerprints or screen lock were removed. Please sign in again. |
| L7 | Fingerprint unlock is on. |
| O1 | Unlock Smart Home with your fingerprint? |
| O2 | You'll open the app with your fingerprint, or your phone's PIN, pattern or password. |
| O3 / O4 | Not now / Yes |
| P1 / P2 | Unlock Smart Home / Turn on fingerprint unlock (system prompt titles) |
| S1 | App lock |
| S2 | Fingerprint unlock |
| S3 | Ask when the app opens and after 1 minute away |
| S4 | The app also hides its screens in recent apps and blocks screenshots while this is on. |
| S5 | This phone has no fingerprint sensor, so fingerprint unlock isn't available. |
| S6 | Set up a screen lock and add a fingerprint in your phone's settings to use fingerprint unlock. |
| S7 | Add a fingerprint in your phone's settings to use fingerprint unlock. |
| S8 | Couldn't check this phone's fingerprint settings. Try again later. |
| S9 | Couldn't confirm your fingerprint. Fingerprint unlock is still off. |
| S10 | Couldn't save this setting on this phone. It applies until you close the app. |

(S10 replaces `THEME_SAVE_FAILED`'s text; the constant may keep its name or be renamed in X5.)

---

## 5. WebSocket / MQTT
None in this stage.

## 6. Security notes
- **Never-expiring sessions** (ADR 0014): the main new risk is a lost phone. Mitigations: the app lock, Keystore
  encryption, revoke on Logout and Remove, owner deletion of a member, the README "Lost phone" recipe; "sign out all
  devices" is Later and should be built before cameras.
- **What the lock is** (ADR 0015): a UI gate, not encryption. It stops someone holding the unlocked phone and hides
  the recent-apps thumbnail. Anyone who knows the phone's PIN passes it (the requirement's fallback). It does not
  detect a fingerprint added by such a person. Tokens are not bound to authentication.
- **Nothing shown while locked**: the cold-start path does not mount the navigator; the resume path covers every app
  window with a `Modal`; `LockScreen` reads no household state; `FLAG_SECURE` blanks the thumbnail and screenshots.
  The cover is drawn on `background`, so the first frame after returning is never the previous screen.
- **Fail safe**: a native error during the availability check never signs anyone out and never skips the prompt; a
  prompt error keeps the app locked. Corrupt `preferences.json` turns the lock off (fail open; but see the 2026-12-17 note in 4.3 for a damaged lock entry, needs root or a bug;
  same rule as the theme).
- **Fingerprints removed**: every saved server's token is deleted before the app shows anything; revocation on the
  servers is best effort (unreachable servers keep the session row, which nobody holds any more).
- **Clock tampering**: moving the clock back counts as "away too long" (D5). Moving it forward only locks sooner.
- No secrets in `preferences.json` (two booleans and the theme). No new permission requested at runtime.

## 7. Failure cases
| Case | Behaviour |
| --- | --- |
| Session used years later (backend) | Valid; `last_used_at` touched at most hourly |
| Session that had expired before migration 0004 | Still 401; the app deletes the token (existing rule) |
| Logout or Remove with the server unreachable | Token deleted on the phone; the server row stays valid but nobody holds the token (Later: purge, sign out all devices) |
| Old `.env` still sets `SESSION_IDLE_DAYS` | Ignored |
| Lock on, cold start | Lock screen, prompt at once; success opens where the app would normally open |
| Prompt cancelled (Back or Cancel) | Stays locked with "Unlock"; no automatic re-prompt until the app returns from the background |
| Too many fingerprint tries | Android offers the PIN itself; if the prompt still ends in `lockout`, L2 and the Unlock button |
| App away 30 s | No prompt; the cover disappears |
| App away 61 s, or clock moved back | Locked, prompt at once |
| Process killed in the background | Cold start: locked |
| A bottom sheet or Alert open when the app went away | The lock `Modal` covers it; after unlock it is still there |
| Fingerprints removed in phone settings, app returns within 60 s | Quiet check finds `noFingerprint`: every server signed out, lock off, Login with L6 |
| Screen lock removed (fingerprints go with it) | Same, `noScreenLock` |
| Availability call throws | Treated as `unknown`: prompt as usual; Settings shows S8 when the lock is off |
| Turning the switch on, prompt cancelled | Switch stays off, no message |
| Phone without a fingerprint | Switch disabled with S6 or S7; no offer after login |
| Offer shown, "Not now" | Never offered again on this phone; Settings switch still works |
| Login on a second server | No offer (already offered or already on) |
| Writing `preferences.json` fails | Choice applies until the app closes; S10 in Settings |
| Restored backup on a new phone | Lock on, no tokens: prompt (fingerprint set up) or the "removed" path with nothing to sign out |
| Back button on the lock screen | The app goes to the background; nothing behind the lock reacts |
| `FLAG_SECURE` call fails | Dev warning; the cover still hides the screen on return; the thumbnail may show the last screen |

## 8. Test plan headings

### 8.1 Backend (`smart-home-api/tests/`)
1. `test_sessions.py`: valid after 10 years of fake-clock time with and without use; touch throttle writes only
   `last_used_at` and leaves `expires_at` null; revoked, inactive user, no membership and deleted user still 401 with
   the same body; a row with a past `expires_at` (pre-migration) is 401; a row with a future `expires_at` is valid
   until that time. The idle, cap and clamp tests are deleted.
2. `test_auth_service.py`: `new_session` gives `expires_at is None`.
3. `tests/api/test_auth_api.py`: register and login return `"expires_at": null`; key set unchanged.
4. `test_health.py` / settings test: the two variables are gone from `Settings` and `.env.example`; setting them in
   the environment does not fail start-up.
5. `test_migrations.py` (0004): fresh head has `sessions.expires_at` nullable, FK `ON DELETE CASCADE`, unique and
   index names as in 0001; data upgrade from 0003 with a valid, an expired and a revoked session: only the valid one
   becomes NULL; downgrade fills NULLs with now + 30 days and restores NOT NULL; upgrade again works;
   `compare_metadata` is empty; deleting a user still cascades to sessions after the upgrade.
6. Acceptance: a token created, then the clock moved past 180 days, still works on `/me`; logout, account deletion
   and member deletion still end it.

### 8.2 Mobile unit and component (Jest)
1. `preferencesStorage`: old file without `appLock` reads defaults and keeps the theme; bad `appLock` keeps the
   theme; bad theme keeps `appLock`; writes contain all fields; `setTheme` after `setAppLockEnabled` keeps both;
   queued writes happen in order; failure sets `saveFailed`.
2. `biometrics`: every availability mapping, including throws giving `unknown`; every `authenticateAsync` result
   mapping; options passed exactly (weak, fallback on, no `cancelLabel`).
3. `screenPrivacy`: calls with key `'app-lock'`; errors swallowed.
4. `appLockStore` (fake `Date.now`): `start(true)` locks and sets privacy; `unlock` success, cancel, lockout,
   unavailable-then-removed; `background` then `active` at 59 999 ms (no lock), 60 001 ms (lock + prompt), negative
   (lock); events ignored while `prompting`; trailing `active` without a recorded `background` does nothing; quiet
   check with `noFingerprint` runs `enrolmentLost`; `unknown` never does; `enable` success/cancel/unavailable;
   `disable` clears privacy; `enrolmentLost` waits for `storesReady`, signs out everywhere, turns the lock off.
5. `authStore.signOutEverywhere`: every saved server's keychain entry cleared before it resolves; state signed out
   with the notice; cache cleared; revoke only after `server-info` answers with the same id; never throws when
   servers are unreachable; server list unchanged.
6. `AppLockGate`: lock on at cold start renders `screen-app-lock` and **not** the navigator (no `RootNavigator`
   render, no `/me` request); auto prompt once; after success the navigator renders; resume lock shows the `Modal`
   over a still-mounted screen (its state kept); cover on `background`; Back calls `exitApp`.
7. `LockScreen`: both modes, error text, loading; no server names, addresses, user names or home names even when the
   stores hold them.
8. `SettingsScreen`: section and texts; switch disabled with S5/S6/S7/S8 per availability; on → `enable` called, on
   only after success; cancel leaves it off; S9 on failure; off → `disable`; availability re-read on focus and on
   `active`; `fingerprint` icon renders.
9. `useAppLockOffer`: shown once after `requestOffer` with the exact texts; "Not now" persists `offered`; "Yes" calls
   `enable`; not shown when offered, when on, when unavailable, or after `openServer`; Login and Register request it
   only when `signIn` ended signed in.
10. `bootstrap`: preferences branch starts the lock with the stored value; `storesReady` resolves after the auth
    bootstrap; the existing order test still passes.
11. Fixtures: `expires_at: null`; `sessionEndedNotice` text.
12. Design rules (design 003, 6.2): LockScreen (locked, cover, with error) and Settings with the App lock section
    (available, unavailable, on) in both themes.

### 8.3 E2E (Maestro)
The fingerprint itself cannot be driven by Maestro. Strategy:
- **Main suite** (`e2e/*.yaml`, `config.yaml`) runs on an emulator **without a screen lock** (today's AVD). The lock
  is never on there and the offer never appears. To keep the suite green on an emulator that does have a
  fingerprint, `subflows/dismiss-app-lock-offer.yaml` (`runFlow` with `when: visible: 'Unlock Smart Home with your
  fingerprint\?'`, then tap "Not now") is called at the end of `subflows/sign-in.yaml` and `subflows/register.yaml`
  and after the register steps of flows that do not use those subflows.
- New **`app-lock-unavailable.yaml`** (main suite, after `theme-and-tabs`): sign in, Settings: "App lock" section,
  `switch-app-lock` not enabled, `app-lock-unavailable` shows S6.
- New **`e2e/applock/app-lock.yaml`**, outside the top-level glob, run on its own
  (`maestro test e2e/applock/app-lock.yaml --device emulator-5554`) on an AVD with API 30+ prepared once:
  `adb -s emulator-5554 shell locksettings set-pin 1111`, then Settings > Security > Fingerprint, touching the sensor
  with `adb -s emulator-5554 emu finger touch 1` until enrolled. Steps:
  1. `launch-clean`, `use-server`, register a new user: the offer alert O1 shows; tap "Yes"; on the system prompt tap
     "Use PIN", `inputText: '1111'`, `pressKey: Enter`; Home shows; Settings `switch-app-lock` is on.
  2. `stopApp`, `launchApp`: `screen-app-lock` visible; `assertNotVisible` the Home marker and
     `Connected . http://localhost:8000`; PIN path again; Home.
  3. `pressKey: Home`, `launchApp: { stopApp: false }` within a few seconds: Home, no `screen-app-lock`.
  4. `pressKey: Home`, wait 65 s (`extendedWaitUntil` on a never-present text with `optional: true`,
     `timeout: 65000`), `launchApp: { stopApp: false }`: `screen-app-lock`; press Back on the system prompt:
     `button-unlock` visible; tap it; PIN; Home.
  5. Settings: turn `switch-app-lock` off; `stopApp`, `launchApp`: Home without a lock (the flow always ends with
     the lock off so later runs of the main suite are unaffected).
- **Manual** (X14): the fingerprint path (`adb -s emulator-5554 emu finger touch 1` while the prompt shows, and a
  real finger on the phone); the recent-apps thumbnail is blank with the lock on (also with a bottom sheet open);
  screenshots are blocked while on and allowed after turning off; removing the fingerprint (phone settings) or the
  screen lock (`adb shell locksettings clear --old 1111`) while the lock is on gives Login with L6 on every saved
  server; the offer is not shown on the phone without a fingerprint.
- Card selectors on Home are replaced by the Settings route (design 003 section 15).

---

## 9. Later (noticed, not built now)
- "Sign out all devices" and a signed-in devices list (uses `last_used_at` and `user_agent`); periodic purge of
  revoked session rows. Matters more now that sessions never expire.
- Keychain biometric binding of tokens (ADR 0015 option 2), which would also react to new fingerprints.
- Queueing deep links and notification taps received while the resume lock is up (with push notifications).
- iOS: Face ID text in the plugin options, `enableAppSwitcherProtectionAsync` instead of `FLAG_SECURE`.
- A server-side admin command instead of the README SQL recipe for a lost phone.

---

## 10. Task list (developer: one task at a time, in order)
Standard checks at the end of each task:
- Backend: `ruff check . && mypy app && pytest -q`.
- Mobile: `npx tsc --noEmit && npx eslint . && npx prettier --check . && npx jest`.
Only X4 changes native code and needs the rebuild; every other mobile task reaches the dev client through Metro.

### Backend
**X1. Sessions never expire (migration, model, rule, settings)**
- Files: `alembic/versions/0004_sessions_never_expire.py` (new, 3.3), `app/models/session.py`,
  `app/services/auth_service.py`, `app/core/config.py`, `app/schemas/auth.py`, `tests/test_sessions.py`,
  `tests/test_auth_service.py`, `tests/api/test_auth_api.py`, `tests/test_migrations.py`, `tests/test_health.py`
  (and any test that sets `session_idle_days` / `session_max_days`).
- Done when: 8.1 items 1 to 6 pass; `grep -rn "session_idle_days\|session_max_days\|SESSION_IDLE\|SESSION_MAX" app tests`
  finds nothing; `alembic upgrade head` then `alembic downgrade 0003_multiple_owners` then `upgrade head` work on a
  fresh file and on a **copy** of the real database (report the logged counts); checks green.

**X2. Backend README and `.env.example`**
- Files: `smart-home-api/README.md` (settings table, "Sign-ins", "Lost phone" recipe, "Upgrading to 0004" backup
  steps), `.env.example`.
- Done when the README matches `Settings` field by field (developer lists them) and checks are green.

### Mobile, JavaScript only (before the rebuild)
**V20. Home without "Your home"** (design 003 section 15, requirement 003 section 6b)
- Done as listed there.

**X3. API type and sign-in-ended text**
- Files: `src/api/types.ts`, `src/server/messages.ts`, every test fixture with `expires_at`, tests asserting the
  notice text.
- Done when 8.2 item 11 passes and checks are green.

### Mobile, native
**X4. Add expo-local-authentication and expo-screen-capture; rebuild**
- Files: `package.json`, `package-lock.json`, `app.config.ts` (plugin entry; `android.blockedPermissions` only if
  needed, 4.1), `__mocks__/expo-local-authentication.js`, `__mocks__/expo-screen-capture.js` (new),
  `smart-home-mobile-app/README.md` (rebuild note).
- Done when: versions match SDK 58 (`npx expo install --check` clean); `npx expo prebuild --platform android --clean`
  and `npx expo run:android` succeed on the emulator and the phone; the merged manifest has `USE_BIOMETRIC` and
  `USE_FINGERPRINT` and none of the blocked media permissions (report the `aapt`/manifest lines); the app opens
  unchanged (no lock yet); checks green.

### Mobile, JavaScript (after the rebuild)
**X5. Preferences record with `appLock`**
- Files: `src/preferences/preferencesStorage.ts` (new), delete `src/theme/themePreferenceStorage.ts`,
  `src/store/preferencesStore.ts`, `src/ui/messages.ts` (S10 text), tests (move and extend the theme storage tests).
- Done when 8.2 item 1 passes, the existing theme tests pass, and a phone with today's `preferences.json` keeps its
  theme (manual).

**X6. Biometrics and privacy helpers, strings**
- Files: `src/applock/biometrics.ts`, `src/applock/screenPrivacy.ts`, `src/applock/messages.ts` (4.11), tests.
- Done when 8.2 items 2 and 3 pass; no other file imports `expo-local-authentication` or `expo-screen-capture`
  (grep in the report).

**X7. `authStore.signOutEverywhere`**
- Files: `src/store/authStore.ts`, `__tests__/auth/authStore.test.ts`.
- Done when 8.2 item 5 passes and the existing authStore tests pass unchanged.

**X8. Lock state machine and bootstrap**
- Files: `src/applock/appLockStore.ts`, `src/store/bootstrap.ts` (`storesReady`, `start`), tests.
- Done when 8.2 items 4 and 10 pass.

**X9. Lock screen, gate and app shell**
- Files: `src/screens/LockScreen.tsx`, `src/applock/AppLockGate.tsx`, `src/App.tsx`, tests for 8.2 items 6 and 7,
  `__tests__/designRules/screens.test.tsx` (LockScreen states).
- Done when those pass and, manually on the emulator with the lock forced on in `preferences.json` (or after X10),
  cold start and resume behave as in 4.6.

**X10. Settings "App lock" section**
- Files: `scripts/build-icon-font.py` (+`fingerprint`), regenerated fonts and `src/theme/iconGlyphs.ts`,
  `src/screens/SettingsScreen.tsx`, `__tests__/screens/SettingsScreen.test.tsx`, design-rule states.
- Done when 8.2 items 8 and 12 pass and the icon script still reproduces the committed files with no diff on a
  second run.

**X11. One-time offer after login**
- Files: `src/applock/useAppLockOffer.ts`, `src/navigation/MainTabs.tsx`, `src/screens/LoginScreen.tsx`,
  `src/screens/RegisterScreen.tsx`, tests.
- Done when 8.2 item 9 passes.

**X12. Maestro flows and README**
- Files: `e2e/subflows/dismiss-app-lock-offer.yaml` (new), `e2e/subflows/sign-in.yaml`, `e2e/subflows/register.yaml`
  (and any flow that registers without the subflow), `e2e/app-lock-unavailable.yaml` (new), `e2e/applock/app-lock.yaml`
  (new), `e2e/config.yaml` (add `app-lock-unavailable` after `theme-and-tabs`), `smart-home-mobile-app/README.md`
  (emulator without screen lock for the main suite; preparing the app-lock AVD; the fingerprint command; selectors
  `switch-app-lock`, `screen-app-lock`, `button-unlock`, `app-lock-*`).
- Done when the whole main suite passes on `emulator-5554` (three test APIs as today) and `app-lock.yaml` passes on
  the prepared AVD; the main suite also passes once on the prepared AVD (offer dismissed by the subflow).

### Both projects
**X13. Clean-up without behaviour change**
- Remove dead code, unused exports, unused files, stale comments and obsolete doc references. Verify every candidate
  with a search before deleting; anything that would change behaviour is reported, not removed. Candidates noticed
  during design:
  - Mobile: `NavCard` and its tests, `size.navCardMin`, `Card`'s pressed style if only `NavCard` used it,
    `MEMBERS_CAPTION` / `ACCOUNT_CAPTION` / `MEMBERS_HINT` if unused after V20 (Settings has its own subtitles),
    `STACK_FONT_SCALE` and the card styles in `DashboardScreen` (V20 should already remove them); the header comment
    in `src/ui/messages.ts` ("message modules are unchanged", no longer true); the test title
    "ListRow (replaces ComingSoonCard)"; the `RootNavigator` test that asserts `DesignPreviewScreen` cannot be
    required (keep or drop, report); any remaining mention of `card-members` / `card-account` / design preview in
    `README.md`; unused message constants across `src/*/messages.ts`; mocks no longer used in `jest.setup.js` and
    `__mocks__/`; duplicate or overlapping tests in `__tests__/audit/` versus the per-module tests (merge only if
    identical in what they assert).
  - **Not removed** (would change behaviour for an install that has not started this version yet):
    `migrateLegacySession` and the legacy `smart-home.session` handling in `tokenStorage.ts`; the device components
    kept by design 003 14.4.
  - Backend: leftovers of the expiry code (helpers, comments mentioning idle or cap), the comment on
    `default_home_name`, unused imports or fixtures in `tests/` (`ruff check --select F401,F811,F841`), test helpers
    that only served the deleted expiry tests.
  - Optional tooling, not added to `package.json` or `pyproject.toml`: `npx --yes knip` for unused files and
    exports, report its findings before acting.
- Done when: the report lists each removal with the search that proved it unused, plus anything deliberately kept;
  `git diff --stat` shows only deletions and comment edits outside tests; backend and mobile checks green; the main
  Maestro suite still passes.

**X14. Full test run and manual checks**
- Run the backend checks, the mobile checks, the main Maestro suite and `app-lock.yaml`; then the manual checks in
  8.3 on the emulator and on the phone (fingerprint with `adb emu finger touch 1` and a real finger, recent-apps
  thumbnail blank with and without an open bottom sheet, screenshots blocked only while on, fingerprint removal and
  screen-lock removal give L6 on Login and every saved server needs a password again, no offer on a phone without a
  fingerprint, Settings explanations).
- Done when all automated runs are green and each manual check is reported with its result (screenshots where
  `FLAG_SECURE` allows).
