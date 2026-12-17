# smart-home-mobile-app

React Native (Expo, TypeScript) app for the smart home CCTV system. It runs as an Expo dev client
(`expo-dev-client`), Android package id `com.smarthome.app`.

## Setup

```
npm install
```

There is no build-time configuration: the app has no built-in server address. On first open it shows
the server page ("Connect your Smart Home server"); type the address of your server and tap
**Register my server**. The app checks that the address answers as a Smart Home server, saves it on
the phone, and shows Login. The Home screen shows the connected server on a card with a **Switch**
link, and Login has a **Change server** link.

What to type: `192.168.1.20:8000` (LAN), a Tailscale name such as `homeserver.tailnet-abc.ts.net`,
or an `https://` URL. `http://` is accepted only for home-network and Tailscale addresses; every
other address needs `https://`. The saved servers live in the keychain, so no new native module is
needed. See `smart-home-api/README.md` ("Connecting the app") for the server side.

### Build and install the dev client (once, or after a native change)

```
npx expo run:android
```

JS-only changes (screens, components) reach the installed dev client through Metro and need no rebuild.

Fingerprint unlock (requirement 004) added two native packages, `expo-local-authentication` and
`expo-screen-capture`, so the dev client must be rebuilt once with them (an old dev client shows a
"native module not found" error as soon as the lock code runs). The `android/` folder is generated and
git-ignored, so regenerate it from the config:

```
npx expo prebuild --platform android --clean
npx expo run:android
```

The merged manifest must contain `USE_BIOMETRIC` and `USE_FINGERPRINT` and neither
`READ_EXTERNAL_STORAGE` nor `READ_MEDIA_IMAGES`: `app.config.ts` lists those two under
`android.blockedPermissions` because `expo-screen-capture` asks for them for a screenshot listener
the app never uses. `DETECT_SCREEN_CAPTURE` must stay: on Android 14+ the module registers its
screenshot observer when it loads, and without that permission the app fails to start.

### Day-to-day

```
npx expo start --dev-client
npx tsc --noEmit && npx eslint . && npx prettier --check . && npx jest
```

## Icon font

The app draws its icons from two small fonts in `assets/fonts/` (outline and filled
Material Symbols Rounded), made by a script from Google's variable font at a pinned commit of
`google/material-design-icons`. The generated files (the two `.ttf` files and
`src/theme/iconGlyphs.ts`) are committed, so building the app needs no Python. Run the script only
to add or change an icon (edit `ICON_NAMES` in `scripts/build-icon-font.py` first). Use a throwaway
virtual environment and a download folder outside the repository:

```
python -m venv <temp>/fontvenv
<temp>/fontvenv/Scripts/python -m pip install fonttools==4.69.1     # Windows; use bin/ on macOS and Linux
<temp>/fontvenv/Scripts/python -I scripts/build-icon-font.py --download-dir <temp>/icon-src
```

Running it again gives byte-identical files. An icon name that is not in Google's codepoints file
stops the script with a clear message. The Material Symbols licence (Apache 2.0) is in
`assets/fonts/LICENSE-material-symbols.txt`.

## End-to-end tests (Maestro, Android emulator)

Flows live in `e2e/` and run against a separate test API with a throwaway database. They create
their own accounts (unique `e2e.<timestamp>@example.com` emails), so they can be re-run against
the same DB. Only fake data is used (example.com emails, fake phone numbers).

| Flow                        | What it checks                                                                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `register.yaml`             | Register a new user and land on Home (the greeting "Good morning, E2E", or afternoon or evening).                                                                                                                                     |
| `relaunch.yaml`             | Stop and reopen the app (state kept); it opens straight on Home.                                                                                                                                                                      |
| `logout.yaml`               | Logout, confirm "Log out?", land on Sign in. (Old-token rejection is an API-level check for the tester.)                                                                                                                              |
| `login-wrong-password.yaml` | Wrong password shows "Email or password is incorrect".                                                                                                                                                                                |
| `register-duplicate.yaml`   | Registering a taken email shows "An account with this email already exists." under Email.                                                                                                                                             |
| `register-phone.yaml`       | India + 9 digits shows the India length error; switching to Singapore re-checks it; Singapore + 8 digits registers and lands on Home.                                                                                                 |
| `theme-and-tabs.yaml`       | Register, visit the Rooms, Automations and Settings tabs, choose Light, restart and see it is still chosen, switch back to Dark, return to Home.                                                                                      |
| `app-lock-unavailable.yaml` | The emulator without a screen lock: Settings shows the App lock section with the switch disabled and the reason, and no fingerprint offer appears after registering.                                                                  |
| `first-run-server.yaml`     | Clear app data; the server page shows first; register `localhost:8000`; Login shows the server; after a restart Login shows again, not the server page.                                                                               |
| `server-bad-address.yaml`   | `localhost:9` shows "Can't reach a server...", `localhost:8081` (Metro) shows "This address is not a Smart Home server.", `http://example.com` shows the https message; the server page stays; then the real test API works.          |
| `switch-server.yaml`        | Needs a second test API on port 8002. Switch server, Back keeps the user signed in; register `localhost:8002` and a user there; switch to the first server and back with no sign-in; Logout on one server leaves the other signed in. |
| `switch-three-servers.yaml` | Needs 8000, 8002 and the members API on 8003. Signed in on all three, switch 8000, 8002, 8003, 8000 from the saved list; each opens its Home, never Login.                                                                            |

| `members-promote.yaml` | Members test API on 8003. The owner opens Members, sees "You" and the roles, makes a member an owner ("Yes, make owner"); that person signs in and sees the Members row in Settings. |
| `members-delete.yaml` | Members test API on 8003. The owner deletes a member ("Yes, delete"); the row disappears, the member's token gets 401 (host-side check), and signing in as them gives "Email or password is incorrect". |
| `members-last-owner.yaml` | Members test API on 8003. The only owner sees "You're the only owner of this home..." on Account (no delete button) and the caption on Members (no step-down); the server answers 409 `last_owner` (host-side check). |
| `registration-toggle.yaml` | Members test API on 8003. The owner turns the Registration switch off; Create an account shows "Registration is closed on this server"; on again, the form shows. |
| `member-no-members.yaml` | Members test API on 8003. A member sees no Members row in Settings, sees Account with "Member" and Delete my account; the server answers 403 to every owner action from them (host-side check). |
| `account-delete-self.yaml` | Members test API on 8003. A member deletes their account: a wrong password shows "That password is incorrect.", the right one lands on Login with "Your account has been deleted.", and they cannot sign in again. |
| `session-ended.yaml` | Members test API on 8003 and a server on 8000. A member's sign-in ends (the owner deletes them on the server); switching back to 8003 shows Login with "Your sign-in to ... has ended". |
| `edit-details.yaml` | Members test API on 8003. A member edits name, phone (India length error, Singapore number, removed) and email (existing email, wrong password, right password) on Edit details, and signs in with the new email. |
| `rename-home.yaml` | Members test API on 8003. The owner renames the home (Account and the Home server card show it); a member sees it without a Rename button and the server answers 403 to their rename (host-side check); the name is reset. |
| `remove-server.yaml` | Needs 8000 and 8002. Remove a saved server from the Switch server page (confirm "Yes, remove"), then remove the active one, which returns to the server list; registering `localhost:8000` again opens Login. Runs last. |

`e2e/scripts/members-api.js` runs on the PC in three modes: `seed` (the fixed owner and fresh members; it also outputs `homeName`), `check` (host-side checks such as `token-rejected` and `rename-forbidden`) and `act` (arrange or reset server state: `ACTION: delete-member` with `OWNER_TOKEN` and `TARGET_ID`, `ACTION: set-home-name` with `OWNER_TOKEN` and `NAME`).

Shared steps are in `e2e/subflows/` (`launch-clean`, `open-app`, `open-app-raw`, `register-server`, `try-address`, `register`, `fill-register`, `logout`, `use-server`, `sign-in`, `open-members`, `open-account`, `dismiss-app-lock-offer`, `applock-enter-pin`). `sign-in` and `register` end by tapping "Not now" on the one-time fingerprint offer if it shows, so the main suite also passes on an emulator that has a fingerprint.

#### App lock flows

The main suite runs on an emulator **without a screen lock** (the lock is never on and the offer never shows); `app-lock-unavailable.yaml` checks that. The fingerprint itself cannot be driven by Maestro, so `e2e/applock/app-lock.yaml` (outside the top-level glob, run on its own) uses Android's PIN fallback on an emulator (API 30+) prepared once:

```
adb -s emulator-5554 shell locksettings set-pin 1111
# Settings > Security > Fingerprint, then touch the sensor until it is enrolled:
adb -s emulator-5554 emu finger touch 1
maestro test e2e/applock/app-lock.yaml --device emulator-5554
```

It registers a user, answers the offer with Yes (PIN `1111`), checks the cold-start lock screen shows no household data, that a quick switch away does not ask, that more than 65 seconds away does (Back keeps the app locked with an Unlock button), and ends with the lock off. To enter the fingerprint by hand instead, run `adb -s emulator-5554 emu finger touch 1` while the prompt shows. Selectors used: `switch-app-lock`, `screen-app-lock`, `button-unlock`, `app-lock-unavailable`, `app-lock-note`, `app-lock-cover`, `app-lock-error`. Remove the lock afterwards with `adb -s emulator-5554 shell locksettings clear --old 1111`.

The app now keeps one sign-in per saved server, and they persist between flows. A flow that needs a signed-out start uses `launch-clean` (it logs out of whichever server is active; other servers stay signed in) and `use-server` (it ends on Login for the given address, logging out of it first when its stored sign-in opened Home). Flows must not assume a server is signed out only because an earlier flow left it.
`e2e/config.yaml` runs the top-level flows in order.

### Which server address the app uses

The emulator cannot reach the PC as `localhost`. `adb reverse` maps a port on the emulator's
`localhost` to a port on the PC, so the address typed on the server page is simply
`localhost:8000`. Cleartext `http://` to `localhost` is allowed (a home-network address) and the
dev build permits it at the OS level.

On a fresh install the flows register `localhost:8000` on the server page themselves
(`subflows/register-server.yaml`, called from `open-app.yaml`); it does nothing when the server page
is not showing.

### Run the flows

Prerequisites: Android emulator running with the dev client installed, Java, and Maestro
(`C:\Users\<you>\.maestro\bin\maestro.bat`, not on PATH by default). Find the emulator serial with
`adb devices` (for example `emulator-5554`). Always pass `--device` / `-s` so a physical phone is not touched.

One-time device setup: turn off the dev client's floating **Tools** (gear) button, which sits on top of
the Home screen's Logout button and would take the flows' taps. Open the dev menu (tap the gear, or press
`m` in the Metro terminal), then switch **Tools button** off. The setting is kept until you switch it
back on; the dev menu still opens by shaking the device or pressing `m` in Metro.

A physical phone works too (pass its serial instead), but the flows sign in and out of the app, and
some phones (OnePlus/ColorOS) ask you to approve installing Maestro's helper apps on screen.

`first-run-server`, `server-bad-address` and `switch-server` start with Maestro's `clearState`
(clear app data). Run them on the **emulator only**: some physical phones (OnePlus/ColorOS)
refuse to let adb clear an app's data, and the flows would also wipe the saved servers.

1. Start a test API on port 8001 with its own temporary database, so test accounts never reach
   your dev database (PowerShell, from `smart-home-api/`; stage 1 needs no secrets):
   ```
   $env:DATABASE_URL = "sqlite+aiosqlite:///$env:TEMP/e2e.db"
   $env:AUTH_RATE_LIMIT_PER_MINUTE = "1000"   # the flows make many auth calls from one IP
   .venv\Scripts\alembic upgrade head
   .venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8001
   ```
   The API must include `GET /api/v1/server-info` and the one-home model (backend T26 to T28).
   For `switch-server.yaml` also start a second test API on port 8002 with its own database:
   ```
   $env:DATABASE_URL = "sqlite+aiosqlite:///$env:TEMP/e2e2.db"
   $env:AUTH_RATE_LIMIT_PER_MINUTE = "1000"
   .venv\Scripts\alembic upgrade head
   .venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8002
   ```
   (Use a second terminal, so each one keeps its own `DATABASE_URL`.)
2. Map the ports on the emulator:
   ```
   adb -s emulator-5554 reverse tcp:8000 tcp:8001   # app -> test API
   adb -s emulator-5554 reverse tcp:8002 tcp:8002   # app -> second test API (switch-server)
   adb -s emulator-5554 reverse tcp:8081 tcp:8081   # dev client -> Metro
   ```
3. Start Metro:
   ```
   npx expo start --dev-client
   ```
4. Run the flows:
   ```
   maestro test e2e/ --device emulator-5554
   maestro test e2e/register.yaml --device emulator-5554    # a single flow
   ```

Each flow opens the dev client onto Metro with the deep link
`exp+smart-home-mobile-app://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081`
closes the dev menu or its onboarding popup if either shows, registers `localhost:8000` if the server
page shows, and logs out if the app is signed in. Flows 1 to 6 log out instead of clearing app data
because some phones refuse to let adb clear it.
First runs wait for the bundle (up to 2 minutes).

### Members test API (user-management flows)

The six user-management flows need an owner they control, so they run against a **members test
API on port 8003** whose database is created **fresh before each test session** (PowerShell, from
`smart-home-api/`; a fourth terminal next to the 8001 and 8002 ones):

```
Remove-Item $env:TEMP\e2e-members.db* -ErrorAction SilentlyContinue
$env:DATABASE_URL = "sqlite+aiosqlite:///$env:TEMP/e2e-members.db"
$env:AUTH_RATE_LIMIT_PER_MINUTE = "1000"
.venv\Scripts\alembic upgrade head
.venv\Scripts\uvicorn app.main:app --host 127.0.0.1 --port 8003
```

Do not set `REGISTRATION_ENABLED=false` there (the flows turn registration off and on from the
app). Map the port on the device: `adb -s emulator-5554 reverse tcp:8003 tcp:8003`.

Each of these flows:

1. signs out through the UI (`subflows/launch-clean.yaml`),
2. switches the app to `localhost:8003` (`subflows/use-server.yaml`, only if that server is not
   already showing),
3. seeds accounts with `e2e/scripts/members-api.js`, which Maestro runs **on the PC** (`runScript`,
   host-side `http` calls to `http://localhost:8003`). The seed makes sure the fixed owner
   `e2e.owner@example.com` exists and is the **only** owner (it registers it on a fresh database;
   other `e2e.` owners delete themselves and other `e2e.` members are deleted), turns registration
   on, and creates fresh `e2e.m.<timestamp>.<n>@example.com` members. It puts ids, emails and
   tokens into `output`. If the fixed owner is not an owner it fails with "Recreate the members
   test database (see README)": stop the API and run the `Remove-Item` line above.

No flow clears app data, so these flows also run on a physical phone (pass its serial with
`--device`; `adb -s <serial> reverse tcp:8003 tcp:8003` works the same). The six flows can be
re-run without recreating the database: the seed tidies up the previous run. Alert buttons are
matched case-insensitively (`(?i)yes, make owner`) because Android may show them in capitals.

### Selectors

Flows match visible text and accessibility labels (for example `Create an account`, the Home
greeting `Good (morning|afternoon|evening).*`, `Connected . http://localhost:8000` for the server
card (the `.` stands for the `·` separator),
`Country code, India +91`), the button test ids `button-create-account` and `button-sign-in`
(the screen titles use the same words, so text would be ambiguous), `button-register-my-server`,
`button-switch-server` and `button-change-server`, the tab ids `tab-home`, `tab-rooms`, `tab-automations` and
`tab-settings`, the theme radios `theme-option-dark`, `theme-option-light` and
`theme-option-system`, `button-logout`, `server-card`, and the text-field test ids `input-name`,
`input-email`, `input-phone-optional`, `input-password`, `input-confirm-password` and
`input-server-address`. The user-management flows also use `settings-members`, `settings-account`
(the subflows `open-members` and `open-account` go through the Settings tab; Back from either lands on
Settings, so a flow that expects Home taps `tab-home` first),
`member-<user id>`, `member-role-<user id>`, `button-make-owner-<user id>`,
`button-step-down-<user id>`, `button-delete-account-<user id>`, `switch-registration`,
`button-delete-my-account`, `button-confirm-delete-account`, `button-go-to-members` and
`input-password`. The test id is derived from the
field label in `TextField`, and a button's from its title in `PrimaryButton`.
