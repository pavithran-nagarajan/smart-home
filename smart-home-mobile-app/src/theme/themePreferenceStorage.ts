import { File, Paths } from 'expo-file-system';
import { z } from 'zod';

import type { ThemePreference } from './theme';

// The theme choice lives in a small JSON file on the phone (ADR 0009): no personal data, so it
// is not in the keychain.
const FILE_NAME = 'preferences.json';
const DEFAULT_PREFERENCE: ThemePreference = 'dark';

const preferencesSchema = z.object({
  v: z.literal(1),
  theme: z.enum(['dark', 'light', 'system']),
});

function preferencesFile(): File {
  return new File(Paths.document, FILE_NAME);
}

function warn(message: string, error?: unknown): void {
  if (__DEV__) console.warn(`[theme] ${message}`, error ?? '');
}

/** Never throws: a missing, corrupt or unreadable file gives the default (dark). */
export async function readThemePreference(): Promise<ThemePreference> {
  try {
    const file = preferencesFile();
    if (!file.exists) return DEFAULT_PREFERENCE;
    const parsed = preferencesSchema.safeParse(JSON.parse(await file.text()));
    if (!parsed.success) {
      warn('preferences.json has the wrong shape; using dark');
      return DEFAULT_PREFERENCE;
    }
    return parsed.data.theme;
  } catch (error) {
    warn('could not read preferences.json; using dark', error);
    return DEFAULT_PREFERENCE;
  }
}

/** Errors are rethrown; the store shows them as "save failed". */
export async function writeThemePreference(preference: ThemePreference): Promise<void> {
  const file = preferencesFile();
  if (!file.exists) file.create();
  await file.write(JSON.stringify({ v: 1, theme: preference }));
}
