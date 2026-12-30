/**
 * Credential files: what `read` and `grep` show of them, and what `send` will not send.
 *
 * The file tools reach every project an agent works in, and projects carry `.env` files; HOME carries
 * `.npmrc`, `.netrc`, cloud CLI logins and ssh keys. A value read into the conversation is in the
 * transcript, the provider's request log and every later turn — and `send` put a file's raw bytes
 * on a chat platform, where nothing masks anything.
 *
 * So a credential file is read with its secret values hidden and everything else intact: which keys are
 * set, how the config is laid out, the URL without its password. That is what nearly every task needs,
 * and a command that needs a value uses it without printing it (`set -a; . ./.env; set +a; …`). Hidden
 * rather than refused, deliberately: a refusal is what sent agents to `exec cat` in the first place, and
 * a guard that only moves the read somewhere less careful has made things worse.
 *
 * Nothing here asks. `read`, `glob` and `grep` run in parallel because they never reach approval
 * (`executor/tool-batching.ts`), so a guard on them can only hide or refuse — and it holds at every
 * approval level, `trusted` included, because it gives nothing up that a task needs.
 *
 * Nouride's own trust anchors are the one refusal: the secret store, the control token and the
 * credentials directory hold nothing but secrets, and no task needs them read.
 *
 * A command is a wider door than a file tool, and it is held in two ways (0.7.17). One that reads the store or the
 * control token is refused at every approval level (`ownSecretRead`). The credentials directory is not refused —
 * commands use its files by path, which is what it is for — but what those files hold is masked out of every tool's
 * result and everything that leaves the daemon, as the store's values are (`ownSecretValues`).
 */

import { commandSegments, completesTo, looseSegments, ownSecretReached } from "@nouride/policy";
import { agentCommandsHaveOwnUsers, basename, dirname, isAbsolute, join, linkAt, linksIn, listDir, namesIn, readHeadSync, readTextAsAgent, readTextFileSync, realPath, statFile } from "@nouride/runtime";
import { clip, plural, type ToolContext } from "@nouride/shared";
import { containsSecret, maskSecrets, swapKeyBlocks } from "@nouride/secrets";
import { egressValues } from "@/commons/egress.ts";
import { besideAccount, isWords, looksHeld, saysLittle } from "./credential-words.ts";
import { LONGEST_PATH } from "./drives.ts";

export type CredentialKind = "own" | "env" | "credential";

/** This daemon's own: refused outright by `read` and `send`. */
const OWN = [/(^|\/)\.nouride\/data\/secrets\.json$/, /(^|\/)\.control-token$/, /(^|\/)\.?credentials\/./];

const CONFIG_FORMAT = /\.(json|ya?ml|toml|ini|conf|cfg)$/i;
const ENV = /(^|\/)([^/]*\.env(\.[^/]+)?|\.envrc)$/;
/** Committed on purpose, with placeholders in them: what a project tells you to fill in. */
const ENV_TEMPLATE = /\.(example|sample|template|dist|defaults?)$/;

const CREDENTIAL = [
  /(^|\/)[._]netrc$/,
  /(^|\/)\.git-credentials$/,
  /(^|\/)\.aws\/credentials$/,
  /(^|\/)\.kube\/config$/,
  /(^|\/)\.docker\/config\.json$/,
  /(^|\/)\.(npmrc|pypirc|vault-token)$/,
  /(^|\/)\.yarnrc(\.yml)?$/,
  /(^|\/)gh\/hosts\.yml$/,
  /(^|\/)rclone\.conf$/,
  // libpq's password file: `host:port:db:user:password`, one per line.
  /(^|\/)\.pgpass$/,
  // A cloud service account's key, as the consoles name the download.
  /(^|\/)(?=[^/]*\.json$)[^/]*?service[-_]?account/i,
  // `credentials` on its own — AWS's, and the many tools that copied it — and `secrets.env`, `secrets.txt`.
  /(^|\/)credentials$/,
  /(^|\/)secrets?\.(env|txt|properties)$/i,
  // A key and its certificate in one archive: PKCS#12.
  /\.(p12|pfx)$/i,
  /**
   * A config file named for what it holds: `auth.json`, `.credentials.json` (Claude Code),
   * `oauth_creds.json` (Gemini CLI), `application_default_credentials.json` (gcloud), `client_secret.json`.
   * The coding CLIs keep their logins like this in HOME, and HOME is readable by path. Masking goes by
   * key, so a near miss such as `author.json` loses nothing it should show.
   */
  /(^|\/)(?=[^/]*\.(json|ya?ml|toml|ini|conf|cfg)$)[^/]*?(auth|creds?|credentials?|tokens?|secrets?)/i,
  /\.tfvars(\.json)?$/,
  /(^|\/)id_(rsa|ed25519|ecdsa|dsa)$/,
  /\.(pem|key)$/,
];

/**
 * `[security] credentials_dir`, wherever the operator put it — set once at boot (`childEnvFor`).
 *
 * The name patterns above catch the default and the usual `.credentials`; this catches a directory
 * called anything at all, which matters now that HOME is readable by path and is where one might live.
 */
let credentialsDir: string | null = null;

export function setCredentialsDir(dir: string): void {
  credentialsDir = dir.replace(/(?<!\/)\/+$/, "");
}

/** `[daemon] data_dir`, set once at boot: where the store and the control token are, as the operator wrote it and as the disk knows it. */
let dataDirs: readonly string[] = [];

export function setDataDir(dir: string): void {
  const written = dir.replace(/(?<!\/)\/+$/, "");
  dataDirs = [...new Set([written, realPath(written)])];
}

export function credentialKind(path: string): CredentialKind | null {
  if (OWN.some((pattern) => pattern.test(path))) return "own";
  if (credentialsDir && path.startsWith(`${credentialsDir}/`)) return "own";
  if (ENV.test(path) && !ENV_TEMPLATE.test(path)) return "env";
  if (!CREDENTIAL.some((pattern) => pattern.test(path))) return null;
  return path.endsWith(".key") && isKeynote(path) ? null : "credential";
}

/**
 * Whether a file with this text in it is one of credentials, for whoever would refuse it for that. By its name alone, but
 * for one whose name says little (`saysLittle`): that one is where a value of it would be hidden, or looks like a key.
 */
export function holdsCredentials(path: string, text: string): boolean {
  if (credentialKind(path) === null) return false;
  if (!saysLittle(path)) return true;
  // Saved with two bytes for a letter, every second one of a login's is a zero, and nothing in it is found.
  const plain = text.replaceAll("\0", "");
  return credentialValues(path, plain).length > 0 || looksHeld(plain);
}

/** Apple's Keynote ends its documents in `.key` too: a zip, or a folder. One that cannot be looked at stays a key. */
function isKeynote(path: string): boolean {
  if (!isAbsolute(path)) return false;
  return statFile(path)?.isDirectory === true || String.fromCharCode(...(readHeadSync(path, 4) ?? [])) === "PK\x03\x04";
}

export function ownSecretRefusal(raw: string): string {
  return (
    `\`${raw}\` is one of Nouride's own secrets (the secret store, the control token or the credentials directory). ` +
    "No task needs it read: a command gets a credential through the agent's `exec_secrets`, or by path from `$NOURIDE_CREDENTIALS_DIR`."
  );
}

/** Why `send` will not send one: bytes on a chat platform cannot be masked. */
export function credentialSendRefusal(raw: string): string {
  return (
    `\`${raw}\` holds credentials, and a file sent to a chat goes as it is: nothing can mask it there. ` +
    "If the person needs it, tell them where it is on this machine. If they need what is in it, send a copy" +
    " without the values (`sed -E 's/=.+/=<set>/' .env > \"$TMPDIR/env-names.txt\"`)."
  );
}

/**
 * Words that make a key's value a secret — matched on the words of the name, so `AUTHOR` and
 * `SESSION_TIMEOUT` stay readable while `authToken`, `DB_PASSWORD` and kube's `client-key-data` do not.
 */
const SECRET_WORDS = new Set(["pass", "password", "passwd", "passphrase", "pwd", "secret", "token", "apikey", "key", "auth", "credential", "credentials", "cookie", "signature", "salt", "bearer", "dsn", "private", "jwt"]);

function keyWords(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/);
}

function isSecretKey(name: string): boolean {
  return keyWords(name).some((word) => SECRET_WORDS.has(word));
}

/**
 * A plain address under a name for one — `token_uri`, `AUTH_URL` — is where a credential is sent, not the credential:
 * Google's login files carry three, the same for every account, and taken for secrets they were masked out of every
 * mention of Google's sign-in. One with a password, a query or a fragment in it is not plain.
 */
function isAddress(key: string, value: string): boolean {
  return ["uri", "url", "uris", "urls", "endpoint"].includes(keyWords(key).at(-1) ?? "") && /^[a-z][a-z0-9+.-]*:\/\/[^\s@?#]+$/i.test(value);
}
/** A value that is plainly not a secret yet: empty, a reference to another variable, a placeholder. */
const PLACEHOLDER = /^(|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|<[^>]*>|x{3,}|\*+|changeme|your[-_].*|null|none|true|false)$/i;
/** `KEY=value` (the key may hold a colon, as `.npmrc`'s `//host/:_authToken` does), then `key: value`. */
const ASSIGNMENTS = [/^(\s*(?:export\s+)?["']?([^\s"'=#]+?)["']?\s*=\s*)(.*)$/, /^(\s*["']?([^\s"'=:#]+)["']?\s*:\s*)(.*)$/];

/** `KEY="one` … `two"`: a value quoted over several lines, with one quote or with three, up to the one that closes it. */
const OVER_LINES = /^([ \t]*(?:export[ \t]+)?([^\s"'=#]+)[ \t]*=[ \t]*)("""|'''|["'])((?:(?!\3)[^\\\n]|\\.)*\n(?:(?!\3)[^\\]|\\[\s\S])*)\3/gm;

/**
 * The file with its secret values hidden, and a line saying how many — or the text unchanged when it is
 * not a credential file. Line count is kept, so an `offset` the agent computes still lands where it meant.
 */
export function maskCredentials(path: string, text: string): { text: string; note: string } {
  return hideValues(path, text);
}

/**
 * The secret values a credential file holds, read the way `maskCredentials` hides them — what a command that names the
 * file is masked of (`valuesForCommand`), so `cat .env` through `exec` shows what `read` shows.
 */
export function credentialValues(path: string, text: string): string[] {
  const values: string[] = [];
  hideValues(path, text, (value) => values.push(value));
  return values;
}

/**
 * Every value of every credential file a command names, by a label that says where it came from (`.env#1`) — read
 * here, for the command's output to be masked of them (`exec`). The words of its command line are tried as paths, the
 * way the classifier finds one (`classifySensitivePath`): `cat .env`, `. ./.env`, `python3 -c "open('.env')"`. A file
 * that is not there, or too big to be one, gives nothing, and nor does a folder: a Python project's is often `.env`.
 * `unread`: why the command is not run, where a file it may read is one whose values nobody here can say.
 */
export async function valuesForCommand(argv: readonly string[], cwd: string, ctx: Pick<ToolContext, "agentId" | "privateDir" | "ownCliTool">): Promise<{ values: Record<string, string>; unread?: string }> {
  const { values, add } = labelled();
  let looked = 0;
  for (const path of credentialFilesNamed(argv, cwd, ctx)) {
    if (++looked > MOST_NAMED) return { values, unread: `what credential files hold is masked in what a command prints, and this line may read more than ${MOST_NAMED} of them: split it` };
    const file = statFile(path);
    if (file && (file.isDirectory || file.size > LARGEST)) continue;
    let text: string | null;
    try {
      text = readTextFileSync(path);
    } catch (err) {
      try {
        text = await readByItself(path, file !== null, err, ctx.agentId);
      } catch (why) {
        return { values, unread: `what a credential file holds is masked in what a command prints, and this one could not be read for that: ${why instanceof Error ? why.message : String(why)}` };
      }
    }
    if (text !== null) for (const value of credentialValues(path, text)) add(path, value);
  }
  return { values };
}

/** Values by a label that says where each came from. Numbered over all of them: two files of one name are two. */
function labelled(): { values: Record<string, string>; add: (path: string, value: string) => void } {
  const values: Record<string, string> = {};
  let held = 0;
  return { values, add: (path, value) => (values[`${basename(path)}#${(held += 1)}`] = value) };
}

/** Each path a command may read a credential file at, by its words alone, and no more than one past `MOST_NAMED`. */
export function* credentialFilesNamed(argv: readonly string[], cwd: string, ctx: Pick<ToolContext, "privateDir" | "ownCliTool">): Generator<string> {
  const home = homeOf(ctx);
  // Relative to where it runs, and to wherever it `cd`s first: `cd app && cat .env` reads app's.
  const bases = [...new Set([cwd, ...workingDirs(argv, cwd, home)])];
  const named = new Set<string>();
  for (const word of commandWords(argv)) {
    // Most words are no such name in any folder. Each was held against every folder of the line, which took minutes.
    if (!TELLING_FOLDERS.some((folder) => credentialKind(`${folder}/${basename(word)}`))) continue;
    for (const base of bases) {
      const path = pathFrom(base, word, home);
      const kind = credentialKind(path);
      if ((kind !== "env" && kind !== "credential") || named.has(path)) continue;
      named.add(path);
      yield path;
      if (named.size > MOST_NAMED) return;
    }
  }
}

/** The home folder a command of an agent's has: its own folder where it has a user of its own. */
export function homeOf(ctx: Pick<ToolContext, "privateDir" | "ownCliTool">): string | undefined {
  return !ctx.ownCliTool && ctx.privateDir && agentCommandsHaveOwnUsers() ? ctx.privateDir : process.env.HOME;
}

/** The folders that make one of a name that is none by itself: `config` is a credential file in `.kube` alone. */
const TELLING_FOLDERS = [".kube", ".docker", "gh"];
/** So many credential files of one line are looked for: many times what anybody names in one. */
const MOST_NAMED = 1_000;

/** A credential file is small. What is longer is none, whatever it is called. */
const LARGEST = 256 * 1024;

/**
 * A credential file the daemon could not read, as `err` says: read as its agent where that is a matter of rights, since
 * `chmod 600 .env` is what every guide says to do. Null where the command cannot read it either, or nothing is there.
 */
async function readByItself(path: string, there: boolean, err: unknown, agent: string): Promise<string | null> {
  const { code } = err as { code?: string };
  if (code !== "EACCES" && code !== "EPERM") {
    if (there) throw err;
    return null;
  }
  const text = await readTextAsAgent(agent, path, LARGEST + 1);
  return text !== null && text.length > LARGEST ? null : text;
}

/**
 * What a word of a command line names, by its name alone — no disk asked, since the file may be on another host
 * (`ssh box "cat /srv/app/.env"`, 2026-10-21). `file` for a credential file, `template` for an env file that only shows
 * what to fill in (`.env.example`), null for anything else. An env file only by its own name — `.env`, `.env.production`
 * — and not `process.env` in a script: `read` can ask the disk whether `prod.env` is a file; a name elsewhere cannot.
 * A pattern that begins as such a name does is one: `cat .env*` prints what `cat .env` prints.
 */
export function namedCredential(word: string): "file" | "template" | null {
  if (ENV_FILE_NAME.test(word)) return ENV_TEMPLATE.test(word) ? "template" : "file";
  // Not `credentialKind` alone: it reads `secrets.env` as an env file first, and an env file goes by the rule above.
  return credentialKind(word) === "own" || CREDENTIAL.some((pattern) => pattern.test(word)) || standsForOne(word.slice(word.lastIndexOf("/") + 1)) ? "file" : null;
}

/** What a pattern is tried with: the names of credential files that begin in a way of their own. */
const PLAIN_NAMES = [".env", ".env.local", ".envrc", ".netrc", ".npmrc", ".pgpass", ".pypirc", ".vault-token", "credentials", "secrets.env", "secrets.txt", "id_rsa", "id_ed25519"];

/**
 * Whether a pattern stands for one of them. Only where its own letters say so: `*` and `*.json` take one in as they take
 * in everything, and a search for `secrets.*` is no file. What lies where it runs is not asked: it may run elsewhere.
 */
function standsForOne(part: string): boolean {
  const said = /^(\.[a-z][\w.-]*|\w{2,}[\w-])[*?[]/i.exec(part)?.[1];
  return said !== undefined && PLAIN_NAMES.some((name) => name.startsWith(said) && completesTo(part, name));
}

/** Whether a file a search found something in is one of credentials. Not a JSON or YAML one: `locales/en/auth.json` is a list of words. */
export function foundInCredentials(file: string): boolean {
  return credentialKind(file) !== null && !CONFIG_FORMAT.test(file);
}

const ENV_FILE_NAME = /(^|\/)(\.env(\.[^/]+)?|\.envrc)$/;

/** A word with the home folder in its place, where it begins with it as a shell reads one: `~/x`, `$HOME/x`. And `$PWD/x` and `~+/x` as `./x`. */
export function withHome(word: string, home?: string): string {
  if (!/^[~$]/.test(word)) return word;
  const here = word.replace(/^(?:\$PWD|\$\{PWD\}|~\+)(?=\/|$)/, ".");
  return home ? here.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, () => home) : here;
}

/** A path as a shell would read it from `base`. */
export function pathFrom(base: string, word: string, home?: string): string {
  const said = withHome(word, home);
  return isAbsolute(said) ? said : join(base, said);
}

/** Every directory a command moves into with `cd` or `pushd`, in order — what its later words are relative to. */
function workingDirs(argv: readonly string[], cwd: string, home?: string): string[] {
  const dirs: string[] = [];
  let dir = cwd;
  for (const segment of commandSegments(argv) ?? looseSegments(argv)) {
    if (!((segment[0] === "cd" || segment[0] === "pushd") && segment[1] && segment[1] !== "-")) continue;
    const to = pathFrom(dir, segment[1], home);
    if (to.length <= LONGEST_PATH) dirs.push((dir = to));
  }
  return dirs;
}

/** The words of a command line that could be paths — inside a `-c` script too, split where a path cannot go on. */
export function commandWords(argv: readonly string[]): string[] {
  // Split at its brackets, `${HOME}/x` would be a path of its own, `/x`.
  return [...new Set(argv.join(" ").replaceAll("${HOME}", "$HOME").replaceAll("${PWD}", "$PWD").split(/[\s"'`;&|<>(){}=,@]+/))].filter((word) => word && !word.startsWith("-"));
}

/**
 * Why a command is refused for what it would have read of this daemon's own secrets, or null: the store, a copy of it,
 * its key, the control token. `exec` refuses such a command at every approval level, `trusted` included: the store holds
 * every credential the daemon has and the token is the key to its control API, so no task needs either read, and a prompt
 * for one would only teach a person to wave it through.
 *
 * By their names, by a pattern the shell completes to one, and by a program that is given the folder they are in
 * (`@nouride/policy` own-secrets). A link in the agents' workspace is followed where its name stands or a pattern takes
 * it in, and for an app where all of the folder it is in is read. A path a script builds as it runs gets past this, as
 * it gets past every check on a command line. What the store holds is masked out of every tool's result regardless
 * (`ownSecretValues`, `tools/registry.ts`), and where each agent is its own user the system keeps these files closed to it.
 */
export function ownSecretRead(argv: readonly string[], cwd: string, ctx: Pick<ToolContext, "app" | "ownCliTool" | "privateDir">): string | null {
  // A link where it runs, or anywhere in the agents' workspace: what they can put there. A look elsewhere can wait on a
  // disk that is away.
  const workspace = ctx.privateDir ? dirname(dirname(ctx.privateDir)) : cwd;
  const reached = ownSecretReached(argv, cwd, {
    folders: dataDirs,
    names: (folder) => (dataDirs.includes(folder) ? listDir(folder).map(({ name }) => name) : []),
    env: { ...(process.env.HOME ? { HOME: process.env.HOME } : {}), ...(credentialsDir ? { NOURIDE_CREDENTIALS_DIR: credentialsDir } : {}) },
    forApp: ctx.app !== undefined,
    links: { in: cwd.startsWith(`${workspace}/`) ? workspace : cwd, at: linkAt, names: namesIn, among: linksIn },
  });
  // The daemon's own command line may be given its folder: it reads what it does there by itself.
  if (!reached || (ctx.ownCliTool && reached.how !== "is")) return null;
  if (reached.how === "unread") return "it is too long to be read to its end before it runs: split it, or write a part of it to a file first";
  const what = "Nouride's own secrets (the secret store, its key or the control token), which no command may read, at any approval level";
  const path = `\`${clip(reached.path, 200)}\``;
  if (reached.how === "holds") return `${path} holds ${what}. Name the file or the folder in it that you need`;
  if (reached.how === "beside") {
    return `${path} is, or may be, in or around the folder of ${what}. An app's command that goes there says every path in full: with a variable, a \`cd\` in a loop, or a path handed from one command to the next, nobody can tell what it opens`;
  }
  return (
    `${path} ${reached.how === "is" ? "is" : "takes in"} one of ${what}. ` +
    "A command uses a credential by name instead: the agent's `exec_secrets`, a `$TMP_SECRET_…` handle, or a file in `$NOURIDE_CREDENTIALS_DIR`"
  );
}

/**
 * Every secret value in the files this daemon keeps its own in — the control token, and each file in the credentials
 * directory — by a label that says where it came from (`tokens.json#2`): what every tool's result and everything that
 * leaves the daemon is masked of, with the store's values (0.7.17). A command may use these files by path; what it
 * prints of them comes back masked. A file is read again only when it changes — an OAuth cache is rewritten on every
 * refresh, and the new token is the one to mask.
 */
export function ownSecretValues(): Record<string, string> {
  const { values, add } = labelled();
  const files = [...dataDirs.slice(0, 1).map((dir) => join(dir, ".control-token")), ...(credentialsDir ? filesUnder(credentialsDir, 3) : [])];
  for (const path of files) for (const value of valuesOfFile(path)) add(path, value);
  return values;
}

const fileValues = new Map<string, { stamp: string; values: string[] }>();

/** What one of those files holds, read as a credential file whatever it is called: the directory says it is one. */
function valuesOfFile(path: string): string[] {
  const stat = statFile(path);
  if (!stat || stat.isDirectory || stat.size > LARGEST) return [];
  const stamp = `${stat.mtimeMs}:${stat.size}`;
  const cached = fileValues.get(path);
  if (cached?.stamp === stamp) return cached.values;
  const values: string[] = [];
  try {
    hideValues(path, readTextFileSync(path), (value) => values.push(value), ENV.test(path) ? "env" : "credential");
  } catch {
    // Unreadable to the daemon is unreadable to its commands too: nothing of it can come back.
  }
  fileValues.set(path, { stamp, values });
  return values;
}

/** The files under a directory, a few levels down and a few hundred at most: a credentials directory is small. */
function filesUnder(dir: string, depth: number): string[] {
  const files: string[] = [];
  for (const entry of listDir(dir)) {
    if (files.length >= 256) break;
    const path = join(dir, entry.name);
    if (!entry.isDirectory) files.push(path);
    else if (depth > 1) files.push(...filesUnder(path, depth - 1));
  }
  return files;
}

/** `lies`: what the file is by where it lies, whatever it is called. */
function hideValues(path: string, text: string, seen?: (value: string) => void, lies?: "env" | "credential"): { text: string; note: string } {
  const kind = lies ?? credentialKind(path);
  if (kind === null || kind === "own") return { text, note: "" };
  let hidden = 0;
  // Of a page's words, `"password": "Password"` is one to read, and "your password again" is no login's `password again`.
  const page = lies === undefined && saysLittle(path);
  const isSecret = (key: string, value: string, all: string, at: number) => isSecretKey(key) && !PLACEHOLDER.test(value) && !isAddress(key, value) && !(page && isWords(value) && !besideAccount(all, at));
  const hide = (value: string) => {
    hidden += 1;
    seen?.(value);
    return `<hidden, ${value.length} chars>`;
  };

  let out = swapKeyBlocks(text, (block) => {
    hidden += 1;
    // The block, and each line of it: a print of part of a key is as much a leak as the whole. In a JSON file the key is
    // one string with its line breaks written `\n`, and a program that loads the file prints the key itself.
    const key = block.replace(/\\n/g, "\n").replace(/\\\//g, "/");
    for (const form of new Set([block, key])) seen?.(form);
    for (const line of key.match(/^(?!-----).{16,}$/gm) ?? []) seen?.(line);
    return block.replace(/^(?!-----).+$/gm, "[private key hidden]");
  });
  // `scheme://user:password@host`: the password, wherever it sits — an `.env` DSN, `.git-credentials`. Looked for from
  // its `://`: a scheme may hold a dash or a dot, and a long run of those was tried again from each.
  out = out.replace(/(:\/\/[^\s:/@'"]*:)([^\s@/'"]+)(?=@)/g, (_m, head: string, secret: string) => `${head}${hide(secret)}`);
  // JSON pairs wherever they are — a login file is often one minified line, which the line pass below,
  // reading `key: value` from the start of a line, never sees into.
  out = out.replace(/"([^"\\]+)"(\s*:\s*)"((?:[^"\\]|\\.)*)"/g, (whole, key: string, colon: string, value: string, at: number, all: string) =>
    isSecret(key, value, all, at) ? `"${key}"${colon}"${hide(value)}"` : whole,
  );
  // `.netrc`: `machine x login y password z`, on one line or several.
  out = out.replace(/\b(password|passwd)(\s+)(\S+)/g, (whole, word: string, space: string, secret: string) =>
    page || secret.startsWith("<hidden") ? whole : `${word}${space}${hide(secret)}`,
  );

  // Before the lines are read one by one: of a value over several, only the first stands beside its key.
  out = out.replace(OVER_LINES, (whole, head: string, key: string, quote: string, value: string) => {
    if (!isSecretKey(key) || value.includes("[private key hidden]")) return whole;
    hidden += 1;
    seen?.(value);
    // Each line by itself too: a command may print one of them.
    const lines = value.split(/(\r?\n)/).map((line, at) => {
      if (at % 2 === 1) return line;
      if (line.trim() !== "") seen?.(line);
      return `<hidden, ${line.length} chars>`;
    });
    return `${head}${quote}${lines.join("")}${quote}`;
  });

  const all = out;
  let from = 0;
  out = all
    .split("\n")
    .map((line) => {
      const at = from;
      from += line.length + 1;
      const match = ASSIGNMENTS.map((pattern) => pattern.exec(line)).find((found) => found !== null);
      if (!match || /^\s*[#;]/.test(line) || !isSecretKey(match[2] ?? "")) return line;
      const value = match[3] ?? "";
      const quoted = /^(["'])(.*)\1(,?)\s*$/.exec(value);
      const bare = quoted ? (quoted[2] ?? "") : value.replace(/,\s*$/, "").trim();
      if (/^["']*<hidden/.test(bare) || !isSecret(match[2] ?? "", bare, all, at)) return line;
      return quoted ? `${match[1]}${quoted[1]}${hide(bare)}${quoted[1]}${quoted[3]}` : `${match[1]}${hide(bare)}${value.trimEnd().endsWith(",") ? "," : ""}`;
    })
    .join("\n");

  // A file that is one bare token — `.vault-token`, a key file — has no key name to go by. Not a config
  // format: a minified JSON file is one long word too, and its keys were read above.
  if (kind === "credential" && hidden === 0 && !CONFIG_FORMAT.test(path) && /^\s*\S{16,}\s*$/.test(out)) out = hide(out.trim());
  if (hidden === 0) return { text: out, note: "" };
  return {
    text: out,
    note:
      kind === "env"
        ? `\n[${hidden} secret ${plural(hidden, "value")} hidden, so they stay out of this conversation. A command uses them without printing them: \`set -a; . ${path}; set +a; <command>\`.]`
        : `\n[${hidden} secret ${plural(hidden, "value")} hidden, so they stay out of this conversation. The program that needs them reads this file itself.]`,
  };
}

/**
 * Every value the daemon holds, for `send`: the store's, its own (the control token, the credentials folder's
 * files) and what was sent in chat. With the store's alone, a key copied from the credentials folder into a text file
 * was sent as it was.
 */
export function everyDaemonValue(store: () => Record<string, string>, own?: () => Record<string, string>, held?: { values(): Record<string, string> }): () => Record<string, string> {
  return () => ({ ...store(), ...own?.(), ...held?.values() });
}

/**
 * Whether a file sent to a chat holds a credential, which nothing can mask once it is there: one of the agent's, as its
 * commands' output is masked; or one of the daemon's (those worth masking, `egressValues`), matched whole, as everything
 * leaving the daemon is. Matched by its first characters, a key in the credentials folder (kept whole by `hideValues`)
 * refused every file holding any PEM block, a public certificate's too. Each set on its own: merged by name, a variable
 * of the agent's named as one of the daemon's hid its value.
 */
export function holdsCredential(text: string, agentEnv: Record<string, string> | undefined, daemon: Record<string, string> | undefined): boolean {
  if (agentEnv && containsSecret(text, agentEnv)) return true;
  return daemon !== undefined && maskSecrets(text, egressValues(daemon), { whole: true }) !== text;
}
