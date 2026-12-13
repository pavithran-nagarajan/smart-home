# 0004 Phone sent and stored as one E.164 string, validated against a country allow-list

Date: 2026-12-13
Status: Accepted (confirmed by user 2026-12-13)
Requirement: [001 Registration, login and dashboard](../requirements/001-user-registration.md) (phone change of 2026-12-13)

## Context
The requirement now has the user enter the optional phone as two fields: a country-code dropdown (India +91, Singapore +65, in that order) and a digits-only number. The length depends on the country: India 10 digits, Singapore 8 digits. The server must reject wrong input too.

The backend is already built and committed. `RegisterIn.phone` is one optional string, checked against the generic E.164 pattern `^\+[1-9]\d{7,14}$`. `users.phone` is `String(20)`, created by migration `0001` (which must not be edited). `UserOut.phone` is one string or null, and the mobile types mirror that.

We could change the API in one of two ways:
1. **One field.** Keep `phone` as a single E.164 string (for example `+919876543210` or `+6581234567`). The app joins the dial code and the digits. The server splits the string on the allowed dial codes and checks the length for that country.
2. **Two fields.** Send `phone_country_code` and `phone_number` separately. Then either store them in two columns (needs a new migration) or join them on the server and store one string.

## Decision
Option 1. The request still has one `phone` field, and the response, the storage and the column stay as they are.

- The server keeps a fixed allow-list in code: `+91` with 10 digits (India), and `+65` with 8 digits (Singapore). A phone is valid only if it is `+`, then an allowed dial code, then exactly that country's number of ASCII digits, with nothing else.
- Every error is reported on the single `phone` key in `fields`. The messages say what is wrong: the country code is not allowed, the number has non-digits, or the number is the wrong length for that country.
- The app keeps the same allow-list in one TypeScript constant. Before sending, it builds `dialCode + digits`.
- No database change and no new Alembic migration.

## Consequences
- The request and response shapes do not change, so existing clients, tests and `UserOut` keep working. The only change in behaviour is that the server now rejects valid E.164 numbers from other countries.
- E.164 is the format SMS providers (Twilio, MSG91) expect, so the later alerts stage can use the stored value as it is.
- The allow-list blocks SMS to unexpected international destinations, which protects against SMS toll fraud.
- The allow-list exists in two places, Python and TypeScript. Tests on both sides pin the same table, and the server is the authority.
- To split a stored number back into country and digits (for a future edit-profile screen), match it against the allow-list prefixes. Neither `91` nor `65` is a prefix of the other, so this is unambiguous.
- Phone rows saved before this change (development databases only) may hold other country codes. They are not migrated. They are still returned as they are, and are only re-checked if the phone is edited later.
- To add a country, add one entry on each side. This needs no migration, because the column holds up to 20 characters and E.164 allows at most 16.
