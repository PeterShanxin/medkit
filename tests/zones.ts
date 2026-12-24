import { afterAll, beforeAll } from 'vitest';

/** No offset, two offsets of whole hours, an offset of 5:45, and the earliest date on Earth. */
export const zones = [
  'UTC',
  'Asia/Singapore',
  'America/Los_Angeles',
  'Asia/Kathmandu',
  'Pacific/Kiritimati',
] as const;

/** Node applies a changed TZ to every later date. */
export function useZone(zone: string) {
  process.env.TZ = zone;
}
/** Runs the tests of this block as on a device in `zone`. */
export function withZone(zone: string) {
  const before = process.env.TZ;
  beforeAll(() => useZone(zone));
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
}
