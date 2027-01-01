/**
 * A command that prints credentials — a credential file, here or on another host, or an environment — and what its
 * output becomes: every value a `$TMP_SECRET_…` handle, held for its conversation the way a credential sent in chat is
 * (`tools/held-secrets.ts`). So the agent can still use one, `psql "$TMP_SECRET_…"`, and never sees it.
 *
 * Found live (2026-10-21): `ssh host "cat /srv/app/.env"` put a database password into the
 * conversation and the stored session. Never refused, by design: the agent needs to know which variables are
 * set and where things point, and a refusal sends it to a less careful way of reading the same file. Masked instead,
 * in the output as it streams, before anything keeps it: the spill file, the result, the session, the record.
 *
 * Where there is no conversation to hold a handle in, the value is masked as `[REDACTED:<key>]` — never left.
 */

import { PrintedCredentials, type PrintedKind, type TransientSecrets } from "@nouride/secrets";
import type { TextFilter } from "@nouride/runtime";
import { plural, type ToolContext } from "@nouride/shared";
import { holdsInOrder } from "@/commons/in-order.ts";
import { commandWords, foundInCredentials, namedCredential } from "./credential-files.ts";
import { secretScope } from "./held-secrets.ts";

/** What printed it: its kind, the file or command by name, and the host it was on when an `ssh` says. */
export interface PrintedSource {
  kind: PrintedKind;
  name: string;
  host?: string;
  /** What the command line says, a path and an address by their parts too (`saysNothingOfIt`). */
  words: ReadonlySet<string>;
}

const DOCKER_INSPECT = /\b(?:docker|podman)\s+(?:container\s+)?inspect\b/;
const KUBE_SECRET = [/\bkubectl\b/, /\bget\s+secrets?\b/, /(?:-o\s*|--output[=\s]+)(?:yaml|json)\b/];
/** A search, which puts the name of a file before each line it found there. */
const SEARCHES = /(?:^|[\s;&|("'`/])(?:[efz]?grep|rg|ag|ack)\s/;
/** `ssh`'s options that take a value: the host is the first word after them. */
const SSH_VALUE_OPTIONS = new Set(["-p", "-i", "-l", "-o", "-J", "-F", "-E", "-c", "-m", "-b", "-L", "-R", "-D", "-S", "-W", "-w", "-Q", "-O", "-B", "-e", "-I"]);
/** The password in `scheme://user:password@host` — what a URL value holds that must be masked in any piece of it. */
const URL_PASSWORD = /^[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:([^\s@/]+)@/i;

/** What a program was told to reach, where its message says it: any word at all, so it is judged as the words around it are. */
const HOST = "['`]?\\[?([^\\s'`\\]]+)\\]?(?::\\d+)?['`]?";
/** How the system, a shell, `ssh` and `sudo` say that something could not be opened, reached or done. */
const FAILED = new RegExp(
  [
    "no such file(?: or directory)?|script not found|could not access|permission denied|(?:is|not) a directory|operation not permitted|read-only file system",
    `connect to host ${HOST} port \\d+|could not resolve host(?:name)?:? ${HOST}|could not connect to server|connection (?:refused|timed out|closed|reset by peer)|no route to host|network is unreachable`,
    `name or service not known|no address associated with hostname|temporary failure in name resolution|permanently added ${HOST} \\((?:ed25519|ecdsa|rsa|dsa)(?:-sk)?\\) to the list of known hosts`,
    "a password is required|a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper",
    'the "no new privileges" flag is set, which prevents sudo from running as root|if sudo is running in a container, you may need to adjust the container configuration to disable the flag',
    "setlocale: lc_[a-z]+: cannot change locale \\((?:c|posix|[a-z]{2,3}_[a-z]{2})(?:\\.(?:utf-?8|iso-?8859-?\\d+))?(?:@[a-z]+)?\\)|setting locale failed",
  ].map((said) => `\\b(?:${said})`).join("|"),
  "gi",
);
/** And the words programs put around it. */
const AROUND = new Set(
  "a access after at can cannot changing connect connection copy could directory eacces eisdir enoent eperm errno error execute failed fatal file for from ignored in input line ms not of on open opening operation output ownership permissions port read reading remove run server setting standard stat statx t target the times to touch warning while write writing".split(" "),
);
/** A shell's own line on a program that is not installed. */
const NOT_INSTALLED = /^(?:line )?(?:\d+: )?(\S+): (?:command )?not found$/;
/** A whole number, which is never held (`plainValue`), an address, and the dashes and dots between words. */
const NUMBER = /^(?:[-.]*|-?\d+|\d{1,3}(?:\.\d{1,3}){3})$/;
/** What `stat` prints of a file after its name: its size, where it lies, who may open it, when it changed. */
const STAT =
  /^(?:\d+\s+Blocks: \d+\s+IO Block: \d+\s+(?:regular (?:empty )?file|directory|symbolic link|(?:block|character) special file|fifo|socket)|[\da-f]+[,h/][\w/]*\s+Inode: \d+\s+Links: \d+|\(\d{4}\/[\w-]{10}\)\s+Uid: \(\s*\d+\/\s*\S+\)\s+Gid: \(\s*\d+\/\s*\S+\)|\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+ [+-]\d{4})$/;

/**
 * What a command prints that is credentials, or null. Read from its words — a `-c` script, an `ssh host "…"`, a
 * `pct exec … --`, a `docker exec`, a `kubectl exec … --` and a `sudo` included, since all of it is text in argv.
 * A credential file first; an environment dump; `docker inspect`; a Kubernetes Secret; a search, by the files it says it
 * found something in; a template last — what only shows what to fill in gets the shapes and nothing by its key.
 */
export function printedSource(argv: readonly string[]): PrintedSource | null {
  argv = argv.map(withoutWrittenHeredocs);
  const text = argv.join(" ");
  const host = sshHost(text);
  const said = commandWords(argv);
  const at = (kind: PrintedKind, name: string): PrintedSource => ({ kind, name, ...(host ? { host } : {}), words: withParts(said) });
  // A word with a backslash is a pattern, not a path: `grep -iE 'credential|\.env|\.key|token'`, split at its `|`, gave
  // `\.key`, and every `key: value` line the command printed was masked — `git log`'s "feat: …" among them (2026-10-23).
  const words = said.filter((word) => !word.includes("\\"));
  const file = words.find((word) => namedCredential(word) === "file");
  // Named only inside a script the command runs, the file is used, not printed: what comes out is what it fetched.
  if (file) return at(commandWords(argv.map(withoutScripts)).includes(file) ? "file" : "script", file);
  const dump = text.split(/[;&|\n"'`()]+/).map(envDump).find(Boolean);
  if (dump) return at("env", dump);
  if (DOCKER_INSPECT.test(text)) return at("docker-inspect", "docker inspect");
  if (text.split(/[;&|]/).some((command) => holdsInOrder(command, ...KUBE_SECRET))) return at("kube-secret", "kubectl get secret");
  if (SEARCHES.test(text)) return at("search", "a search");
  const template = words.find((word) => namedCredential(word) === "template");
  return template ? at("template", template) : null;
}

/** What a command ends by printing the environment with: `env`, `printenv`, `printenv HOME PATH`. Read from its end, once. */
function envDump(command: string): string | undefined {
  let dump: string | undefined;
  let names = true;
  let options = true;
  for (const word of command.split(/\s+/).filter(Boolean).reverse()) {
    if ((names && word === "printenv") || (options && word === "env")) dump = word;
    names &&= /^[A-Za-z_]\w*$/.test(word);
    options &&= /^-[0-9A-Za-z-]+$/.test(word);
    if (!names && !options) break;
  }
  return dump;
}

/** An interpreter given its script in the command line: `python3 - <<'EOF'`, `node <<EOF` — the delimiter. */
const SCRIPT_HEREDOC = /(?<=\b(?:python[\d.]*|node|bun|deno|ruby|perl|php)\b[^\n<]*)<<-?\s*(['"]?)([A-Za-z_]\w*)\1/;
/** The same with its script as an argument: `python3 -c "…"`, `node -e '…'`. */
const SCRIPT_INLINE = /\b(?:python[\d.]*|node|bun|deno|ruby|perl|php)\s+(?:-\w+\s+){0,30}-[ce]\s+(["'])[\s\S]*?\1/g;

/**
 * A command line without the scripts it hands an interpreter — their heredoc bodies and their `-c`/`-e` strings. What is
 * left is what the shell itself runs: a credential file named there is printed (`cat`, `head`, `jq`); one named only in
 * a script is a file the script uses (`printedSource`).
 */
function withoutScripts(command: string): string {
  const inline = command.replace(SCRIPT_INLINE, "");
  if (!inline.includes("<<")) return inline;
  const kept: string[] = [];
  let end: string | null = null;
  for (const line of inline.split("\n")) {
    if (end !== null) {
      if (line.trim() === end) end = null;
      continue;
    }
    kept.push(line);
    const heredoc = SCRIPT_HEREDOC.exec(line);
    if (heredoc) end = heredoc[2] ?? null;
  }
  return kept.join("\n");
}

/** A heredoc `cat` or `tee` writes to a file: `cat > f <<X`, `cat <<'X' > f`, `tee [-a] f <<X` — the delimiter. */
const WRITES_HEREDOC = /(?:^|[;&|]\s*)(?:cat\b[^\n<]*<<-?\s*(['"]?)([A-Za-z_]\w*)\1[^\n|]*$|tee\s+(?:-a\s+)?[^\s<-][^\n<]*<<-?\s*(['"]?)([A-Za-z_]\w*)\3[^\n|]*$)/;

/**
 * A command line without the bodies of the heredocs it writes to files. Such a body is the file's text, not a path the
 * command reads: a flyer's LaTeX saying "credentials", written with `cat << 'EOF' > flyer.tex`, made `credentials` a
 * credential file, and every `note: …` line tectonic printed was masked (0.8.12, live). Only a body `cat` sends to a
 * file (`>` on its line) or `tee` writes: one piped to a shell or an interpreter, or fed to one, is a script, and its
 * words still count. The line that starts it stays, so a credential file a heredoc writes is still named.
 */
function withoutWrittenHeredocs(command: string): string {
  if (!command.includes("<<")) return command;
  const kept: string[] = [];
  let end: string | null = null;
  for (const line of command.split("\n")) {
    if (end !== null) {
      if (line.trim() === end) end = null;
      continue;
    }
    kept.push(line);
    const heredoc = WRITES_HEREDOC.exec(line);
    if (heredoc && (heredoc[4] !== undefined || line.includes(">"))) end = heredoc[2] ?? heredoc[4] ?? null;
  }
  return kept.join("\n");
}

/** The host an `ssh` in the command line reaches, without its user — what a handle's label says the file was on. */
function sshHost(text: string): string | undefined {
  const tokens = text.split(/\s+/).map((token) => token.replace(/^["']+|(?<!["'])["']+$/g, ""));
  const ssh = tokens.findIndex((token) => /(^|\/)ssh$/.test(token));
  if (ssh === -1) return undefined;
  for (let i = ssh + 1; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (SSH_VALUE_OPTIONS.has(token)) i += 1;
    else if (!token.startsWith("-") && token) return token.replace(/^[^@]*@/, "");
  }
  return undefined;
}

const lastPart = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
/** Each word and what it is put together of: the folders of a path, the host of an address. */
const withParts = (words: readonly string[]): Set<string> => new Set([...words, ...words.flatMap((word) => word.split(/[/:?#[\]]+/))].filter(Boolean));

/** The same source once `line` was typed after it, in a session: what it says is no news from then on. */
export function printedAfter(source: PrintedSource, line: string): PrintedSource {
  return { ...source, words: new Set([...source.words, ...withParts(commandWords([line]))]) };
}

/**
 * Whether what stands after a word and a colon is no value but a program's own line on the file, or on what went wrong:
 * `cat: .env: No such file or directory`, `ssh: connect to host box port 22: Connection refused`, `stat`'s table. Read as
 * `key: value`, a file that was not there came back as a credential held for an hour, and its own path was masked out of
 * everything said after it. Only where the line gives nothing away: beside the system's words it holds words of the
 * command line and names of credential files. A shell that reads a broken `.env` prints a piece of a value in the same
 * place (`line 3: horse: command not found`), and that goes.
 */
function saysNothingOfIt(value: string, { name, words }: PrintedSource): boolean {
  if (value === name || STAT.test(value)) return true;
  const missing = NOT_INSTALLED.exec(value)?.[1];
  if (missing) return words.has(missing);
  const rest = value.replace(FAILED, " $1 $2 $3 ");
  if (rest === value) return false;
  return rest
    .split(/[\s"'`‘’“”()[\],;]|:(?=[\s:]|$)/)
    .every((word) => NUMBER.test(word) || AROUND.has(word.toLowerCase()) || words.has(word) || words.has(lastPart(word)) || namedCredential(word) !== null);
}

/** Where its values came from, as a handle's label says it: `DB_URL in proxmox:/root/nougate/.env`. */
function labelFor(source: PrintedSource, key: string): string {
  if (source.kind === "file" || source.kind === "template" || source.kind === "script") return `${key} in ${source.host ? `${source.host}:` : ""}${source.name}`;
  return `${key} from ${source.name}${source.host ? ` on ${source.host}` : ""}`;
}

export interface PrintedOutput {
  /** A filter for one stream of the output — stdout and stderr each take one; they share the handles and the count. */
  filter(): TextFilter;
  /** The line the result ends with, saying what was swapped and how to use it — null when nothing was. */
  note(): string | null;
}

/**
 * The filter for one command's output. `held` and the call's conversation hold the handles; `known` are the values the
 * daemon already masks by name — the store's, the agent's own — which keep that mask rather than gaining a handle.
 */
export function printedOutput(
  source: PrintedSource,
  o: { held: TransientSecrets | undefined; ctx: Pick<ToolContext, "gatewayId" | "chatId" | "senderId"> & Partial<Pick<ToolContext, "gateway" | "chatType">>; known: Record<string, string> },
): PrintedOutput {
  const scope = o.held && o.ctx.gatewayId && o.ctx.chatId ? secretScope(o.ctx) : null;
  const knownBy = new Map(Object.entries(o.known).filter(([, value]) => value.length >= 6).map(([name, value]) => [value, name]));
  const swapped = new Set<string>();
  const swap = (value: string, key: string): string => {
    if (saysNothingOfIt(value, source)) return value;
    const name = knownBy.get(value);
    if (name) return `[REDACTED:${name}]`;
    const out = scope && o.held ? o.held.hold(value, { scope, label: labelFor(source, key), from: o.ctx.senderId || "a command" }) : `[REDACTED:${key}]`;
    swapped.add(out);
    // A URL is masked only where it appears whole (`secret-mask.ts`: its start is every URL's start), so the password
    // inside it is held on its own too: `${DB_URL%%@*}` printed the scheme, the user and the password, and nothing
    // matched. Not counted in the note — it is the same credential, and no command needs its handle.
    const password = URL_PASSWORD.exec(value)?.[1];
    if (scope && o.held && password && password.length >= 4 && password !== value) {
      o.held.hold(password, { scope, label: `${labelFor(source, key)} (its password)`, from: o.ctx.senderId || "a command" });
    }
    return out;
  };
  const where = source.host ? `${source.host}:${source.name}` : source.name;
  return {
    filter: () => new PrintedCredentials(source.kind, swap, foundInCredentials),
    note: () => {
      if (swapped.size === 0) return null;
      const n = `${swapped.size} ${plural(swapped.size, "value")}`;
      // Said, because an agent that saw a commit message masked took the commit for broken and rewrote it (2026-10-23).
      const unchanged = "Only this output is masked: nothing the command read, wrote or committed was changed";
      return scope
        ? `[${n} from ${where} ${swapped.size === 1 ? "is" : "are"} held as $TMP_SECRET_… handles in this conversation for an hour: use them in a command, never print them; ask the person to keep one for good with secret_save. ${unchanged}]`
        : `[${n} from ${where} ${swapped.size === 1 ? "was" : "were"} masked: this run has no conversation to hold them in. ${unchanged}]`;
    },
  };
}
