/**
 * Whether a password or key is typed among the words of a command an app has Nouride run (`nouride_run`). The words are
 * in the question its person is asked and in what is kept of the call, for good, so such a command is refused.
 *
 * Judged by what the word before it calls it, since a weak password looks like any other word, and by its look, as in a
 * message somebody sends (`findSecrets`) and as a program makes one up (`holdsKey`). Where the name of a saved secret
 * goes, what is the name of none may be the secret itself.
 */

import { findSecrets, holdsKey } from "@nouride/secrets";

/** What a header, a variable, a flag or a part of an address is called whose value lets somebody in, whatever its look. */
const LETS_IN = /(?:passwo?r[dt]|passwd|passphrase|(?:^|[^a-z])(?:authorization|cookie|pwd?|pass|secret|token|(?:api|access|private|secret|auth)[-_]?key|credentials?))$/;
/** What may be called so for another reason: there the value has to look like one. */
const MAY_LET_IN = /(?:^|[^a-z])(?:key|auth|bearer|session|signature|sig|pat|jwt)$/;
/** What is called so lets nobody in, though a program made it up. */
const SAYS_WHICH = /(?:^|[^a-z])(?:id|uuid|hash|digest|checksum|commit|rev|version)$/;

/** What stands for a value and is none. */
const STANDS_IN = /^(?:\$\{?\w+\}?|<[^<>]*>|\*+)$/;
/** That, yes or no, a path, an address. */
const NONE = /^(?:true|false|yes|no|on|off|none|null|~?\.{0,2}\/\S*|[a-z][a-z0-9+.-]*:\/\/\S*|\$\{?\w+\}?|<[^<>]*>|\*+)$/i;

/** A name and what it is given: the word itself (`authorization=…`), a part of an address, a key in JSON or TOML. */
const PAIR = /(?:^-{0,2}|[?&"'{,]\s?)([\w.-]+)["']?\s{0,9}[=:]\s{0,9}["']?([^\s"'?&}]+)/g;

/** Where a saved secret is said by its name: as a header takes it, and after a flag that says so (`--env-secret API_KEY=<name>`). */
const SAVED_HEADER = /^([\w.-]+)=secret:(.*)$/s;
const TAKES_SAVED = /-secret$/i;
/** A flag that takes nothing, though it is called so: what comes after it is not its. */
const TAKES_NOTHING = "library-credential";

/** What may be a model's provider, said before it: `acme:glm-5`. */
const PROVIDERS = /(?<![\w.-])[\w.-]+:(?=[^\s/])/g;

/** An address's host, with who asks there and their password. */
const HOST = /:\/\/(?:([^\s/?#@:]*)(?::([^\s/?#@]+))?@)?[^\s/?#]*/g;
/** A path on the disk, wherever in a word one begins. */
const ON_DISK = /(?<=^|[\s=:"',])(?:~|\.{1,2})?\/[^\s"']*/g;
/** Between two texts, so that neither is read on into the other. */
const APART = "\n\0\n";

/**
 * A credential among the words: what it is `under`, "" where only its look tells of it. `asName`: it stands where the
 * name of a saved secret goes, and none has that name.
 */
export interface Typed {
  under: string;
  asName: boolean;
}

/** What this install has, by its name: a saved secret, and a provider, which may be called anything, `acme-token-plan` say. */
export interface KnownNames {
  secret(name: string): boolean;
  provider(name: string): boolean;
}

const calledAs = (name: string): string => name.replace(/([a-z\d])([A-Z])/g, "$1-$2").toLowerCase();

/** A word without what is made up there and known to all: where an address leads, a path on the disk, and what is said to be an id. */
const besides = (word: string): string => word.replace(HOST, "").replace(ON_DISK, "").replace(PAIR, (pair, name: string) => (SAYS_WHICH.test(calledAs(name)) ? "" : pair));

/** Whether an address in the word has a password in it, however it looks, or is asked by somebody whose name is made up. */
const opensAnAddress = (word: string): boolean => [...word.matchAll(HOST)].some(([, who = "", password]) => password !== undefined || holdsKey(who, { hex: true }));

/** The first credential among `words`, null where there is none. */
export function typedCredential(words: readonly string[], known: KnownNames): Typed | null {
  // `--arg` hands another program one word at a time: `--arg --api-key --arg <value>`.
  const typed = words.filter((word) => word !== "--arg").map((word) => word.replace(PROVIDERS, (said) => (known.provider(said.slice(0, -1)) ? "" : said)));
  const looked: string[] = [];
  // A name may be the key itself, and what is said of it here is kept too.
  const found = (under: string, asName = false): Typed => ({ under: holdsKey(under, { hex: true }) ? "" : under, asName });
  for (const [at, word] of typed.entries()) {
    const flag = typed[at - 1]?.startsWith("-") ? typed[at - 1]!.replace(/^-+/, "") : "";
    const [, header, named] = SAVED_HEADER.exec(word) ?? [];
    if (TAKES_SAVED.test(flag) || named !== undefined) {
      const is = word.indexOf("=");
      const name = named ?? word.slice(is + 1);
      if (name !== "" && !name.startsWith("--") && !STANDS_IN.test(name) && !known.secret(name)) return found(header ?? (is < 0 ? `--${flag}` : word.slice(0, is)), true);
      continue;
    }
    const pairs = [...word.matchAll(PAIR)].map(([, name, value]) => ({ name: name!, value: value!, handed: /^(?:header|env)$/i.test(flag) || typed.includes("header") }));
    if (flag && flag !== TAKES_NOTHING && !word.startsWith("--")) pairs.push({ name: flag, value: word, handed: false });
    for (const { name, value, handed } of pairs) {
      if (NONE.test(value)) continue;
      const called = calledAs(name);
      if (LETS_IN.test(called) || (!SAYS_WHICH.test(called) && holdsKey(besides(value), { hex: handed }))) return found(name);
      looked.push(MAY_LET_IN.test(called) ? `token=${value}` : `${name}: ${value}`);
    }
    if (opensAnAddress(word) || (!SAYS_WHICH.test(calledAs(flag)) && holdsKey(besides(word), { hex: false }))) return found("");
    looked.push(word, word.replace("=", ": "));
  }
  return findSecrets(looked.join(APART), "ingress").length > 0 ? found("") : null;
}
