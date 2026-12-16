import { z } from 'zod';

import type { MeOut, RegisterIn, UpdateMeIn } from '../api/types';
import {
  getPhoneCountry,
  PHONE_COUNTRIES,
  PHONE_DIGITS_ONLY_MESSAGE,
  phoneLengthMessage,
  splitPhone,
  type PhoneCountryIso,
} from './phoneCountries';

// Mirrors smart-home-api app/schemas/auth.py (RegisterIn, LoginIn).
// Trimming and lower-casing of the email are done by the server too; the app sends trimmed values.

const ASCII_DIGITS = /^[0-9]+$/;
const MAX_EMAIL = 254;

const emailField = z
  .string()
  .trim()
  .min(1, 'Enter your email address.')
  .max(MAX_EMAIL, 'Email must be at most 254 characters.')
  .pipe(z.email('Enter a valid email address.'));

export const loginSchema = z.object({
  email: emailField,
  password: z
    .string()
    .min(1, 'Enter your password.')
    .max(128, 'Password must be at most 128 characters.'),
});

export const registerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Enter your name.')
      .max(100, 'Name must be at most 100 characters.'),
    email: emailField,
    // Optional. A blank number (empty or spaces) means no phone and the country is ignored.
    phoneCountry: z.enum(
      PHONE_COUNTRIES.map((c) => c.iso) as [PhoneCountryIso, ...PhoneCountryIso[]],
    ),
    phoneNumber: z.string(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.'),
    confirmPassword: z.string().min(1, 'Confirm your password.'),
  })
  .superRefine((value, ctx) => {
    const phoneNumber = value.phoneNumber.trim();
    if (phoneNumber !== '') {
      const country = getPhoneCountry(value.phoneCountry);
      if (!ASCII_DIGITS.test(phoneNumber)) {
        ctx.addIssue({ code: 'custom', path: ['phoneNumber'], message: PHONE_DIGITS_ONLY_MESSAGE });
      } else if (phoneNumber.length !== country.digits) {
        ctx.addIssue({
          code: 'custom',
          path: ['phoneNumber'],
          message: phoneLengthMessage(country),
        });
      }
    }
    if (value.password && value.password.toLowerCase() === value.email.trim().toLowerCase()) {
      ctx.addIssue({
        code: 'custom',
        path: ['password'],
        message: 'Password must not be the same as your email.',
      });
    }
    if (value.confirmPassword && value.password !== value.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Passwords do not match',
      });
    }
  });

export type LoginFormValues = z.infer<typeof loginSchema>;
export type RegisterFormValues = z.infer<typeof registerSchema>;

/** Form values to the request body: trimmed, empty phone omitted, no confirm password. */
export function toRegisterRequest(values: RegisterFormValues) {
  const digits = values.phoneNumber.trim();
  const phone = digits ? `${getPhoneCountry(values.phoneCountry).dialCode}${digits}` : null;
  const request: RegisterIn = {
    name: values.name.trim(),
    email: values.email.trim(),
    ...(phone ? { phone } : {}),
    password: values.password,
  };
  return request;
}

export function toLoginRequest(values: LoginFormValues) {
  return { email: values.email.trim(), password: values.password };
}

// ---- editing my details and the home name (design 001-002 update, 4.9 and 4.10) ----

const nameField = z
  .string()
  .trim()
  .min(1, 'Enter your name.')
  .max(100, 'Name must be at most 100 characters.');

export const CURRENT_PASSWORD_REQUIRED = 'Enter your current password to change your email.';
export const EMAIL_SAME_AS_PASSWORD = 'Your email must not be the same as your password.';

/** `originalEmail` is the stored email: the password is only asked for when the email differs. */
export function makeEditDetailsSchema(originalEmail: string) {
  return z
    .object({
      name: nameField,
      email: emailField,
      phoneCountry: z.enum(
        PHONE_COUNTRIES.map((c) => c.iso) as [PhoneCountryIso, ...PhoneCountryIso[]],
      ),
      phoneNumber: z.string(),
      currentPassword: z.string(),
    })
    .superRefine((value, ctx) => {
      const phoneNumber = value.phoneNumber.trim();
      if (phoneNumber !== '') {
        const country = getPhoneCountry(value.phoneCountry);
        if (!ASCII_DIGITS.test(phoneNumber)) {
          ctx.addIssue({
            code: 'custom',
            path: ['phoneNumber'],
            message: PHONE_DIGITS_ONLY_MESSAGE,
          });
        } else if (phoneNumber.length !== country.digits) {
          ctx.addIssue({
            code: 'custom',
            path: ['phoneNumber'],
            message: phoneLengthMessage(country),
          });
        }
      }
      const email = value.email.trim().toLowerCase();
      if (email !== originalEmail.trim().toLowerCase()) {
        if (value.currentPassword === '') {
          ctx.addIssue({
            code: 'custom',
            path: ['currentPassword'],
            message: CURRENT_PASSWORD_REQUIRED,
          });
        } else if (value.currentPassword.toLowerCase() === email) {
          ctx.addIssue({ code: 'custom', path: ['email'], message: EMAIL_SAME_AS_PASSWORD });
        }
      }
    });
}

export type EditDetailsFormValues = z.infer<ReturnType<typeof makeEditDetailsSchema>>;

export const homeNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a name for your home.')
    .max(100, 'Home name must be at most 100 characters.'),
});

/**
 * Form values to the PATCH /me body with only the changed fields. An empty object means there is
 * nothing to send. A blank phone removes a recognised stored phone, and is simply not sent when
 * the stored phone is not one the form can show (the old value stays).
 */
export function toUpdateMeRequest(
  values: EditDetailsFormValues,
  current: MeOut['user'],
): UpdateMeIn {
  const body: UpdateMeIn = {};
  const name = values.name.trim();
  if (name !== current.name) body.name = name;
  const email = values.email.trim().toLowerCase();
  if (email !== current.email.toLowerCase()) {
    body.email = email;
    body.current_password = values.currentPassword;
  }
  const digits = values.phoneNumber.trim();
  if (digits !== '') {
    const phone = `${getPhoneCountry(values.phoneCountry).dialCode}${digits}`;
    if (phone !== current.phone) body.phone = phone;
  } else if (current.phone !== null && splitPhone(current.phone) !== null) {
    body.phone = null;
  }
  return body;
}
