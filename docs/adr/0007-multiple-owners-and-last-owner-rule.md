# 0007 Several owners per home, and the "at least one owner" rule

Date: 2026-12-14
Status: Accepted (confirmed by user 2026-12-15)
Requirement: [002 User management](../requirements/002-user-management.md)
Design: [002 User management](../design/002-user-management.md)
Supersedes in part: [0005 One server is one home](0005-one-server-is-one-home.md). The "at most one owner" partial unique index (`ux_home_members_single_owner`) and the "retry once as member" registration logic are replaced. The rest of 0005 still applies.

## Context
Requirement 002 asks for:
- Two or more owners at the same time.
- An owner can make a member an owner, and can step down to member while another owner remains.
- An owner can delete a member's account and their own account, but never another owner's account, and never so that the home has no owner left.
- A member can delete their own account.
- Every rule is enforced by the server.

What is built (HEAD 8de8b9a):
- `home_members(user_id PK, role CHECK IN ('owner','member'), created_at)` with a partial unique index that allows one owner.
- Registration decides the role with "an owner row exists?" and relies on that index to settle two simultaneous first registrations (a savepoint, then one retry as member).
- SQLite in WAL mode through async SQLAlchemy (ADR 0002), which must stay portable to PostgreSQL.

The hard part is the invariant "at least one owner". It spans rows, so no CHECK or UNIQUE constraint can express it. Example race: owners A and B both press "Delete my account" at the same moment. Each request counts 2 owners and deletes its own row, and the home ends with none.
- On SQLite, a read followed by a write in a deferred transaction can act on a stale count. Writers are serialised, but the decision was taken before the write lock.
- On PostgreSQL (READ COMMITTED), a single `DELETE ... WHERE (SELECT count(*) ...) > 1` is not enough either. The two statements delete different rows, so neither blocks the other, and both subqueries see 2.

Options considered for the invariant:
1. A database trigger. It is dialect-specific SQL (SQLite and PostgreSQL triggers differ) and hides logic from the service layer. Rejected.
2. SERIALIZABLE isolation on PostgreSQL plus retries. SQLite has no equivalent, and it makes the code path differ by database. Rejected.
3. An in-process `asyncio.Lock`. It works for one process only, and it would silently break with a second API process or a worker. Rejected.
4. **A lock row in the database.** Every membership-changing transaction first runs `UPDATE server_settings SET members_version = members_version + 1 WHERE id = 1`, then re-reads what it needs, then decides and writes.
   - SQLite: the first write takes the database write lock (other writers wait up to `busy_timeout`). The pysqlite driver only opens the transaction at that first write, so every read after it sees the latest committed data.
   - PostgreSQL: the UPDATE takes a row lock on `server_settings.id = 1`. A second transaction waits on it until the first commits. Under READ COMMITTED each later statement takes a fresh snapshot, so it sees the first transaction's result.
   - The same SQLAlchemy code works on both. The one-row table already exists (ADR 0005).

Options for "delete an account":
1. Hard delete the `users` row. `home_members` and `sessions` go with it through `ON DELETE CASCADE`.
2. Soft delete (`is_active = false`, keep the row).
3. Delete only the `home_members` row (the account remains but can no longer sign in).

## Decision
- **Drop** `ux_home_members_single_owner` (migration 0003). Keep the role CHECK. Any number of owners is allowed.
- **Household lock.** `member_service.lock_household(db)` runs the `members_version` UPDATE above. It is the first write of every transaction that changes membership or roles, or that decides a role:
  - register
  - change role
  - delete a member
  - delete my account
  
  After the lock the service re-reads the caller's own row (their role may have changed since the auth check), the target's row and the owner count. Then it applies the rules and commits. All of these transactions take the same lock first, so they cannot deadlock.
- **One rule function.** `member_service.check_action(caller, target, action, owner_count)` holds the whole permission table. It decides what `GET /members` offers (`actions`), and it is called again under the lock to enforce every write. The app never computes permissions itself; it shows what the server offers.
- **Rules** (full table in design 002, section 5):
  - A member can do no owner action.
  - An owner can make a member an owner.
  - An owner can step themselves down to member when another owner exists.
  - An owner can delete a member's account.
  - Nobody can demote or delete another owner.
  - Anyone can delete their own account (password required), except the last owner.
- **Registration** also takes the lock and keeps the rule "owner if the home has no owner yet, otherwise member". Two simultaneous first registrations therefore still give exactly one owner, with no unique index and no retry.
- **Hard delete** of the `users` row (option 1). The requirement says "delete the account", and keeping personal data of someone who left is not needed. Sessions disappear through the cascade, so the person is signed out everywhere at once. Later tables that point at `users` must choose `ON DELETE CASCADE` or `SET NULL` on purpose.
- Owners being demoted or deleted only by themselves means an owner's role can only change through their own requests. The re-check under the lock still covers one owner using two phones at once.

## Consequences
- The invariant holds on SQLite and PostgreSQL with portable SQLAlchemy code. Tests run the races with `asyncio.gather` on SQLite. The PostgreSQL behaviour is argued here and gets checked when the database moves.
- All membership writes, and registrations, run one after another. That is irrelevant at household scale. Reads (including every authenticated request) are not blocked.
- A lock wait longer than `busy_timeout` (5 s) on SQLite fails the request with 503 "Server is busy, try again." It never fails half-done.
- The lock is in the database, not in process memory, so it keeps working with more than one API process or a worker. The in-memory rate limiter does not; that is noted in design 001.
- Hard delete cannot be undone. The app asks for confirmation in plain words, and self-delete needs the password. A deleted person's email is free again, so while registration is open they can create a new account, which joins as a member. The owner controls that with the registration switch ([ADR 0008](0008-registration-switch-stored-on-server.md)).
- Migration 0003's downgrade has to restore "at most one owner". It keeps the earliest-joined owner and makes the other owners members, with a logged warning.
- Scale-up path: on PostgreSQL the same lock row works unchanged. A multi-home hosted product would lock per home row instead.
