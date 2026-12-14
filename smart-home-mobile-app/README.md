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
the phone, and shows Login. The Dashboard shows the connected server and has a **Switch server**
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

### Day-to-day

```
npx expo start --dev-client
npx tsc --noEmit && npx eslint . && npx prettier --check . && npx jest
```

## End-to-end tests (Maestro, Android emulator)

Flows live in `e2e/` and run against a separate test API with a throwaway database. They create
their own accounts (unique `e2e.<timestamp>@example.com` emails), so they can be re-run against
the same DB. Only fake data is used (example.com emails, fake phone numbers).

| Flow                        | What it checks                                                                                                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `register.yaml`             | Register a new user and land on the Dashboard ("Welcome, E2E Tester").                                                                                                                                                       |
| `relaunch.yaml`             | Stop and reopen the app (state kept); it opens straight on the Dashboard.                                                                                                                                                    |
| `logout.yaml`               | Logout, confirm "Log out?", land on Sign in. (Old-token rejection is an API-level check for the tester.)                                                                                                                     |
| `login-wrong-password.yaml` | Wrong password shows "Email or password is incorrect".                                                                                                                                                                       |
| `register-duplicate.yaml`   | Registering a taken email shows "An account with this email already exists." under Email.                                                                                                                                    |
| `register-phone.yaml`       | India + 9 digits shows the India length error; switching to Singapore re-checks it; Singapore + 8 digits registers and lands on the Dashboard.                                                                               |
| `first-run-server.yaml`     | Clear app data; the server page shows first; register `localhost:8000`; Login shows the server; after a restart Login shows again, not the server page.                                                                      |
| `server-bad-address.yaml`   | `localhost:9` shows "Can't reach a server...", `localhost:8081` (Metro) shows "This address is not a Smart Home server.", `http://example.com` shows the https message; the server page stays; then the real test API works. |
| `switch-server.yaml`        | Needs a second test API on port 8002. Switch server, Back keeps the user signed in; register `localhost:8002` and a user there; switch back to the first server and sign in.                                                 |

| `members-promote.yaml` | Members test API on 8003. The owner opens Members, sees "You" and the roles, makes a member an owner ("Yes, make owner"); that person signs in and sees the Members card. |
| `members-delete.yaml` | Members test API on 8003. The owner deletes a member ("Yes, delete"); the row disappears, the member's token gets 401 (host-side check), and signing in as them gives "Email or password is incorrect". |
| `members-last-owner.yaml` | Members test API on 8003. The only owner sees "You're the only owner of this home..." on Account (no delete button) and the caption on Members (no step-down); the server answers 409 `last_owner` (host-side check). |
| `registration-toggle.yaml` | Members test API on 8003. The owner turns the Registration switch off; Create an account shows "Registration is closed on this server"; on again, the form shows. |
| `member-no-members.yaml` | Members test API on 8003. A member sees no Members card, sees Account with "Member" and Delete my account; the server answers 403 to every owner action from them (host-side check). |
| `account-delete-self.yaml` | Members test API on 8003. A member deletes their account: a wrong password shows "That password is incorrect.", the right one lands on Login with "Your account has been deleted.", and they cannot sign in again. |

Shared steps are in `e2e/subflows/` (`launch-clean`, `open-app`, `open-app-raw`, `register-server`, `try-address`, `register`, `fill-register`, `logout`, `use-server`, `sign-in`).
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
the Dashboard's Logout link and would take the flows' taps. Open the dev menu (tap the gear, or press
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

Flows match visible text and accessibility labels (for example `Create an account`,
`Country code, India +91`), the button test ids `button-create-account` and `button-sign-in`
(the screen titles use the same words, so text would be ambiguous), `button-register-my-server`,
`button-switch-server` and `button-change-server`, and the text-field test ids `input-name`,
`input-email`, `input-phone-optional`, `input-password`, `input-confirm-password` and
`input-server-address`. The user-management flows also use `card-members`, `card-account`,
`member-<user id>`, `member-role-<user id>`, `button-make-owner-<user id>`,
`button-step-down-<user id>`, `button-delete-account-<user id>`, `switch-registration`,
`button-delete-my-account`, `button-confirm-delete-account`, `button-go-to-members` and
`input-password`. The test id is derived from the
field label in `TextField`, and a button's from its title in `PrimaryButton`.
