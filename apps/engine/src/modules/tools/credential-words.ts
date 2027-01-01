/**
 * A file whose name says little: `auth.json` is a login in a tool's own folder and the words of a sign-in page in a web
 * project, and `tokens.json` is as often a design's colours. What is in it says which (`holdsCredentials`), and on a
 * page `"password": "Password"` is a word that somebody reads.
 */

import { basename } from "@nouride/runtime";
import { findSecrets, holdsKey } from "@nouride/secrets";

/** A name a list of words or of colours has too: `auth.json`, `tokens.json`, `authors.yaml`. */
const SAYS_LITTLE = /^[^.][^/]*\.(?:json|ya?ml|toml|ini|conf|cfg)$/i;
const NAMES_ONE = /auth|token/i;
/** With one of these in it a name says enough: `oauth_creds.json`, `auth-secrets.yaml`, `auth_key.json`. */
const SAYS_ENOUGH = /cred|secret|passw|key|account/i;

/**
 * Whether a file is settled by what is in it, of those that are credential files by their name. Not in a tool's own
 * folder (`.codex/auth.json`), one with a dot: below the data folder's own, which everything of an agent's is in.
 */
export function saysLittle(path: string): boolean {
  const name = basename(path);
  if (!SAYS_LITTLE.test(name) || !NAMES_ONE.test(name) || SAYS_ENOUGH.test(name)) return false;
  return !/(?:^|\/)\.[^./]/.test(path.replace(/^.*\/\.nouride\//, ""));
}

/** Whether a text has a key or a password in it by the look of it, under whatever name: a login's `refresh` is called neither. */
export const looksHeld = (text: string): boolean => findSecrets(text, "ingress").length > 0 || holdsKey(text, { hex: true });

/** Longer than a page says in one go. */
const MOST_SAID = 1_000;
/** One word as a sentence begins with it, `Password` or `E-Mail`, and what is written in letters with no such difference. */
const ONE_WORD = /^\p{Lu}[\p{Ll}\p{M}'’]*(?:-\p{L}[\p{Ll}\p{M}]*)*\p{P}*$/u;
const NO_CASE = /^[\p{Lo}\p{Lm}\p{M}\p{N}\p{P}]+$/u;
/** What is left of an object on one line, `{ "label": "Password" }`, without its strings: its pairs were read one by one before it. */
const PAIRS = /^\{[\s{},:]*$/;
/** A digit between letters, as a password has one to be hard to guess and a key by chance. No word of a page does. */
const MIXED = /\p{L}\p{N}+\p{L}/u;

/** Whether a value is something to read, and no password or key: `Password`, `Kata sandi baru`, `パスワード`. */
export function isWords(value: string): boolean {
  const said = value.trim();
  if (said.length > MOST_SAID || MIXED.test(said) || looksHeld(said)) return false;
  if (/^[[{]/.test(said)) return PAIRS.test(said.replace(/"(?:[^"\\]|\\.)*"|\b(?:true|false|null)\b/g, ""));
  const several = /\S\s+\S/.test(said) && /\p{L}{2}/u.test(said);
  return several || ONE_WORD.test(said) || (NO_CASE.test(said) && /\p{Lo}/u.test(said));
}

/** What says whose a login is, and what stands there as it is written on one line. */
const NAMED = /(?<![\w-])["']?(user|username|email|host|hostname)["']?[ \t]*[:=][ \t]*("[^"\n]*"|'[^'\n]*'|[^\s"',{}[\]][^,{}\n]*)/gi;
/** So much on either side of a value is looked at for the rest of its login. */
const NEAR = 500;

/** Whether it is an account or a server, and not a page's word for one (`Username`), nor an example of one. */
function isAccount(name: string, value: string): boolean {
  if (/\s|example|^(?:null|none|true|false)$/i.test(value) || value.toLowerCase() === name.toLowerCase()) return false;
  if (/^email$/i.test(name)) return /.@\w/.test(value);
  return /^host/i.test(name) ? /^localhost\b|\w[.:]\w/i.test(value) : /^[a-z\d][a-z\d._@-]*$/.test(value);
}

/**
 * Whether an account or a server is named beside the value at `at`, in the object it stands in or on the lines around it
 * up to an empty one: then it is a login's, whatever it reads like, and `correct horse battery staple` is a password.
 */
export function besideAccount(text: string, at: number): boolean {
  let near = "";
  for (const step of [-1, 1]) {
    let deep = 0;
    for (let on = step < 0 ? at - 1 : at, left = NEAR; left > 0 && on >= 0 && on < text.length; on += step, left -= 1) {
      const sign = text[on]!;
      if (sign === (step < 0 ? "{" : "}") && (deep -= 1) < 0) break;
      if (sign === "\n" && text[on + step] === "\n") break;
      if (deep === 0) near = step < 0 ? sign + near : near + sign;
      if (sign === (step < 0 ? "}" : "{")) deep += 1;
    }
  }
  return [...near.matchAll(NAMED)].some(([, name, value]) => isAccount(name!, value!.replace(/^["']|["']$/g, "").trim()));
}
