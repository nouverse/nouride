/** What a server's answer says, read no further than it may be long: one without an end took the daemon's memory. */

import { formatBytes, LONGEST_MESSAGE, readAtMost } from "@nouride/shared";

/** Why a request was refused, or what a step of a login says: a working server never says more. */
const LONGEST_PAGE = 1024 * 1024;

/** An answer that is a message. */
export async function messageIn(response: Response): Promise<string> {
  const bytes = await readAtMost(response, LONGEST_MESSAGE);
  if (!bytes) throw new Error(`the answer is longer than ${formatBytes(LONGEST_MESSAGE)}, and was not read to its end`);
  return new TextDecoder().decode(bytes);
}

/** An answer that is only said or looked through: nothing where it could not be read, or goes on for too long. */
export async function pageIn(response: Response): Promise<string> {
  const bytes = await readAtMost(response, LONGEST_PAGE).catch(() => null);
  return bytes ? new TextDecoder().decode(bytes) : "";
}
