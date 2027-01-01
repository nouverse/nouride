/** What a server's answer says, read no further than it may be long: one without an end took the daemon's memory. */

import { readAtMost } from "@nouride/shared";

/** Why a request was refused, or what a step of a login says: a working server never says more. */
const LONGEST_PAGE = 1024 * 1024;

/** An answer that is only said or looked through: nothing where it could not be read, or goes on for too long. */
export async function pageIn(response: Response): Promise<string> {
  const bytes = await readAtMost(response, LONGEST_PAGE).catch(() => null);
  return bytes ? new TextDecoder().decode(bytes) : "";
}
