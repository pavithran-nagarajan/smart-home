import {
  DEFAULT_PHONE_COUNTRY,
  getPhoneCountry,
  PHONE_COUNTRIES,
} from '../../src/auth/phoneCountries';
import {
  loginSchema,
  registerSchema,
  toLoginRequest,
  toRegisterRequest,
} from '../../src/auth/validation';

const VALID = {
  name: 'Asha Rao',
  email: 'asha@example.com',
  phoneCountry: 'IN' as const,
  phoneNumber: '',
  password: 'correct horse',
  confirmPassword: 'correct horse',
};

function errors(input: unknown, schema: typeof registerSchema | typeof loginSchema) {
  const result = schema.safeParse(input);
  if (result.success) return {};
  const out: Record<string, string> = {};
  for (const issue of result.error.issues) out[String(issue.path[0])] ??= issue.message;
  return out;
}

describe('loginSchema', () => {
  it('accepts a valid login', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });

  it('rejects a bad email and an empty password', () => {
    expect(errors({ email: 'nope', password: '' }, loginSchema)).toEqual({
      email: 'Enter a valid email address.',
      password: 'Enter your password.',
    });
  });

  it('rejects an empty email', () => {
    expect(errors({ email: '  ', password: 'x' }, loginSchema).email).toBe(
      'Enter your email address.',
    );
  });

  it('rejects a password over 128 characters', () => {
    expect(errors({ email: 'a@b.co', password: 'x'.repeat(129) }, loginSchema).password).toMatch(
      /128/,
    );
  });
});

describe('registerSchema', () => {
  it('accepts a valid registration with no phone', () => {
    expect(registerSchema.safeParse(VALID).success).toBe(true);
  });

  it('requires a name and caps it at 100 characters', () => {
    expect(errors({ ...VALID, name: '   ' }, registerSchema).name).toBe('Enter your name.');
    expect(errors({ ...VALID, name: 'x'.repeat(101) }, registerSchema).name).toMatch(/100/);
    expect(registerSchema.safeParse({ ...VALID, name: 'x'.repeat(100) }).success).toBe(true);
  });

  it('validates the email format and 254 character cap', () => {
    expect(errors({ ...VALID, email: 'asha@' }, registerSchema).email).toBe(
      'Enter a valid email address.',
    );
    const long = `${'a'.repeat(250)}@example.com`;
    expect(errors({ ...VALID, email: long }, registerSchema).email).toMatch(/254/);
  });

  it('enforces password length 8 to 128', () => {
    const short = { ...VALID, password: 'short', confirmPassword: 'short' };
    expect(errors(short, registerSchema).password).toMatch(/at least 8/);
    const longPw = 'x'.repeat(129);
    expect(
      errors({ ...VALID, password: longPw, confirmPassword: longPw }, registerSchema).password,
    ).toMatch(/128/);
    const ok = 'x'.repeat(128);
    expect(registerSchema.safeParse({ ...VALID, password: ok, confirmPassword: ok }).success).toBe(
      true,
    );
  });

  it('rejects a password equal to the email, ignoring case', () => {
    const pw = 'ASHA@example.com';
    expect(errors({ ...VALID, password: pw, confirmPassword: pw }, registerSchema).password).toBe(
      'Password must not be the same as your email.',
    );
  });

  it('blocks a confirm-password mismatch', () => {
    expect(errors({ ...VALID, confirmPassword: 'different one' }, registerSchema)).toEqual({
      confirmPassword: 'Passwords do not match',
    });
  });

  it('requires the confirm password to be filled', () => {
    expect(errors({ ...VALID, confirmPassword: '' }, registerSchema).confirmPassword).toBe(
      'Confirm your password.',
    );
  });

  it('treats a blank number as no phone, whatever the country', () => {
    for (const phoneCountry of ['IN', 'SG'] as const) {
      for (const phoneNumber of ['', '   ']) {
        expect(registerSchema.safeParse({ ...VALID, phoneCountry, phoneNumber }).success).toBe(
          true,
        );
      }
    }
  });

  it.each([
    ['IN', '9876543210'],
    ['IN', '0123456789'],
    ['IN', ' 9876543210 '],
    ['SG', '81234567'],
    ['SG', '01234567'],
  ] as const)('accepts %s number %p', (phoneCountry, phoneNumber) => {
    expect(registerSchema.safeParse({ ...VALID, phoneCountry, phoneNumber }).success).toBe(true);
  });

  it.each([
    ['IN', '987654321', 'Enter a 10-digit phone number for India.'],
    ['IN', '98765432101', 'Enter a 10-digit phone number for India.'],
    ['IN', '09876543210', 'Enter a 10-digit phone number for India.'],
    ['IN', '81234567', 'Enter a 10-digit phone number for India.'],
    ['SG', '8123456', 'Enter an 8-digit phone number for Singapore.'],
    ['SG', '812345678', 'Enter an 8-digit phone number for Singapore.'],
    ['SG', '9876543210', 'Enter an 8-digit phone number for Singapore.'],
  ] as const)('rejects %s number %p by length', (phoneCountry, phoneNumber, message) => {
    expect(errors({ ...VALID, phoneCountry, phoneNumber }, registerSchema)).toEqual({
      phoneNumber: message,
    });
  });

  it.each([
    '98765 43210',
    '98765-43210',
    '+919876543210',
    '(987)6543210',
    '98765abcde',
    '9876543.10',
  ])('rejects non-digits in %p', (phoneNumber) => {
    expect(errors({ ...VALID, phoneNumber }, registerSchema)).toEqual({
      phoneNumber: 'Use digits only, without the country code.',
    });
  });

  it('rejects non-ASCII digits', () => {
    const arabicIndic = '\u0669\u0668\u0667\u0666\u0665\u0664\u0663\u0662\u0661\u0660';
    expect(errors({ ...VALID, phoneNumber: arabicIndic }, registerSchema).phoneNumber).toBe(
      'Use digits only, without the country code.',
    );
  });
});

describe('PHONE_COUNTRIES', () => {
  it('is India then Singapore, sorted by name, with the right lengths', () => {
    expect(PHONE_COUNTRIES.map((c) => [c.iso, c.name, c.dialCode, c.digits])).toEqual([
      ['IN', 'India', '+91', 10],
      ['SG', 'Singapore', '+65', 8],
    ]);
    const names = PHONE_COUNTRIES.map((c) => c.name);
    expect(names).toEqual([...names].sort());
  });

  it('defaults to India and looks countries up by ISO code', () => {
    expect(DEFAULT_PHONE_COUNTRY).toBe('IN');
    expect(getPhoneCountry('SG').dialCode).toBe('+65');
  });
});

describe('request mappers', () => {
  it('omits an empty phone and the confirm password', () => {
    expect(toRegisterRequest({ ...VALID, name: ' Asha ', email: ' asha@example.com ' })).toEqual({
      name: 'Asha',
      email: 'asha@example.com',
      password: 'correct horse',
    });
  });

  it('joins the dial code and the digits', () => {
    expect(toRegisterRequest({ ...VALID, phoneNumber: ' 9876543210 ' }).phone).toBe(
      '+919876543210',
    );
    expect(toRegisterRequest({ ...VALID, phoneCountry: 'SG', phoneNumber: '81234567' }).phone).toBe(
      '+6581234567',
    );
  });

  it('leaves phone out for a blank number with any country', () => {
    const request = toRegisterRequest({ ...VALID, phoneCountry: 'SG', phoneNumber: '   ' });
    expect('phone' in request).toBe(false);
  });

  it('trims the login email but not the password', () => {
    expect(toLoginRequest({ email: ' a@b.co ', password: ' pw ' })).toEqual({
      email: 'a@b.co',
      password: ' pw ',
    });
  });
});
