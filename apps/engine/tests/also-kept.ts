/**
 * What a test file is held to beside `globalThis` (`globals-kept.ts`), registered by whoever knows of it: the
 * dashboard's helper adds the DOM's classes, which this folder's files have none of. A module of its own, so that
 * registering one starts no check where the suite's preload is not loaded.
 */

const checks: (() => string[])[] = [];

/** `left` is asked as a file ends, or as a run in one scope does: each thing not left as it was found, in words. */
export const alsoKept = (left: () => string[]): void => void checks.push(left);

export const othersLeft = (): string[] => checks.flatMap((left) => left());
