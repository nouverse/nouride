/**
 * What a read that failed does to a page drawn from an earlier one: nothing. A restart, an update or a cut line fails
 * whichever read is on its way (an open page reads again on a timer, on focus and after an agent's turn), while what
 * was read before is still held. Drawn in its place, the error took the page away with what a person was writing in it.
 *
 * The daemon's own no (it is not there any more, not yours, not on this server) does take the page's place, and so does
 * an error where nothing was read yet.
 */

import { ApiError } from "./api.client";

/** Nothing answered, or a server that failed: no word on the thing asked for. */
function unanswered(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  const { status } = error;
  return status === 0 || status === 408 || status === 429 || (status >= 500 && status !== 501);
}

export const showsError = (read: { data: unknown; error: unknown }): boolean => Boolean(read.error) && (read.data === undefined || !unanswered(read.error));

/**
 * Whether what this read asks for is not known because it failed: what a page says in place of "nothing waits for you".
 * The daemon's own answer that a part is not on here, or not this person's to read, is no failure.
 */
export const couldNotRead = (read: { data: unknown; error: unknown }): boolean => read.data === undefined && Boolean(read.error) && unanswered(read.error);
