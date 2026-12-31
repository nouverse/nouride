/**
 * Whether what stands where a secret would is one: the half of a rule's decision that no pattern makes (`accept`).
 */

/** Words and digits joined by `_` or `-`, in one case, with a word among them: an identifier somebody named. */
const nameLike = (value: string) =>
  /^[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)+$/.test(value) &&
  (value === value.toLowerCase() || value === value.toUpperCase()) &&
  value.split(/[_-]/).some((part) => /^[A-Za-z]{3,}$/.test(part));

const kindsOf = (value: string) => [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9_-]/].filter((kind) => kind.test(value)).length;

/** Whether a value stands for something that is no secret: a reference, a placeholder, an address, a path, a number or code. */
function isReference(value: string): boolean {
  // A reference or a placeholder: ${KEY}, $KEY, %KEY%, <your key>, {{ secrets.KEY }}, xxxx, ****.
  if (/^(?:\$\{?\w+\}?|%\w+%|<.*>|\{\{.*\}\}|x{4,}|\*{4,}|\.{3,}|…)$/i.test(value)) return true;
  // An address or a path.
  if (/^(?:[a-z][a-z0-9+.-]*:\/\/|~?\.{0,2}\/)/i.test(value) || /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(value)) return true;
  // A number, a date, a time, an address, a version.
  if (/^[\d.,:/_-]+$/.test(value) || /^v?\d+(?:\.\d+)+(?:[-+][\w.]+)?$/i.test(value)) return true;
  // A moment as a log writes it, a count out of another (`128k/200k`), a price (`Rp50.000`, what a power token costs).
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:?\d\d)?$/i.test(value)) return true;
  if (/^\d{1,9}(?:[.,]\d{1,3})?[km]?\/\d{1,9}(?:[.,]\d{1,3})?[km]?$/i.test(value) || /^Rp\.?\d{1,3}(?:[.,]\d{3})+$/i.test(value)) return true;
  // Code: `process.env.TOKEN`, `getenv("TOKEN")`, `z.string().min(8)`. Code opens what it closes, so a `)` alone is none.
  return /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(value) || /[([\]{}]/.test(value);
}

/**
 * Whether a value something names as a secret is one, rather than a word, a name, a reference or code.
 *
 * What a key called `token` holds is as often `nougate` (a Nouride config names its secrets), `${TOKEN}`,
 * `process.env.TOKEN` or `./secrets/token` as a credential, and taking one of those out of a message takes out the part
 * of it that mattered. Short of all that: more than one kind of character — "Hunter2024!" is a password, "expired" is
 * a word.
 */
export function plausibleSecret(value: string): boolean {
  if (value.length < 6 || value.length > 512 || isReference(value)) return false;
  // A word or a name: `expired`, `openai_main`, `your-secret-key`, `TokenType` — and a name with a digit in it,
  // `e2e_saved_token`, `AWS_S3_BUCKET`: words joined by `_` or `-` in one case, which a key or a password rarely is.
  // ("Simpan token tadi sebagai e2e_saved_token" lost the name it asked for, on the box.) A UUID has no word in it.
  if (/^[A-Za-z]+(?:[_-][A-Za-z]+)*$/.test(value) || nameLike(value)) return false;
  return kindsOf(value) >= 2;
}

/** What a text about code says after the word for a secret, and is none. */
const OF_CODE = [
  // A stylesheet's name or a flag, a file in the folder it is in, words with a mark between them.
  /^--[a-z]/,
  /^[\w.~@:*-]*(?:\/[\w.@:*-]+)*\/[\w@*-]*\.[a-z]{1,5}(?::[\d-]+)?$/i,
  /^[a-z0-9_.~@*-]*(?:\/[a-z0-9_.@:*-]+)+\/?$/,
  /^\.?[a-z0-9]+(?:[_.-][a-z0-9]+)*\.[a-z]{2,5}(?::\d+)?$/,
  /^[\w.-]+\.(?:[cm]?[jt]sx?|json|ya?ml|toml|mdx?|css|html?|py|rb|go|rs|java|kts?|swift|sh|sql|txt|env|lock|conf|ini|log|csv|xml|tf|php)(?::[\d-]+)?$/,
  /^\.?[a-z]+(?:(?:::|[:/.+&,-])[a-z]+)*$/,
  // A commit as git shortens it, and a setting with nothing in it.
  /^(?=[a-f]*\d)(?=\d*[a-f])[\da-f]{7,12}$/,
  /^[A-Z][A-Z0-9_]*=$/,
  // Keys pressed together.
  /^(?:ctrl|cmd|command|alt|option|shift|meta|super|win)(?:\+[\w-]+)+$/i,
  // A count or a time of day; what a hash, a cipher, an encoding or a type is called.
  /^[\d.,]+[kmb%]?$/i,
  /^\d{1,2}:\d\d/,
  /^(?:argon2(?:id|i|d)|(?:base|sha|md|utf|aes|rsa|ecdsa|ed|hs|rs|es|ps|oauth|https?|u?int|float|unicode)-?\d{1,5}(?:[-_/]\w+)*)$/i,
  // What has a version: `OAuth2.0`, `TLS1.3`.
  /^[a-z]+-?v?\d+(?:\.\d+)+$/i,
  // `status.data?.pass`, `NAME=$NAME`, `prefix-<id>`.
  /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/,
  /(?:^|=)\$\{?\w|<[\w .-]+>/,
];

/** A value without what stands around it: marks, a sentence's full stop, code's `!`, and the name in `NAME=…`. */
const bare = (value: string): string =>
  value
    .replace(/^[*_`~\\"'(!]{1,12}/, "")
    .replace(/[*_`~\\"'.,;:!?)\]}…]{1,12}$/, "")
    .replace(/^[A-Z][A-Z0-9_]{0,60}=(?=.)/, "");

const ofCode = (said: string): boolean => OF_CODE.some((form) => form.test(said));

/**
 * The same of a value among the words and the marks of a text (`labelled.ts`), where what stands around it is no second
 * kind of character, and a word, a file or a hash's name follows "token:" more often than one does.
 */
export function plausibleAmongWords(value: string): boolean {
  const said = bare(value);
  if (!plausibleSecret(value) || ofCode(said)) return false;
  return said.length < 6 ? /\d/.test(said) && kindsOf(said) >= 2 : plausibleSecret(said);
}

/**
 * The same with no mark between the two, where any word may come next: "the password TextField2", "log in with Chrome /
 * Firefox128", "passwords and limit=20". So it needs a digit, a sign, and three kinds of character in all.
 */
export function passwordInASentence(value: string): boolean {
  // Its own `!` is a sign of it, a mark of Markdown around it is none.
  const said = value.replace(/^[*_~]{1,4}|[*_~]{1,4}$/g, "");
  return plausibleAmongWords(value) && kindsOf(said) >= 3 && /\d/.test(said) && /[^A-Za-z0-9]/.test(said) && !said.includes("=");
}

/** What stands by itself after the word for a password is one, though it is a word too: `Password: hunter`. */
export function passwordAlone(value: string): boolean {
  const said = bare(value);
  return said.length >= 6 && !isReference(said) && (/^[A-Za-z]+$/.test(said) || !ofCode(said));
}

/** A word as people write one, or some with a slash between them: `troubleshooting`, `HTML/CSS/JavaScript`. */
const WORDS = /^(?:[A-Z]{2,}|[A-Z]?[a-z]{2,}(?:[A-Z][a-z]{2,})*)(?:\/(?:[A-Z]{2,}|[A-Z]?[a-z]{2,}(?:[A-Z][a-z]{2,})*))*$/;

/**
 * What follows "bearer" or "basic", which are words of a sentence as well: "basic troubleshooting." and "basic
 * HTML/CSS/JavaScript" each lost a word, for a full stop or a slash read as the second kind of character.
 */
export function plausibleHeaderToken(value: string): boolean {
  let end = value.length;
  while (value[end - 1] === ".") end -= 1;
  const said = value.slice(0, end);
  return plausibleSecret(value) && !WORDS.test(said) && !nameLike(said);
}
