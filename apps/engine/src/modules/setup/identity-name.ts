/**
 * An agent's name: what it is called in chats and in the dashboard. Kept in two places a change has to keep together:
 * `[agent] display_name` in its pack, which is what every list and header reads, and the `Name:` line of its
 * IDENTITY.md, which is where the agent itself reads what it is called.
 *
 * Not its id. The id is its folder, its user on the machine, its tag in a room and the key of everything stored for
 * it, and it does not change.
 */

import { join, readTextFileIfExists, writeTextFileAtomic } from "@nouride/runtime";
import { oneLine } from "@nouride/shared";

/** Longest a name may be: it is one line in a list of chats and the heading of its page. */
export const NAME_MAX = 60;

/** A name as typed, made one line; null when nothing is left or it is too long. */
export function cleanName(name: string): string | null {
  const line = oneLine(name);
  return line && line.length <= NAME_MAX ? line : null;
}

/** The `Name:` line, with what stands in front of the name kept as it was written. */
const NAME_LINE = /^([ \t]*(?:[-*+][ \t]*)?(?:\*\*|__)?name(?:\*\*|__)?[ \t]*:(?:\*\*|__)?).*$/im;

/**
 * IDENTITY.md with its name set: the `Name:` line's words replaced, where there is one. A file with no such line is its
 * writer's own shape and is left as it is.
 */
function withName(identity: string, name: string): string {
  return identity.replace(NAME_LINE, (_line, label: string) => `${label} ${name}`);
}

/** The `Name:` line of the IDENTITY.md in this folder made to say `name`; whether the file changed. */
export async function nameInIdentity(dir: string, name: string): Promise<boolean> {
  const path = join(dir, "IDENTITY.md");
  const written = await readTextFileIfExists(path);
  if (written === null || withName(written, name) === written) return false;
  await writeTextFileAtomic(path, withName(written, name));
  return true;
}
