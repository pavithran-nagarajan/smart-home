# 0006 Server address entered in the app, with https except on private networks

Date: 2026-12-13
Status: Accepted (confirmed by user 2026-12-13). The "One session at a time" decision is superseded by [0012](0012-one-sign-in-per-saved-server.md) (2026-12-16); the rest stands.
Requirement: [001 Registration, login and dashboard](../requirements/001-user-registration.md) (server setup, added 2026-12-13)
Replaces: the build-time `EXPO_PUBLIC_API_BASE_URL` rule from design 001 section 8 ("http only in development builds").

## Context
The app is now a product anyone installs, so it can have no built-in server address. The user types their server's address on first open, the app checks it, saves it, and uses it for every call. A user can save several servers and switch between them.

Home servers are reached in three ways:
- On the home Wi-Fi, by private IP and port (`192.168.1.20:8000`). There is usually no TLS certificate here.
- Over Tailscale (`100.x.y.z` or `name.tailnet.ts.net`). WireGuard already encrypts the traffic, even if the URL is `http://`.
- Over Cloudflare Tunnel or a domain with a certificate (`https://home.example.com`).

Android 9 and later block cleartext `http://` unless the app opts in. Expo debug builds (the dev client) already opt in; release builds do not. Android's network security config can list host names, but not IP ranges, so "allow http only on 192.168.x.x" cannot be written in the manifest.

React Native's built-in `URL` class does not implement getters such as `hostname`, so parsing must not rely on it.

The installed native modules include `react-native-keychain` but no AsyncStorage. Any new native module needs a new dev-client build.

## Decision
- **Address input.** The user may type a host, `host:port`, or a full URL, with an optional path. The app normalises it with a small hand-written parser (no `URL` class, no new dependency): trim, lower-case the scheme and host, drop a default port and trailing slashes, and reject user info, query and fragment.
- **Default scheme.** `http://` for private, loopback, link-local, Tailscale (100.64.0.0/10, `*.ts.net`) and `.local` hosts. `https://` for everything else.
- **Transport rule (same in every build).** `https://` is always allowed. `http://` is allowed only for the host kinds listed above. An `http://` address for a public host is refused with a clear message.
- **Release builds** need cleartext enabled for the whole app (manifest `usesCleartextTraffic`), because Android cannot express the IP-range rule. A small local Expo config plugin sets it, with no new npm dependency. The JavaScript rule above is what actually limits http to home networks. Debug dev builds need nothing new.
- **Check before saving.** "Register my server" calls `GET /api/v1/server-info` (no token). Only an answer with the Smart Home product marker, a supported API version and a `server_id` is accepted.
- **Storage.** The saved servers and the active server are one small JSON record in `react-native-keychain` (its own service name). This avoids a new native module. The session token stays in the keychain, now tagged with the `server_id` it was issued by.
- **One session at a time.** The app keeps a token only for the active server. Switching servers revokes the old session (best effort) and deletes the token, then opens the Login page for the chosen server. The client only attaches the token to requests for the server it was issued by.

## Consequences
- No build-time configuration: `EXPO_PUBLIC_API_BASE_URL`, `src/config.ts` and `.env.example` go away. One app build works for every household.
- On the home Wi-Fi, traffic to the server is not encrypted (password and token in clear on the LAN). This is accepted for home networks. The README recommends Tailscale or https, and the Dashboard shows the address so the user can see which kind they use.
- Release builds allow cleartext app-wide at the OS level. Every request goes through the one API client that enforces the rule, so this is acceptable. Later streaming (MediaMTX HLS) must use the same address rule.
- Switching servers always needs a sign-in, which matches the requirement. Keeping one token per server for instant switching is a later option.
- Keychain is slower than AsyncStorage and is wiped when the user clears app data or resets the device. Both are acceptable for a few hundred bytes read once at start-up.
- Scale-up path: if the saved data grows (per-server preferences, caches), add `@react-native-async-storage/async-storage` in a release that already needs a native rebuild, and keep only tokens in the keychain.
