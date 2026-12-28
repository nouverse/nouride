/**
 * Whether a password or key is typed among the words of a command an app has Nouride run (`nouride_run`). The words are
 * in the question its person is asked and in what is kept of the call, for good, so such a command is refused.
 *
 * Judged by its look, as in a message somebody sends (`findSecrets`), and by what the word before it calls it: a weak
 * password looks like any other word.
 */

import { findSecrets } from "@nouride/secrets";

/** What a header, a variable, a flag or a part of an address is called whose value lets somebody in, whatever its look. */
const LETS_IN = /(?:^|[^a-z])(?:authorization|cookie|passwo?rd|passwd|passphrase|pwd|pass|secret|token|(?:api|access|private|secret|auth)[-_]?key|credentials?)$/;
/** What may be called so for another reason: there the value has to look like one. */
const MAY_LET_IN = /(?:^|[^a-z])(?:key|auth|bearer|session|signature|sig|pat|jwt)$/;

/** Yes or no, a path, an address, or what stands for a value and is none. */
const NONE = /^(?:true|false|yes|no|on|off|none|null|~?\.{0,2}\/\S*|[a-z][a-z0-9+.-]*:\/\/\S*|\$\{?\w+\}?|<[^<>]*>|\*+)$/i;

/** A name and what it is given: the word itself (`authorization=…`), a part of an address, a key in JSON or TOML. */
const PAIR = /(?:^-{0,2}|[?&"'{,]\s?)([\w.-]+)["']?\s{0,9}[=:]\s{0,9}["']?([^\s"'?&}]+)/g;

/** A saved secret by its name: as a header takes it, and as a flag that says so does (`--env-secret API_KEY=<name>`). */
const SAVED_HEADER = /^[\w.-]+=secret:([\w.-]+)$/;
const TAKES_SAVED = /-secret$/i;

/** Between two texts, so that neither is read on into the other. */
const APART = "\n\0\n";

/** What the credential among `words` is under, "" where only its look tells of it; null where there is none. */
export function typedCredential(words: readonly string[]): string | null {
  // `--arg` hands another program one word at a time: `--arg --api-key --arg <value>`.
  const typed = words.filter((word) => word !== "--arg");
  const looked: string[] = [];
  for (const [at, word] of typed.entries()) {
    const flag = typed[at - 1]?.startsWith("-") ? typed[at - 1]!.replace(/^-+/, "") : "";
    const saved = TAKES_SAVED.test(flag) ? word.slice(word.indexOf("=") + 1) : SAVED_HEADER.exec(word)?.[1];
    if (saved !== undefined) {
      looked.push(saved);
      continue;
    }
    const pairs = [...word.matchAll(PAIR)].map(([, name, value]) => ({ name: name!, value: value! }));
    if (flag && !word.startsWith("--")) pairs.push({ name: flag, value: word });
    for (const { name, value } of pairs) {
      const called = name.replace(/([a-z\d])([A-Z])/g, "$1-$2").toLowerCase();
      if (LETS_IN.test(called) && !NONE.test(value)) return name;
      looked.push(MAY_LET_IN.test(called) ? `token=${value}` : `${name}: ${value}`);
    }
    looked.push(word, word.replace("=", ": "));
  }
  return findSecrets(looked.join(APART), "ingress").length > 0 ? "" : null;
}
