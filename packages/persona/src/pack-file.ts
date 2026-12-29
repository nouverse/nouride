/**
 * A file of a pack, of the skills' pool or of the connectors' library, read as a load needs it: to a length, and never
 * waited for. An agent may write there itself where agents share the daemon's user, and a person does by hand, so any of
 * them may be a pipe, somebody else's, or as long as the disk. The reader says which by what it throws, and whoever goes
 * through many of them goes on with the next.
 */

import { readTextFileIfExists } from "@nouride/runtime";

/** More than any persona, memory or skill, and little enough to hold one of each agent's at once. */
const LONGEST = 16 * 1024 * 1024;

export function readPackFile(path: string): Promise<string | null> {
  return readTextFileIfExists(path, LONGEST);
}

export const whyUnread = (err: unknown): string => (err instanceof Error ? err.message : String(err));
