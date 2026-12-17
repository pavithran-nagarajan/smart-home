import { File, Paths } from 'expo-file-system';
import { z } from 'zod';

import type { ThemePreference } from '../theme/theme';

// The phone-level settings live in one small JSON file (ADR 0009, ADR 0015): the theme choice and
// the app-lock choice. No personal data and no secrets, so it is not in the keychain.
const FILE_NAME = 'preferences.json';
const TMP_NAME = 'preferences.json.tmp';

export interface AppLockPreference {
  enabled: boolean;
  /** The one-time offer after sign-in has been shown (or answered); never reset. */
  offered: boolean;
}

export interface Preferences {
  theme: ThemePreference;
  appLock: AppLockPreference;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'dark',
  appLock: { enabled: false, offered: false },
};

const themeSchema = z.enum(['dark', 'light', 'system']);
const appLockSchema = z.object({ enabled: z.boolean(), offered: z.boolean() });

function preferencesFile(): File {
  return new File(Paths.document, FILE_NAME);
}

function tmpFile(): File {
  return new File(Paths.document, TMP_NAME);
}

function warn(message: string, error?: unknown): void {
  if (__DEV__) console.warn(`[preferences] ${message}`, error ?? '');
}

/** The lock entry is present but unusable (also: not enabled-able to read). Fail closed. */
const DAMAGED_LOCK: AppLockPreference = { enabled: true, offered: true };

/** Parse one file's text. Returns null when it is not a valid version 1 record. */
function parse(text: string): Preferences | null {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null || (raw as { v?: unknown }).v !== 1) return null;
  const record = raw as { theme?: unknown; appLock?: unknown };
  const theme = themeSchema.safeParse(record.theme);
  const appLock = appLockSchema.safeParse(record.appLock);
  return {
    theme: theme.success ? theme.data : DEFAULT_PREFERENCES.theme,
    // A file from the theme-only version has no appLock key: lock off. A key that is there but
    // damaged keeps the lock ON (fail closed, design 004 / ADR 0015): the sign-in screen asks
    // for the fingerprint, and a phone that cannot authenticate is signed out by the normal rule.
    appLock: appLock.success
      ? appLock.data
      : record.appLock === undefined
        ? DEFAULT_PREFERENCES.appLock
        : DAMAGED_LOCK,
  };
}

async function tryRead(file: File): Promise<Preferences | null> {
  try {
    if (!file.exists) return null;
    return parse(await file.text());
  } catch (error) {
    warn(`could not read ${file.uri}`, error);
    return null;
  }
}

/**
 * Never throws. A missing file gives the defaults. If preferences.json is missing or unusable but
 * a finished temporary file exists (the app was killed between the write and the move), the
 * temporary file is used. A damaged field gives that field's default and keeps the other one,
 * except a damaged lock entry, which counts as the lock being ON.
 */
export async function readPreferences(): Promise<Preferences> {
  try {
    return (await tryRead(preferencesFile())) ?? (await tryRead(tmpFile())) ?? DEFAULT_PREFERENCES;
  } catch (error) {
    warn('could not read preferences; using the defaults', error);
    return DEFAULT_PREFERENCES;
  }
}

/**
 * Writes the whole record atomically: to preferences.json.tmp first, then moved over
 * preferences.json, so a kill mid-write never leaves a half-written preferences.json. Errors are
 * rethrown; the store shows them as "save failed".
 */
export async function writePreferences(preferences: Preferences): Promise<void> {
  const tmp = tmpFile();
  if (!tmp.exists) tmp.create();
  await tmp.write(JSON.stringify({ v: 1, theme: preferences.theme, appLock: preferences.appLock }));
  await tmp.move(preferencesFile(), { overwrite: true });
}
