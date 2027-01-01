/**
 * The words that stand where a value was hidden from the agent, on their way into a file.
 *
 * `read` shows a credential file with `<hidden, 22 chars>` in each value's place, and any file with `[REDACTED:<name>]`
 * where a value the daemon keeps stands in it. An agent that read an `.env` and wrote it back whole, one line added,
 * wrote those words too: every secret in the file was gone, the answer was "Overwrote .env", and nothing had a copy.
 */

import { basename } from "@nouride/runtime";
import { credentialKind } from "./credential-files.ts";

/** Where the daemon keeps the value itself (`secret-mask.ts`): in any file. */
const KEPT = /\[REDACTED:[^\]\n]+\]/g;
/** And what a credential file is shown with (`maskCredentials`), or a command that prints one (`credential-output.ts`). */
const CREDENTIAL = /\[REDACTED:[^\]\n]+\]|<hidden, \d+ chars>|\[private key hidden\]|\$\{?TMP_SECRET_[0-9A-F]{12}\}?/g;

/**
 * Why `text` is not written as the whole of the file at `path`, links followed, or null where it may be. `before` is what
 * the file holds, null where there is none yet: words it holds itself, as a report that quotes a masked log does, are its own.
 */
export function hiddenWordsWritten(path: string, text: string, before: () => string | null): string | null {
  const credential = credentialKind(path) !== null;
  const words = [...new Set(text.match(credential ? CREDENTIAL : KEPT) ?? [])];
  if (words.length === 0) return null;
  const held = before();
  // A new file that is none of credentials quotes what the agent was shown, and takes no value's place.
  if (held === null && !credential) return null;
  const lost = words.find((word) => !held?.includes(word));
  if (!lost) return null;
  return (
    `${basename(path)} was not written: \`${lost}\` is what you are shown where a value is hidden, and this would put those words in the value's place. ` +
    "Use `edit` for the lines you change, or `append: true` to add some: neither touches the values. For a copy, `cp` the file, then `edit` the copy."
  );
}
