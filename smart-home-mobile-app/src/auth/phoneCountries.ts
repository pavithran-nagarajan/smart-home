// Mirrors smart-home-api app/core/phone.py (design 5.2 and 8, ADR 0004).
// The server is the authority; this table only drives the dropdown and client-side checks.
// To add a country, add one entry here and one in the server table.

export const PHONE_COUNTRIES = [
  { iso: 'IN', name: 'India', dialCode: '+91', digits: 10 },
  { iso: 'SG', name: 'Singapore', dialCode: '+65', digits: 8 },
] as const; // ordered by name

export type PhoneCountry = (typeof PHONE_COUNTRIES)[number];
export type PhoneCountryIso = PhoneCountry['iso'];

export const DEFAULT_PHONE_COUNTRY: PhoneCountryIso = 'IN';

export const PHONE_DIGITS_ONLY_MESSAGE = 'Use digits only, without the country code.';

export function getPhoneCountry(iso: PhoneCountryIso): PhoneCountry {
  const country = PHONE_COUNTRIES.find((c) => c.iso === iso);
  if (!country) throw new Error(`Unknown phone country: ${iso}`);
  return country;
}

/** Same wording as the server: "Enter a 10-digit ..." / "Enter an 8-digit ...". */
export function phoneLengthMessage(country: PhoneCountry): string {
  const article = String(country.digits).startsWith('8') ? 'an' : 'a';
  return `Enter ${article} ${country.digits}-digit phone number for ${country.name}.`;
}

/**
 * Split a stored E.164 phone into its country and digits. Null when the value is empty, has an
 * unknown dial code, or does not have exactly the country's number of ASCII digits.
 */
export function splitPhone(
  e164: string | null,
): { country: PhoneCountryIso; digits: string } | null {
  if (!e164) return null;
  for (const country of PHONE_COUNTRIES) {
    if (!e164.startsWith(country.dialCode)) continue;
    const digits = e164.slice(country.dialCode.length);
    if (/^[0-9]+$/.test(digits) && digits.length === country.digits) {
      return { country: country.iso, digits };
    }
  }
  return null;
}
