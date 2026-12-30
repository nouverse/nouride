/**
 * What a save that lands lets go of: only what it sent. A page stays usable while its save is on the way, and a draft
 * cleared whole on the answer dropped what was typed meanwhile, under "Saved".
 */

/** A draft without the fields that hold the same as `sent`. */
export function without<T extends object>(draft: Partial<T>, sent: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(draft).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(sent[key as keyof T]))) as Partial<T>;
}

/** One field's value as it is after the answer: nothing where it is still what was sent. */
export const unlessSent =
  <T,>(sent: T) =>
  (now: T): T | null =>
    now === sent ? null : now;
