/**
 * Sizes and times, written the way a person reads them.
 *
 * One of each. `formatBytes` was written three times (the file picker, the update page, and the
 * approval card's `bytes()`), and `ago` twice with different answers (the box page said "never" and
 * fell back to a full date after a day; the access lists said "3 days ago"). Two places that should
 * agree are where they drift, so they are here, and `tests/format.test.ts` pins them.
 */

/** `1.2 MB`, `31.8 GB`. Bytes are only interesting to a person as a rough magnitude. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A length of time, to the unit that matters: "less than a minute", "5 min", "3 h", "2 days". */
export function howLong(ms: number): string {
  if (ms < MINUTE) return "less than a minute";
  // Each unit is judged once rounded: 59 min 40s is "1 h", not "60 min".
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(ms / HOUR);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(ms / DAY);
  return `${days} day${days === 1 ? "" : "s"}`;
}

/** How long something took, to the second while that says something: "under 1s", "23s", "1 min 14s", "2 h 5 min", "3 days". */
export function lasted(ms: number): string {
  if (ms < 1000) return "under 1s";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 === 0 ? `${minutes} min` : `${minutes} min ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return howLong(ms);
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

/** A number of things, the word in its number: "1 background job", "14 days". */
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** How long ago: "just now" under a minute, then "5 min ago", "3 days ago". */
export const ago = (at: number, now = Date.now()) => (now - at < MINUTE ? "just now" : `${howLong(now - at)} ago`);

/** How long until: "in 5 min"; a moment already past is "in less than a minute". */
export const inTime = (at: number, now = Date.now()) => `in ${howLong(Math.max(0, at - now))}`;
