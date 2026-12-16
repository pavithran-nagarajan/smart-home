# 001 Registration, login and dashboard
Date: 2026-12-12

Goal: A user can create an account, sign in, and land on a dashboard. This is the base every later feature builds on.

Product model (added 2026-12-13): the app is a product anyone can download. Each household runs its own
local server and connects the app to it. There is no central server of ours: the app relies only on the
user's own server. (A license check against our server comes in a later stage.)

In scope:
- Server setup (added 2026-12-13):
  - The first time the app opens, the first screen asks for the server address, with a "Register my server" button.
  - "Register my server" checks the server's health endpoint. If the server is not reachable, or does not answer
    as a Smart Home server, show a clear error and stay on the page.
  - When the check passes, the app saves the server address on the device and uses it for every API call.
    It is kept when the app is closed and reopened, so the user enters it only once.
  - After the server is registered, the app goes to the Login page (with the link to Register).
  - A user can have more than one server. The main page (Dashboard) has a "Switch server" option. It opens the
    server page, where the user picks a saved server or registers a new one, and then the Login page for that server.
- Stay signed in to every saved server (added 2026-12-16, replaces "sign in again when switching"):
  - The app keeps a separate sign-in for each saved server. A user signed in to three servers can switch
    between them without signing in again.
  - Switching to a server with a working sign-in opens that server's Dashboard straight away.
  - If that sign-in has expired, or the account was deleted on that server, switching opens that server's
    Login page with a short message explaining why.
  - Logout signs out of the current server only; sign-ins to other saved servers are kept.
- Remove a saved server (added 2026-12-16):
  - The server page lets the user remove any saved server, after a plain-word confirmation.
  - Removing a server signs out of it (the server is told the session is finished, when it can be reached) and
    deletes its saved address and sign-in from the phone.
  - Removing the server currently in use returns to the server page.
- Registration page: name, email, phone (optional), password, confirm password.
- Phone is entered as two fields (changed 2026-12-13):
  - Country code: a dropdown with only two choices, in alphabetical order of country name: India (+91), then Singapore (+65).
  - Phone number: digits only, without the country code.
  - The allowed length depends on the selected country: India 10 digits, Singapore 8 digits.
- Login page: email and password.
- After login, open the Dashboard page. Stay signed in when the app is reopened.
- Logout.
- Dashboard shows a welcome line, which server the user is connected to, a "Switch server" option, and placeholder cards for Cameras, Door sensors and Recent alerts ("Coming soon").

- One server is one home (changed 2026-12-13): the server no longer keeps a homes table. Signing in to a
  server means signing in to that home. Household members belong to the server directly, not to a home record.

Out of scope (later stages):
- Cameras, Frigate, live video, sensors, alerts, push/email/SMS, password reset by email, iOS build.
- License check against our server.
- Any central server that manages users' servers.

Acceptance criteria:
- A new user can register and is signed in straight away.
- Registering with an email already in use shows a clear error.
- Phone stays optional: leaving the number blank registers without a phone.
- The country dropdown offers only India (+91) and Singapore (+65), in that order.
- A phone number of the wrong length for the selected country (not 10 digits for India, not 8 for Singapore), or with non-digits, shows a clear error on the phone field, and the server rejects it too.
- Wrong password shows "Email or password is incorrect" and nothing more specific.
- After closing and reopening the app, a signed-in user goes straight to the dashboard.
- Logout returns to the login page and the old token no longer works.
- On first open, the app shows the server address page before anything else.
- "Register my server" with an unreachable or wrong address shows a clear error; with a working server it saves
  the address and opens the Login page.
- After closing and reopening the app, the saved server is used without asking again.
- All API calls go to the saved server; the app has no built-in server address.
- From the Dashboard, "Switch server" leads to the server page. Choosing a saved server where the user is still
  signed in opens its Dashboard without signing in again; otherwise it opens the Login page for that server.
- With three saved servers all signed in, the user can switch A to B to C and back to A with no Login page.
- Logout on one server leaves the other saved servers signed in.
- A saved server can be removed from the server page after confirmation; its sign-in is ended and nothing about
  it stays on the phone.
- The server database has no homes table; users and their household roles are stored without a home link.
- Works on Android.
