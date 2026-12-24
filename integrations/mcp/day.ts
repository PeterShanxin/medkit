import { z } from 'zod';
import { localDate } from '../../src/domain/model';

/** Refuses short names: BST is Bangladesh here, and Etc/GMT+8 is eight hours behind UTC. */
const zoneName = /^(UTC|(?!Etc\/)[A-Za-z]+\/[A-Za-z_/-]+)$/;
const isTimeZone = (value: string) => {
  if (!zoneName.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
/** MedKit stores no time zone, so the assistant says where the person is. */
export const dayInput = {
  timeZone: z
    .string()
    .max(100)
    .refine(isTimeZone, 'Use an IANA time zone, such as Asia/Singapore.')
    .optional()
    .describe(
      'The IANA time zone where the user is now, such as Asia/Singapore. It decides which date is today for expiry dates and plans. Always send it when you know it. Do not guess it.',
    ),
};

function dateIn(timeZone: string, now: Date) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: 'year' | 'month' | 'day') =>
    parts.find((item) => item.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Today where the person is, and a sentence that says which date the answer used. */
export function dayFor(timeZone: string | undefined, now = new Date()) {
  if (timeZone) {
    const today = dateIn(timeZone, now);
    return {
      today,
      note: `Expiry dates and plans use ${today}, today in ${timeZone}.`,
    };
  }
  const today = localDate(now);
  // A computer without a valid time zone setting has no name for its zone.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const place =
    zone && zone !== 'Etc/Unknown'
      ? `in ${zone}`
      : 'on the computer that runs MedKit';
  return {
    today,
    note: `Expiry dates and plans use ${today}, today ${place}, because no timeZone was sent. The user's own date can be a day earlier or later. Send timeZone to use it, or tell the user which date this answer uses.`,
  };
}
