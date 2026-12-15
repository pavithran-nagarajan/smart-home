import { GREETING_AFTERNOON, GREETING_EVENING, GREETING_MORNING } from '../ui/messages';

/**
 * The greeting for the phone's local time: 05:00 to 11:59 morning, 12:00 to 16:59 afternoon,
 * otherwise evening (design 003, Q6).
 */
export function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return GREETING_MORNING;
  if (hour >= 12 && hour < 17) return GREETING_AFTERNOON;
  return GREETING_EVENING;
}

/** First word of the user's name ("Asha Rao" gives "Asha"). */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? '';
}
