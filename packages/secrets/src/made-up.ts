/**
 * A key by its look alone, where nothing says what it is: a program made it up, nearly all through. A name is made of
 * words, a model's with a version between them (`deepseek-v4.1-flash-1214`), so it is none.
 */

import { madeUp } from "./mask-forms.ts";

/** As long as the shortest key a program makes up, and what may be in one. */
const RUN = /[\w+~.-]{16,}/g;

/** Made up for long enough with nothing between, or nearly all through. With no digit it may be words run together. */
function isKeys(run: string): boolean {
  if (!/\d/.test(run)) return false;
  if ((run.match(/[A-Za-z\d]{16,}/g) ?? []).some(madeUp)) return true;
  const words = run.split(/[^A-Za-z\d]+/);
  const theirs = words.filter(madeUp);
  return theirs.some((word) => word.length >= 8) && theirs.join("").length >= words.join("").length * 0.75;
}

/** One in hex, or a commit, a hash or an id, with what it is called before it: `gnt_cde9677532964bfb9b81`. */
function isHex(run: string): boolean {
  const digits = run.split(/[_-]/).filter((word) => !/^[a-z]+$/i.test(word)).join("");
  return /^[\da-f]{16,}$/i.test(digits) && /[a-f]/i.test(digits);
}

/**
 * Whether a text has such a key in it. One in hex is as often an id, which lets nobody in, so it counts with `hex`
 * alone: where it is handed to somebody as a key is.
 */
export const holdsKey = (text: string, { hex }: { hex: boolean }): boolean => (text.match(RUN) ?? []).some((run) => (isHex(run) ? hex : isKeys(run)));
