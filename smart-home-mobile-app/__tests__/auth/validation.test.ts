import {
  DEFAULT_PHONE_COUNTRY,
  getPhoneCountry,
  PHONE_COUNTRIES,
  splitPhone,
} from '../../src/auth/phoneCountries';
import {
  homeNameSchema,
  loginSchema,
  makeEditDetailsSchema,
  registerSchema,
  toLoginRequest,
  toRegisterRequest,
  toUpdateMeRequest,
  type EditDetailsFormValues,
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

describe('splitPhone', () => {
  it.each([
    ['+919876543210', { country: 'IN', digits: '9876543210' }],
    ['+6581234567', { country: 'SG', digits: '81234567' }],
  ])('splits %s', (value, expected) => {
    expect(splitPhone(value)).toEqual(expected);
  });

  it.each([
    ['null', null],
    ['an empty string', ''],
    ['an unknown dial code', '+441234567890'],
    ['no plus sign', '919876543210'],
    ['too few digits', '+91987654321'],
    ['too many digits', '+9198765432101'],
    ['non-digits', '+9198765432x0'],
    ['non-ASCII digits', '+91\u0669876543210'],
    ['only the dial code', '+91'],
  ])('returns null for %s', (_name, value) => {
    expect(splitPhone(value)).toBeNull();
  });
});

describe('makeEditDetailsSchema', () => {
  const schema = makeEditDetailsSchema('asha@example.com');
  const values = (over: Partial<EditDetailsFormValues> = {}): EditDetailsFormValues => ({
    name: 'Asha Rao',
    email: 'asha@example.com',
    phoneCountry: 'IN',
    phoneNumber: '',
    currentPassword: '',
    ...over,
  });
  const messages = (over: Partial<EditDetailsFormValues>) => {
    const result = schema.safeParse(values(over));
    return result.success
      ? {}
      : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
  };

  it('accepts unchanged details with no password and a blank phone', () => {
    expect(schema.safeParse(values()).success).toBe(true);
  });

  it('checks the name like register', () => {
    expect(messages({ name: '  ' })).toEqual({ name: 'Enter your name.' });
    expect(messages({ name: 'x'.repeat(101) })).toEqual({
      name: 'Name must be at most 100 characters.',
    });
  });

  it('checks the email like register', () => {
    expect(messages({ email: 'nope' }).email).toBe('Enter a valid email address.');
    expect(messages({ email: '' }).email).toBe('Enter your email address.');
  });

  it('checks the phone like register, and a blank number is valid', () => {
    expect(messages({ phoneNumber: '123' })).toEqual({
      phoneNumber: 'Enter a 10-digit phone number for India.',
    });
    expect(messages({ phoneCountry: 'SG', phoneNumber: '123' })).toEqual({
      phoneNumber: 'Enter an 8-digit phone number for Singapore.',
    });
    expect(messages({ phoneNumber: '98x6543210' })).toEqual({
      phoneNumber: 'Use digits only, without the country code.',
    });
    expect(messages({ phoneNumber: '   ' })).toEqual({});
  });

  it('asks for the password only when the email really changed', () => {
    expect(messages({ email: 'ASHA@example.com ' })).toEqual({});
    expect(messages({ email: 'new@example.com' })).toEqual({
      currentPassword: 'Enter your current password to change your email.',
    });
    expect(messages({ email: 'new@example.com', currentPassword: 'secret-pass' })).toEqual({});
  });

  it('rejects an email equal to the password, ignoring case', () => {
    expect(messages({ email: 'new@example.com', currentPassword: 'New@Example.com' })).toEqual({
      email: 'Your email must not be the same as your password.',
    });
  });
});

describe('toUpdateMeRequest', () => {
  const user = {
    id: 'u',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: '+919876543210' as string | null,
    created_at: 'x',
  };
  const base: EditDetailsFormValues = {
    name: 'Asha Rao',
    email: 'asha@example.com',
    phoneCountry: 'IN',
    phoneNumber: '9876543210',
    currentPassword: '',
  };

  it.each([
    ['nothing changed', {}, user, {}],
    ['name', { name: ' Asha R ' }, user, { name: 'Asha R' }],
    ['email only in another case', { email: 'ASHA@example.com' }, user, {}],
    [
      'email',
      { email: ' New@Example.com ', currentPassword: 'pw-pw-pw' },
      user,
      { email: 'new@example.com', current_password: 'pw-pw-pw' },
    ],
    ['phone number', { phoneNumber: '9123456789' }, user, { phone: '+919123456789' }],
    [
      'phone country',
      { phoneCountry: 'SG', phoneNumber: '81234567' },
      user,
      { phone: '+6581234567' },
    ],
    ['phone cleared', { phoneNumber: '' }, user, { phone: null }],
    ['phone blank spaces', { phoneNumber: '   ' }, user, { phone: null }],
    [
      'phone added',
      { phoneNumber: '9876543210' },
      { ...user, phone: null },
      { phone: '+919876543210' },
    ],
    ['no phone before or after', { phoneNumber: '' }, { ...user, phone: null }, {}],
    [
      'blank field with an unrecognised stored phone keeps it',
      { phoneNumber: '' },
      { ...user, phone: '+44123' },
      {},
    ],
    [
      'a new number replaces an unrecognised stored phone',
      { phoneNumber: '9876543210' },
      { ...user, phone: '+44123' },
      { phone: '+919876543210' },
    ],
    [
      'everything',
      { name: 'A', email: 'a@example.com', phoneNumber: '', currentPassword: 'pw-pw-pw' },
      user,
      { name: 'A', email: 'a@example.com', current_password: 'pw-pw-pw', phone: null },
    ],
  ] as const)('%s', (_name, over, current, expected) => {
    expect(toUpdateMeRequest({ ...base, ...over }, current)).toEqual(expected);
  });

  it('never sends current_password without an email change', () => {
    expect(toUpdateMeRequest({ ...base, name: 'B', currentPassword: 'left-over' }, user)).toEqual({
      name: 'B',
    });
  });
});

describe('homeNameSchema', () => {
  it('trims and accepts a normal name', () => {
    expect(homeNameSchema.parse({ name: '  Rao Family ' })).toEqual({ name: 'Rao Family' });
  });

  it('rejects blank and over 100 characters with the exact messages', () => {
    const blank = homeNameSchema.safeParse({ name: '   ' });
    expect(blank.success ? '' : blank.error.issues[0]?.message).toBe('Enter a name for your home.');
    const long = homeNameSchema.safeParse({ name: 'x'.repeat(101) });
    expect(long.success ? '' : long.error.issues[0]?.message).toBe(
      'Home name must be at most 100 characters.',
    );
    expect(homeNameSchema.safeParse({ name: 'x'.repeat(100) }).success).toBe(true);
  });
});
