# 001 Registration, login and dashboard
Date: 2026-12-12

Goal: A user can create an account, sign in, and land on a dashboard. This is the base every later feature builds on.

In scope:
- Registration page: name, email, phone (optional), password, confirm password.
- Login page: email and password.
- After login, open the Dashboard page. Stay signed in when the app is reopened.
- Logout.
- Dashboard shows a welcome line, the home's name, and placeholder cards for Cameras, Door sensors and Recent alerts ("Coming soon").

Out of scope (later stages):
- Cameras, Frigate, live video, sensors, alerts, push/email/SMS, password reset by email, multiple homes, iOS build.

Acceptance criteria:
- A new user can register and is signed in straight away.
- Registering with an email already in use shows a clear error.
- Wrong password shows "Email or password is incorrect" and nothing more specific.
- After closing and reopening the app, a signed-in user goes straight to the dashboard.
- Logout returns to the login page and the old token no longer works.
- Works on Android.
