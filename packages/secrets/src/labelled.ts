/**
 * A secret by the word that names it, however the two are written: under a bold label, on a command line, in a manifest.
 * A coding app answers in Markdown, and tells a person their new password as `**Password:** …`. `assigned-secret` reads
 * neither that nor a command's: it takes a name and its value with nothing but a quote between them.
 *
 * Only a text on its way somewhere is read by these (`eager`): a message a person sends keeps its words. What a table
 * names lines away is found by `tables.ts`.
 */

import { passwordAlone, passwordInASentence, plausibleAmongWords } from "./plausible.ts";
import { type SecretPattern, sample, within } from "./rule.ts";

const PASSWORD = "passwo?rd|passwd|passphrase|passcode|sandi";
/** As a person writes them, `API key` with its blank. Not what a model was fed: `Token usage: …`. */
const NAMED = `(?:${PASSWORD}|secret|token(?!i[sz]|s?[ _-](?:usage|counts?|limits?|budget|costs?|window)(?![a-z]))|credentials?|(?:api|access|private|auth|secret|license|signing|encryption)[ _-]?key)`;
/** Names of one only where they stand by themselves, against what comes after them: "pass" is what a test does as well. */
const SHORT = "(?<![A-Za-z])(?:pass|pwd|psk)(?![A-Za-z])";

/** What may stand around a value: the marks of Markdown and HTML, quotes, what a quote in a quote is escaped with, and the start of a block of code. */
const MARKS = String.raw`(?:\x60{3}[a-z]{0,12}\s|[\s*_\x60"'\\~]|</?[a-z]{1,10}>){0,12}`;
/** A value among words, up to the next blank or quote. */
const VALUE = String.raw`(?<value>[^\s\x60"'<>|][^\s\x60"'<|]{5,511})`;
/** One a program is given: whatever stands there is it, unless it is where the real one is kept. */
const GIVEN = String.raw`(?<value>(?![$<{%…])[^\s\x60"']{1,512})`;
/** One in a sentence, without the sentence's own full stop or comma. */
const TOLD = String.raw`(?<value>[^\s\x60"'<>|][^\s\x60"'<|]{4,510}[^\s\x60"'<|.,;:?)])`;
/** "to" in a sentence that says a password was changed, and the new one stands after it. In any other it is a place's. */
const CHANGED_TO = String.raw`\b(?:to|ke)\b(?<=\b(?:chang|set|reset|updat|rotat|ganti|ubah|rubah)[a-z]{0,4}\b[^\n:=|.;!?]{0,80})`;
/** What a sentence has between the word for a password and the password: `passwordnya …`, `changed the password to …`. */
const SAID = String.raw`(?:(?:\b(?:is|are|was|adalah|yaitu|jadi|menjadi|pakai|pake)|nya)\b(?:[ \t]{1,2}(?:now|still|sekarang|masih|jadi)\b)?|${CHANGED_TO})`;
/**
 * A program and its command up to one of its flags, over the lines it is written on. No further than the same program
 * again, which is looked at by itself: a long row of them was gone over 300 characters at a time from each.
 */
const command = (program: string): string => String.raw`\b${program}\b(?:(?!\b${program}\b)[^\n|;&]|\\\r?\n){0,300}?`;
/** A colon that is no drive's and no route's: `the credentials are in C:\Users\…`, `GET /secrets/:name`. */
const COLON = String.raw`(?<!/)(?:(?<!\b[A-Za-z]):|:(?![\\/]))`;
/** An equals sign with a blank before it, `password of staging = …`, or the name's own: in `no secret LANG=C.UTF-8` it is another's. */
const EQUALS = String.raw`=(?<=[ \t]=|(?:${NAMED}|${SHORT})[\w-]{0,40}[\s"'*_\x60\\]{0,8}=)`;

/** Whether a column of a table, or the cell before another, says that a password is there, or a key (`tables.ts`). */
const PASSWORD_CELL = new RegExp(`(?:${PASSWORD}|${SHORT})[^a-z]*$`, "i");
const SECRET_CELL = new RegExp(`(?:${NAMED}|${SHORT})[^a-z]*$`, "i");
export const namesPassword = (cell: string): boolean => PASSWORD_CELL.test(cell);
export const namesSecret = (cell: string): boolean => SECRET_CELL.test(cell);

const secret = { label: "a password or key", tier: "eager", redactAs: "assigned-secret" } as const;

export const LABELLED: readonly SecretPattern[] = [
  {
    ...secret,
    id: "labelled-secret",
    // `**Password:** …`, `API key (staging): …`, `the password is …`, `token → …`, `<password>…`, `\"token\":\"…\"`,
    // `--password=…`. A few more words of the label may stand before what is between the two, in one line and sentence
    // that nothing was cut out of (`…`).
    pattern: new RegExp(
      String.raw`(?:${NAMED}[^\n:=|<>→….,;!?()[\]{}]{0,40}?(?:[ \t]\([^\n():=]{1,40}\)[*_\x60]{0,3})?|${SHORT}["'*_\x60\\]{0,4}[ \t]{0,2})` +
        String.raw`(?:${COLON}|=>|${EQUALS}|[-–]?>|→|\b(?:is|adalah)\b)${MARKS}${VALUE}`,
      "gi",
    ),
    accept: plausibleAmongWords,
    examples: [
      within("**Password:** ", sample("", 12)),
      within("- **Admin password**: `", sample("", 12), "`"),
      within("API key for staging: ", sample("", 24)),
      within("**Password** (temporary): ", sample("", 12)),
      within("The password is ", "Rumah2024#9"),
      within("Your token:\n```bash\n", sample("", 24), "\n```"),
      within("<password>", sample("", 12), "</password>"),
      within("mysqldump --password=", sample("", 12), " app"),
      within('{\\"api_key\\": \\"', `${sample("", 24)}\\`, '"}'),
      within("ansible_ssh_pass: ", sample("", 12)),
    ],
  },
  {
    ...secret,
    id: "labelled-password-alone",
    // A word too, with nothing after it on its line: a sentence would go on.
    pattern: new RegExp(String.raw`(?:${PASSWORD})[*_\x60"']{0,4}[ \t]{0,4}[:=]${MARKS}${VALUE}(?=[\x60"']?[ \t]{0,4}(?:\r?\n|$))`, "gi"),
    accept: passwordAlone,
    examples: [within("**Password:** ", "correcthorse"), within("- *Kata sandi:* `", "rumahkami", "`\n- next")],
  },
  {
    ...secret,
    id: "password-in-a-sentence",
    // Of a password alone, not of a key or a token: "pass the token to OAuth2Client". Next to its word with nothing but a
    // blank between them, or after a user's name and "pass", which is a verb too.
    pattern: new RegExp(
      String.raw`(?:(?:${PASSWORD})(?:[^\n:=|<>→….,;!?()[\]{}]{0,40}?${SAID}${MARKS}|[ \t]{1,2})|\buser(?:name)?[ \t]{1,2}\S{1,64}[ \t]{1,2}(?:(?:and|dan)[ \t]{1,2})?pass[ \t]{1,2})${TOLD}`,
      "gi",
    ),
    accept: passwordInASentence,
    examples: [within("Passwordnya ", "Rumah-2024", " ya"), within("I changed the password to ", "Rumah#2024", "."), within("user admin, pass ", "Rumah#2024")],
  },
  {
    ...secret,
    id: "quoted-secret",
    // Named, and then said as what is typed: "with the password `…`".
    pattern: new RegExp(String.raw`${NAMED}[*_]{0,2}[ \t]{1,2}[*_]{0,2}[\x60"'](?<value>[^\s\x60"']{6,512})[\x60"']`, "gi"),
    accept: plausibleAmongWords,
    examples: [within("Log in as `admin` with password `", sample("", 12), "`."), within('the API key "', sample("", 24), '"')],
  },
  {
    ...secret,
    id: "secret-of-a-flag",
    // `--password …`: with a quote it is one that was named and then quoted.
    pattern: new RegExp(String.raw`(?<![\w-])--?(?:[a-z0-9]{1,20}-){0,3}(?:${NAMED}|pass|key)\s{1,4}(?<value>(?![$<{%-])[^\s"'\x60]{6,512})`, "gi"),
    accept: plausibleAmongWords,
    examples: [within("redis-cli --password ", sample("", 12), " ping"), within("deploy --api-key ", sample("", 24))],
  },
  {
    ...secret,
    id: "password-of-a-command",
    // By its case: `-P` is a port, and no password.
    pattern: new RegExp(
      `(?:${[
        String.raw`${command("curl")}\s(?:-[a-zA-Z]{0,6}u|--(?:proxy-)?user)[ =]?["']?[^\s:"'$]{1,64}:`,
        String.raw`\bsshpass\s{1,4}-p\s{0,4}["']?`,
        String.raw`${command("(?:mysql|mariadb)[a-z-]{0,12}")}\s-p["']?`,
        String.raw`${command("redis-cli")}\s-a\s{1,4}["']?`,
        String.raw`${command(String.raw`(?:docker|podman|nerdctl|helm(?:\s{1,4}registry)?)\s{1,4}login`)}\s-p\s{1,4}["']?`,
      ].join("|")})${GIVEN}`,
      "g",
    ),
    examples: [
      within("curl -u admin:", "hunter", " https://example.com"),
      within("curl https://example.com \\\n  -su 'admin:", sample("", 12), "'"),
      within("sshpass -p ", sample("", 12), " ssh root@host"),
      within("mysql -u root -p", sample("", 12), " app"),
      within("redis-cli -h db -a ", sample("", 12), " ping"),
      within("docker login -u me -p ", sample("", 12), " ghcr.io"),
    ],
  },
  {
    ...secret,
    id: "value-of-a-named-secret",
    // A name and its value apart, as a manifest of Kubernetes has an environment.
    pattern: new RegExp(
      String.raw`\b(?:parameter)?(?:name|key)["'\\]{0,4}\s{0,4}[:=]\s{0,4}["'\\]{0,4}[\w./-]{0,60}?(?:${NAMED}|${SHORT})[\w./-]{0,40}["'\\]{0,4}\s{0,4},?\s{0,60}["'\\]{0,4}` +
        String.raw`(?:parameter)?value["'\\]{0,4}\s{0,4}[:=]\s{0,4}["'\\]{0,4}(?<value>[^\s"'\x60,}]{6,512})`,
      "gi",
    ),
    accept: plausibleAmongWords,
    examples: [within("- name: DB_PASSWORD\n  value: ", sample("", 12)), within('{"name": "DB_PASSWORD", "value": "', sample("", 12), '"}')],
  },
  {
    ...secret,
    id: "netrc-password",
    pattern: /\b(?:machine\s{1,8}\S{1,256}|default)\s{1,8}login\s{1,8}\S{1,128}\s{1,8}password\s{1,8}(?<value>\S{1,512})/g,
    examples: [within("machine example.com login me password ", "hunter"), within("machine example.com\n  login me\n  password ", sample("", 12))],
  },
  {
    ...secret,
    id: "login-pair",
    // `Login: admin / …`, as a readme gives the first one. More than one stroke with no blank beside it is a path's.
    pattern: /\b(?:login|credentials?|kredensial|user(?:name)?|account|akun)\b[^\n:|]{0,24}:[\s*_`"']{0,6}[^\s/`*|"']{1,64}[*_`"']{0,4}(?:[ \t]{1,2}\/[ \t]{1,2}|\/(?![^\s/]{0,512}\/))[*_`"']{0,4}(?<value>[^\s`"'*|]{6,512})/gi,
    accept: plausibleAmongWords,
    examples: [within("Login: admin / ", sample("", 12)), within("**Default credentials:** `admin` / `", sample("", 12), "`"), within("login: admin/", sample("", 12))],
  },
  {
    ...secret,
    id: "login-pair-in-a-sentence",
    // The same with no colon: "the login is admin / …". A stroke stands between two of many things there, so what comes after it has to look the part.
    pattern: new RegExp(
      String.raw`\b(?:log(?:ged|ging)?[ -]?in|sign(?:ed|ing)?[ -]?in|credentials?|kredensial|user(?:name)?|account|akun|masuk)(?:nya)?\b[^\n:|/]{0,24}?[ \t][*_\x60"']{0,4}` +
        String.raw`[^\s/*|\x60"']{1,64}[*_\x60"']{0,4}[ \t]{1,2}/[ \t]{1,2}[*_\x60"']{0,4}${TOLD}`,
      "gi",
    ),
    accept: passwordInASentence,
    examples: [within("The login is admin / ", "Rumah#2024", "."), within("Masuk pakai `admin` / `", "Rumah-2024", "`")],
  },
];
