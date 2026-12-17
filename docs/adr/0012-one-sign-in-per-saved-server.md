# 0012 One sign-in per saved server, each in its own keychain entry

Date: 2026-12-16
Status: Proposed
Requirement: [001 Registration, login and dashboard](../requirements/001-user-registration.md) ("Stay signed in to every saved server" and "Remove a saved server", added 2026-12-16)
Design: [001/002 update: sign-ins per server and edit my details](../design/001-002-update-sign-ins-and-edit-details.md)
Supersedes in part: [0006 Server address entered in the app](0006-server-address-entered-in-app.md) (its "One session at a time" decision) and design 001 decision Q18.

## Context
Until now the app kept a token only for the active server (ADR 0006). Switching revoked the old session and showed
Login for the new server. The requirement now asks for the opposite: one sign-in per saved server, so switching
between servers needs no Login, Logout ends only the current server's sign-in, and removing a saved server forgets
its address and its token.

Facts that shape the decision:
- The token is stored with `react-native-keychain` 11.0.0. On Android each **service** name gets its own encrypted
  entry and its own Android Keystore key (the key alias is the service name, `CipherStorageBase.getDefaultAliasIfEmpty`).
  `resetGenericPassword({ service })` deletes both. `getAllGenericPasswordServices()` lists the service names.
- The saved-server list is already one JSON record in its own keychain service (`smart-home.servers`), capped at 20 servers.
- Today's token lives in service `smart-home.session` with the server id as the username. The developer's phone has
  one such entry and must stay signed in after the upgrade.
- No new native module may be added without a rebuild; AsyncStorage is not installed.

Options:
1. **One keychain entry per server**: service `smart-home.session.<server_id>`.
2. One keychain entry holding a JSON map `{ server_id: token }`.
3. Tokens inside the existing server-list record.

Option 3 mixes secrets with a list that is rewritten for cosmetic reasons (home-name cache, last used time), so a
bug there could lose every sign-in at once. Option 2 has the same "one corrupt write loses all sign-ins" risk, and
every token write rewrites every other token. Option 1 matches how the keychain is built: entries are independent,
a failure affects one server, and deleting a server deletes exactly its key material.

## Decision
- **Storage.** One entry per saved server: service `smart-home.session.<server_id>` (lower-case UUID), username
  `<server_id>` (checked on read, a mismatch counts as no token), password = the opaque token. Nothing else.
- **In memory.** The auth store still holds only the active server's token (`token`, `tokenServerId`). Other servers'
  tokens are read from the keychain only when the user opens that server, so at most one token sits in JS memory.
- **Opening a saved server** (switch, change, or choosing one after a removal):
  1. The server page has already checked the address answers with the expected `server_id`.
  2. If a token is stored for it, the app calls `GET /api/v1/me` on that address with that token (a "probe").
     - 200: the server becomes active and Home opens, seeded with the answer.
     - 401: the token is deleted, the server becomes active, and its Login page opens with a message saying the
       sign-in has ended.
     - No answer (network error, timeout, 5xx): the server becomes active and Home opens in its offline state, the
       same rule as app start (design 001 Q8: only a 401 sends a user to Login).
  3. No token: the server becomes active and its Login page opens.
- **Logout** revokes and deletes only the active server's token. A 401 on the active server does the same.
- **Removing a saved server**: best-effort revoke (for a non-active server, only after its address answers with the
  same `server_id`), then delete its keychain entry, then remove it from the list. Removing the active server leaves
  no active server, so the app shows the server page.
- **Tokens are never sent to another server.** The client attaches a token only when the token's server id equals the
  active server's id; the probe and the revoke of a non-active server use an explicit address only right after that
  address answered with the token's `server_id`.
- **Clean-up.** Whenever a server leaves the list (removed, or its address taken over by another server id) its
  entry is deleted at once. At start-up a best-effort sweep deletes any `smart-home.session.*` entry whose id is not
  in the list (covers a crash between two steps). The sweep never blocks start-up and ignores errors.
- **Migration of the existing token.** At start-up, after the server list is read: if the old `smart-home.session`
  entry exists, its username is a UUID of a saved server, and no new entry exists for that server, the token is
  copied to `smart-home.session.<id>` and the old entry is deleted only after the copy succeeded. Until then the old
  entry is still read as a fallback for that one server. An old entry for a server that is no longer saved is deleted.
  The signed-in user therefore stays signed in after the update, with no Login page.

## Consequences
- Switching between signed-in servers needs no Login, as the requirement asks. Each switch costs one `server-info`
  check and one `/me` probe on the target, which also gives Home fresh data straight away.
- Limits: at most 20 servers, so at most 20 token entries and 20 Keystore keys. The first token write for a server
  generates its Keystore key (tens to a few hundred milliseconds on hardware-backed keystores); later writes reuse it.
  A keychain read happens only at start-up and when opening a server.
- More live tokens sit on one phone. A lost phone now holds a sign-in for every saved home. Mitigations: Keystore
  encryption (unchanged), ~~30-day idle expiry on each server (ADR 0001)~~ (2026-12-17: sessions no longer expire,
  ADR 0014; the fingerprint app lock of ADR 0015 takes its place), revoke on remove, and an owner can delete a
  lost member's account. A "sign out all devices" screen and biometric unlock stay under Later and matter more now.
- "Clear app data" still wipes everything (servers and tokens), and the user starts at the server page. If Android
  backup ever restores the encrypted entries to another phone, the Keystore keys are not restored, reads fail, and
  each server simply shows Login (existing behaviour for failed reads).
- A session whose user was deleted cannot be told apart from an expired one: the server deletes sessions with the
  user and answers every bad token with the same 401 (design 001). The "sign-in has ended" message therefore names
  both reasons.
- Scale-up path: if the phone ever needs to hold per-server data beyond a token, move the non-secret parts to
  AsyncStorage in a release that already needs a native rebuild, and keep only tokens in the keychain.
