# 002 User management
Date: 2026-12-14

Goal: Owners manage the people in their home (roles, removal, who may register), with at least one owner always kept.

Builds on 001 (one server is one home; the first account on a server becomes its owner, later accounts become members).

In scope:
1. A home may have more than one owner.
2. An owner can delete their own account and the account of any member.
3. The last owner cannot delete their own account: a home always keeps at least one owner.
4. An owner cannot delete another owner's account.
5. An owner can change another user's role between owner and member.
6. Only owners can turn new-account registration on or off for their server.
7. User-friendly screens in the app:
   - Owners get a "Members" page from the Dashboard: everyone in the home with their name, email and role,
     their own entry marked "You", and the actions they are allowed to take on each person.
   - Owners see a "Registration" switch on that page, with a short explanation of what it does.
   - Every user gets an "Account" page from the Dashboard with their details and "Delete my account".
   - Destructive actions (delete an account, change a role) ask for confirmation in plain words before they happen.
   - Actions a user is not allowed to take are not offered, and when something is refused the reason is shown
     in plain words (for example "A home needs at least one owner.").

8. Edit my details (added 2026-12-16):
   - Every user can edit their own name, email and phone from the Account page.
   - Phone uses the same country dropdown and length rules as registration, and can be cleared.
   - Changing the email asks for the current password, because the email is used to sign in. An email already used
     by another account shows a clear error.
   - Owners can also rename the home from the Account page. Members see the home name but cannot change it.
   - The new details show straight away on the Account page and the Dashboard.

Out of scope (later stages):
- Inviting people, approving new members, per-member camera permissions.
- Changing the password; password reset.
- An audit log of member changes.

Acceptance criteria:
- A server can have two or more owners at the same time.
- An owner can make a member an owner, and the change shows on both people's apps.
- An owner can delete a member's account. The deleted person is signed out everywhere and cannot sign in again.
- An owner cannot delete another owner's account; the app does not offer it and the server refuses it.
- An owner can delete their own account only if another owner remains; otherwise the app explains why and the server refuses it.
- Deleting your own account asks for your password, signs you out and returns you to the Login page.
- When an owner turns registration off, "Create an account" on that server shows that registration is closed and the
  server refuses new accounts; existing users still sign in. Turning it back on allows registration again.
  The setting is kept when the server restarts.
- A member cannot see the Members page or the Registration switch, and the server refuses every owner-only action
  from a member, even if called directly.
- A user can change their own name, email and phone; the change shows straight away. A wrong-length phone, a
  blank name or an email already in use shows a clear error and nothing changes.
- Changing the email needs the current password; a wrong password changes nothing.
- An owner can rename the home; a member cannot, and the server refuses it.
- Every rule above is enforced by the server, not only hidden in the app.
- Works on Android.

Notes / decisions (interpretations of the request, 2026-12-14; change them if they are wrong):
- Rule 4 also covers roles: an owner cannot demote another owner to member, because a demoted owner could then be
  deleted. An owner can step down to member themselves, as long as another owner remains. So rule 5 in practice
  means: an owner can make a member an owner, and can make themselves a member.
- A member can also delete their own account (a person can always leave a home).
- An owner cannot change their own role while they are the last owner.
