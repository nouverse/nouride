/**
 * The texts a credential is looked for as (`mask.ts`): itself, what the usual encodings make of it, and how much of each
 * is enough to be nobody else's.
 *
 * A value seldom shows as it is kept. It stands behind a name in what a header encodes, is printed as bytes, or has lost
 * its first letter. Each of those is still an exact text of that one value, so nothing here guesses at shapes.
 *
 * How much is enough is the other half. Any eight characters of a key a program made up are that key's alone. Eight
 * characters of a name, an address or a sentence are ordinary text, and masking them blacks out every later mention. What
 * tells the two apart is how often a text changes between small letters, capitals, digits and signs: words and numbers
 * seldom do, and a made-up key does at every second or third character.
 */

/** A text a credential is looked for as. The whole of it is always enough; 0 is for what never is. */
export interface Form {
  text: string;
  /** What stands in its place. */
  label: string;
  /** So many characters from its start are enough. */
  head: number;
  /** So many anywhere in it are enough where they look made up themselves (`tells`): a key may have a word in it. */
  piece: number;
  /** So many anywhere in it are enough, whatever they look like. */
  most: number;
  /** A piece is counted from here: what stands before it, every credential of its kind has (`sk-ant-api03-`). */
  own: number;
  /** So many of its first characters, at the end of a piece of a stream, wait for what follows. */
  waits: number;
}

/**
 * How much of the start of a value is masked as the value, when the rest of it is missing.
 *
 * Exact matching let a slice through: an agent checking that a key was set ran
 * `echo "${KEY:0:10}..."` on a live box, and the start of the key went into its transcript and to its
 * provider — the whole value never appeared, so nothing matched. A print that stops short, a
 * truncated column, `head -c` all look the same. Eight characters is past the fixed prefixes keys
 * carry (`sk-`, `ghp_`), so what is left is the part that is secret, and long enough that ordinary
 * output does not begin a credential by chance. A key with a longer fixed prefix (`github_pat_`) has
 * that prefix masked wherever it appears, which costs some readability and nothing else.
 */
const MIN_PARTIAL = 8;

/** The same of a value in hex digits, which say less each: eight of them in a row are in any long list of hashes. */
const MIN_PARTIAL_HEX = 12;

/** Bytes of an ordinary value that are enough where it is encoded: what any tool prints on one line of base64 or hex. */
const ENCODED_LINE = 30;
/** The same where the bytes stand apart, as `od`, `xxd` and `openssl` print them. */
const SPACED_LINE = 16;

/**
 * How a value starts that shares its start with everything else of its kind: a URL's scheme, a path, JSON, a key block.
 * Its first eight characters, `postgres` or `/home/ga`, are no secret, and held as a head they masked every later mention
 * of them: a printed `.env`'s `DB_URL` held as a handle (`printed.ts`) took `postgres://` out of every output after it.
 */
const SHARED_START = /^(?:[a-z][a-z0-9+.-]*:\/\/|~?\/|[[{]|-----)/i;

/** What is more than one word: a sentence, an address, JSON, settings in a row. Most of it is ordinary text. */
const SEVERAL = /\s|:\/\/|^[[{].*"|\w=[^;]{0,500};\s*\w+=/;

/** How a path or a list begins, and one in dozens of the keys a program makes up. */
const OPENS = /^(?:~?\/|[[{])/;
/** What stands between the words of one. */
const BETWEEN = /[/[\]{}]+/;

/** What every key of a kind begins with: its maker's prefix, and of a signed token all but the signature. */
const PUBLIC_START = /^(?:eyJ[\w-]+\.(?:eyJ[\w-]+\.)?|(?:(?:[a-z]{1,10}|[A-Z]{1,10})\d{0,2}[._-]){1,3})/;

/** An address up to its path, with who signs in there: `postgres://name:password@host`. */
const ADDRESS = /[a-z][a-z0-9+.-]{0,30}:\/\/(?:([^\s/?#:]*)(?::([^\s/?#]*))?@)?[^\s/?#]*/gi;

/** What is in a key block, its newlines as such or as JSON has them. */
const KEY_BLOCK = /-----BEGIN [A-Z0-9 ]+-----((?:(?!-----BEGIN )[\s\S])*?)-----END/g;

/** A name that says a credential is under it, so that one a person made up is known for one too: `db_password`. */
const NAMED_SECRET = /(?:^|[_.-])(?:pass|password|passwd|passphrase|pwd|secret|token|key|apikey|credentials?|pin)(?:$|[_.\d-])/i;

/** A name that says nothing of what is under it, a handle's (`transient.ts`), or that it is something about one. */
const NAMED_ELSE = /^TMP_SECRET_|(?:^|[_.-])(?:id|name|user|username|url|host|region|type|file|path)$/i;

/** Past this a value is a file more than a credential, and only the whole of it is looked for. */
const MOST_FORMS = 32_000;

/** A value that was sent in a chat, under its handle (`transient.ts`). */
const SENT = /^TMP_SECRET_/;
/**
 * So much in common with a value that was sent is enough, whatever it looks like. What a stranger sent may be one letter
 * ten thousand times over, and to compare all of it at each place of a text takes as long as they please.
 */
const MOST_OF_SENT = 256;

/** The kinds of characters: small letters (any script's), capitals, digits, signs; 0 for what stands between words. */
function kindOf(code: number): number {
  if (code >= 97 && code <= 122) return 1;
  if (code >= 65 && code <= 90) return 2;
  if (code >= 48 && code <= 57) return 3;
  return code > 127 ? 1 : " \t\r\n._-/:@,".includes(String.fromCharCode(code)) ? 0 : 4;
}

/** How often `text` changes its kind, a capital that begins a word not counted, and between how many neighbours. */
function changesIn(text: string): { changes: number; pairs: number } {
  let last = 0;
  let changes = 0;
  let pairs = 0;
  for (let at = 0; at < text.length; at += 1) {
    const kind = kindOf(text.charCodeAt(at));
    if (kind === 0) continue;
    if (last !== 0) pairs += 1;
    if (last !== 0 && kind !== last && !(last === 2 && kind === 1)) changes += 1;
    last = kind;
  }
  return { changes, pairs };
}

/** Whether a text changes its kind at more than `share` of its places. Of capitals and digits alone, a seed, fewer do. */
function changesOften(text: string, share: number): boolean {
  const { changes, pairs } = changesIn(text);
  return changes > pairs * share * (/^[A-Z0-9]+$/.test(text) ? 0.6 : 1);
}

/** Whether a word reads as made up by a program. A short one has to change more often: `us-east-1a` is a place. */
export function madeUp(word: string): boolean {
  // No name with a number in it goes on for sixteen characters with nothing between its words.
  const unbroken = (word.match(/[A-Za-z0-9]{16,}/g) ?? []).filter((run) => /\d/.test(run));
  return changesOften(word, word.length > 11 ? 0.2 : 0.29) || unbroken.some((run) => changesOften(run, 0.15));
}

/** Whether a value is several words. A path or a list is, a hash in it or not, but for one that is made up nearly all through. */
function isSeveral(value: string): boolean {
  if (SEVERAL.test(value)) return true;
  if (!OPENS.test(value)) return false;
  const words = value.split(BETWEEN);
  return words.filter(madeUp).join("").length < words.join("").length * 0.75;
}

/** Whether a piece of a made-up value is of the made-up part of it: `oven/bun:1.5.0` before a digest is not. */
export function tells(piece: string): boolean {
  return changesIn(piece).changes > 1 && changesOften(piece, 0.15);
}

/** What in an ordinary value is a credential of its own, and the lines of the key blocks in it. */
function partsOf(value: string): { credentials: string[]; lines: string[] } {
  const credentials: string[] = [];
  const lines: string[] = [];
  const rest = value
    .replace(KEY_BLOCK, (_block, inside: string) => {
      lines.push(...(inside.replaceAll("\\n", "\n").match(/[A-Za-z0-9+/=]{16,}/g) ?? []));
      return " ";
    })
    .replace(ADDRESS, (_address, user = "", password = "") => {
      // A plain word is left: `postgres://postgres:postgres@…` would take it out of everything.
      if (password.length >= MIN_PARTIAL && !/^[A-Za-z]+$/.test(password)) credentials.push(password, decoded(password));
      if (user.length >= 16 && madeUp(user)) credentials.push(user);
      return " ";
    });
  credentials.push(...(rest.match(/[A-Za-z0-9+._-]{16,}/g) ?? []).filter(madeUp));
  return { credentials, lines };
}

function decoded(percent: string): string {
  try {
    return decodeURIComponent(percent);
  } catch {
    return percent;
  }
}

const hexOf = (char: string): string => char.charCodeAt(0).toString(16);

/** As JSON has it: a quote and a line's end escaped, and `<`, `>` and `&` too, as Go's writer has them. */
function inJson(value: string): string[] {
  const text = JSON.stringify(value).slice(1, -1);
  return [text, text.replace(/[<>&]/g, (sign) => `\\u00${hexOf(sign)}`)];
}

/** Percent-encoded: by the three rules in use for which signs are, and with capital and small hex. */
function inUrl(value: string): string[] {
  const text = encodeURIComponent(value.toWellFormed());
  const strict = text.replace(/[!'()*]/g, (sign) => `%${hexOf(sign).toUpperCase()}`);
  const form = new URLSearchParams([["", value]]).toString().slice(1);
  return [text, strict, form].flatMap((one) => [one, one.replace(/%../g, (code) => code.toLowerCase())]);
}

/**
 * Its base64, wherever it stands in what was encoded. What is in front of it (`user:`) shifts every letter, in three
 * ways, and the letters at either end are shared with its neighbours: only those that are its own are looked for.
 */
function inBase64(bytes: Buffer): string[] {
  const texts = [0, 1, 2].map((before) =>
    Buffer.concat([Buffer.alloc(before), bytes])
      .toString("base64")
      .slice(Math.ceil((before * 8) / 6), Math.floor(((before + bytes.length) * 8) / 6)),
  );
  return [bytes.toString("base64"), ...texts].flatMap((text) => [text, text.replaceAll("+", "-").replaceAll("/", "_")]);
}

/**
 * Every form of `value`, the credential under `name`. `whole`: its start alone is not enough, as in a conversation, where
 * the start of a stored value is too often an ordinary word.
 */
export function formsOf(name: string, value: string, label: string, whole: boolean): Form[] {
  const forms = new Map<string, Form>();
  const sent = SENT.test(name);
  const add = (texts: readonly string[], given: Partial<Form>): void => {
    for (const text of texts) {
      if (forms.has(text)) continue;
      const form = { text, label, head: 0, piece: 0, most: 0, own: 0, waits: 1, ...given };
      forms.set(text, sent ? { ...form, head: form.head || MOST_OF_SENT, most: Math.min(form.most, MOST_OF_SENT) } : form);
    }
  };
  const head = whole || SHARED_START.test(value) ? 0 : MIN_PARTIAL;
  if (value.length > MOST_FORMS) {
    add([value], { head });
    return [...forms.values()];
  }

  const several = isSeveral(value);
  const random = !several && madeUp(value);
  const few = /^[0-9a-f-]+$/i.test(value) ? MIN_PARTIAL_HEX : MIN_PARTIAL;
  const own = random ? (PUBLIC_START.exec(value)?.[0].length ?? 0) : 0;
  // One that a person made up may be two words: three quarters of it are enough, and a word of it is not.
  const inPart = random || (!several && NAMED_SECRET.test(name) && !NAMED_ELSE.test(name));
  const parts = inPart ? { piece: few, most: Math.max(few, Math.ceil((value.length - own) * 0.75)), own } : {};
  add([value, ...inJson(value), ...inUrl(value)], { head, ...parts });

  const bytes = Buffer.from(value);
  const hex = bytes.toString("hex");
  const enough = random ? few : ENCODED_LINE;
  const apart = Math.min(enough, SPACED_LINE);
  const [padded, forUrls, ...inside] = inBase64(bytes);
  add([padded!, forUrls!], { head, most: Math.ceil((enough * 4) / 3) });
  add(inside, { most: Math.ceil((enough * 4) / 3), waits: 4 });
  const spaced = (between: string): string => hex.replace(/..(?=.)/g, `$&${between}`);
  add([hex, hex.toUpperCase()], { most: enough * 2, waits: 4 });
  add([spaced(" "), spaced(":"), spaced(":").toUpperCase()], { most: apart * 3 - 1, waits: 4 });
  add([hex.replace(/.{4}(?=.)/g, "$& ")], { most: apart * 2.5 - 1, waits: 4 });

  if (!random) {
    const { credentials, lines } = partsOf(value);
    for (const part of credentials) for (const form of formsOf("password", part, label, whole)) add([form.text], form);
    // A line of a key is whole or it is nothing: what a private key begins with stands in its certificate too.
    add(lines, { waits: 4 });
  }
  return [...forms.values()];
}
