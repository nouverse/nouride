/**
 * This daemon's own CLI, as an agent reaches it: which `nouride` verbs are on the fixed list, and which entry.
 *
 * ## Why an agent's `nouride` is not the operator's
 *
 * Checked rather than assumed: the `nouride` tool runs the CLI as the daemon's user, from the install, and the CLI
 * reads the control token by itself, which gives it the role the operator has. So an agent holding the tool reaches
 * every control route. The operator's own terminal never passes through here; only the agent's calls do, which is why
 * a row here costs the operator nothing.
 *
 * ## One row per verb that acts
 *
 * Every other verb stays ordinary. Classifying the whole CLI would put `nouride status` in front of a human, and a gate
 * that fires on reading the daemon's own health is one an operator switches off. So each row names the verb that
 * *acts*, and the bare verb that lists stays off the list: `nouride approvals` shows what is pending,
 * `nouride approvals allow-always` answers it. Every form the CLI has is either here or named ordinary in
 * `apps/engine/tests/contracts/own-cli-verbs.test.ts`, so a new verb is a decision, not an omission.
 */

import type { HardlineClass } from "@nouride/shared";
import type { HardlineVerdict } from "./class-levels.ts";
import { programName } from "./shell-segments.ts";

/**
 * The answers `nouride approvals` takes — the CLI's own list, in `cli/commands/approvals.ts`. A copy, held to it by
 * `own-cli-verbs.test.ts`, as `ACCESS_CHANGES` below is. And `approve`, which this CLI and the route refuse since
 * 0.8.0: a `nouride` from 0.7.10 to 0.7.28 on the PATH maps it to `allow-once` itself before it asks the route.
 */
const APPROVAL_ANSWERS = new Set(["approve", "allow-once", "allow-always", "always", "deny"]);

/**
 * Every `nouride access` verb that changes somebody's standing — `ACCESS_CHANGES` in `cli/commands/access.ts`.
 *
 * The tightening ones too. Blocking the operator's own account is a lockout a prompt can ask for, and
 * "who may talk to the agents here" is one boundary whichever way it moves.
 */
const ACCESS_CHANGES = new Set(["approve", "allow", "deny", "block", "revoke", "reset", "unblock"]);

/**
 * The forms of `nouride mcp` that add a connector (an MCP server), give one to an agent, or change what it sends or which
 * of its tools an agent has, and the flags without which one only shows or only takes away. `disable` reads the flags
 * of a key as `enable` does: a key given with it would be there, unsaid, once the connector is switched on. Taking one
 * out, listing and looking for one are not here.
 */
const GIVES_CONNECTOR: ReadonlyMap<string, readonly string[]> = new Map([
  ["add", []],
  ["enable", []],
  ["header", []],
  ["tools", ["--only", "--all"]],
  ["disable", ["--env-secret", "--token", "--stdin", "--own-login", "--library-credential"]],
]);

/** Whether these words of `nouride mcp` do. The flags wherever they stand, as `every` in `cli/commands/mcp.ts` reads them. */
function givesConnector([action = "", ...rest]: readonly string[]): boolean {
  const flags = GIVES_CONNECTOR.get(action);
  return flags !== undefined && (flags.length === 0 || flags.some((flag) => rest.includes(flag)));
}

interface Row {
  verb: string;
  /** The words after the verb that act. */
  acts: (rest: readonly string[]) => boolean;
  class: HardlineClass;
  reason: string;
}

const actions = (...names: string[]) => (rest: readonly string[]) => names.includes(rest[0] ?? "");

/**
 * The words `db` and `users` take their action from — `bareArgs` in `cli/args.ts`: before `--` those not starting with
 * a dash, after it every one. So `db -- restore x.db` restores, and read at `rest[0]` it was `--`, on no list.
 */
function bare(rest: readonly string[]): readonly string[] {
  const end = rest.indexOf("--");
  const head = end === -1 ? rest : rest.slice(0, end);
  return [...head.filter((word) => !word.startsWith("-")), ...rest.slice(head.length + 1)];
}

/** Whether the CLI reads `flag` in `rest`: before `--`, as `hasFlag` in `cli/args.ts` does. */
function flagged(rest: readonly string[], flag: string): boolean {
  const end = rest.indexOf("--");
  return (end === -1 ? rest : rest.slice(0, end)).includes(flag);
}

const ROWS: readonly Row[] = [
  // 1. A config.toml changed. A pack's `skills.toml` is not: `skills on|off` stays off.
  { verb: "gateway", acts: (rest) => ["add", "set", "rm", "delete"].includes(rest[0] ?? "") || (rest[0] === "rename" && rest.includes("--apply")), class: "config", reason: "changes the daemon's config.toml: which chats it answers in, and with which token" },
  { verb: "provider", acts: actions("rm", "delete"), class: "config", reason: "changes the daemon's config.toml: which model provider is called, with which key" },
  { verb: "agent", acts: actions("enable", "disable"), class: "config", reason: "changes the daemon's config.toml: which agents run" },
  // Whether a coding CLI answers an agent (0.8.1): its own config.toml, and who it then is.
  { verb: "agent", acts: actions("external", "internal"), class: "config", reason: "changes an agent's config.toml: whether a coding CLI answers it instead of a model" },
  // A skill root (0.8.24): a folder whose skills become an agent's instructions, asked as `skill_root` is — at every
  // level, of an admin. The CLI reads the control token, so through the `nouride` tool it was the same change unasked.
  { verb: "agent", acts: actions("skill-root"), class: "persona", reason: "adds or removes a folder whose skills become an agent's instructions, which an admin alone answers" },
  // An agent deleted for good. The terminal asks for its id to be typed, and an agent types that as well: through the
  // `nouride` tool one deleted another with nobody asked.
  { verb: "agent", acts: actions("delete"), class: "persona", reason: "deletes an agent for good: its persona, its own folder with its sign-ins, its open missions and its automations, which an admin alone answers" },
  // A skill that waits for a yes. The agent that wrote it, or fetched it, said yes to it itself.
  { verb: "skills", acts: actions("approve", "deny"), class: "persona", reason: "answers for a person whether a skill that waits becomes part of every agent's instructions, which an admin alone answers" },
  // A folder of this machine's given to an agent or taken away: its user let in by root, asked as `folder` is.
  { verb: "agent", acts: (rest) => rest[0] === "folder" && (rest[1] === "add" || rest[1] === "rm"), class: "folder", reason: "gives an agent a folder on this machine outside its own, or takes one away, which an admin alone answers" },
  // One of this machine's groups given to an agent's user or taken away, by root: asked at every level, of an admin, for
  // the asker itself as for another (`machine-group-asked.ts` says which in the question).
  { verb: "agent", acts: (rest) => rest[0] === "machine-group" && (rest[1] === "add" || rest[1] === "rm"), class: "machine-group", reason: "puts an agent's user in one of this machine's groups, or takes it out, which an admin alone answers" },
  // One setting by its key, the install's or an agent's: asked at every level, of an admin whichever setting it is, since
  // nothing here knows the settings. The `nouride` tool does, and asks the everyday few of whoever may answer in the
  // chat, in a sentence that says the value now and the new one (`config/by-key/asked.ts` in the engine).
  { verb: "config", acts: actions("set", "reset"), class: "admin-setting", reason: "changes a setting of this install or of an agent, which an admin alone answers" },
  // The commands that change one setting each and are no part of `config`. The `nouride` tool sends an agent to the key;
  // here they are what a job's line, or a shell that reaches this CLI, would change.
  { verb: "tool-budget", acts: (rest) => bare(rest).length > 0, class: "admin-setting", reason: "changes how many tool calls one reply may make" },
  { verb: "turn-budget", acts: (rest) => bare(rest).length > 0, class: "admin-setting", reason: "changes how long a reply may go without a step" },
  { verb: "update", acts: (rest) => rest.includes("--track"), class: "admin-setting", reason: "changes which releases this install follows" },
  { verb: "secret", acts: actions("seal"), class: "admin-setting", reason: "changes whether the backups hold the secrets, and the passphrase that opens them" },
  // Two settings an agent does change with their own command, since the key sends it here (`config/by-key/elsewhere.ts`):
  // asked as the key would be. `access mode` alone says which mode is on.
  { verb: "access", acts: (rest) => rest[0] === "mode" && rest[1] !== undefined, class: "admin-setting", reason: "changes whether somebody new who writes to the agents here may ask to be let in, which an admin alone answers" },
  { verb: "mcp-server", acts: actions("on", "off"), class: "admin-setting", reason: "changes whether other programs reach this daemon's MCP server at all, which an admin alone answers" },
  // The key to that server, printed to whoever ran it: with one an agent read any person's memory from outside this daemon.
  { verb: "mcp-server", acts: (rest) => rest[0] === "token" && rest[1] === "create", class: "admin-setting", reason: "makes a token that opens this daemon's MCP server: whoever holds it reads what is remembered of a person, and the agents it names, which an admin alone answers" },
  // How memory is kept and which model reads it, which the key sends here too, and the first setup.
  { verb: "memory", acts: actions("set"), class: "admin-setting", reason: "changes how memory is kept, or which model reads it, which an admin alone answers" },
  { verb: "setup", acts: () => true, class: "admin-setting", reason: "writes the daemon's config.toml, which an admin alone answers" },
  // What hands a saved secret on, by its name: to an agent's commands (the pack's `[security.exec_secrets]`), or to an
  // address or a program the agent chose. Asked of whoever was there, or at `trusted` of nobody, an agent took any key
  // that was kept from it. The `nouride` tool says which, to whom and where (`secret-give-asked.ts`, `connector-asked.ts`).
  { verb: "secret", acts: actions("give", "take"), class: "admin-setting", reason: "changes which of an agent's commands get a saved secret, which an admin alone answers" },
  { verb: "provider", acts: actions("add", "set"), class: "admin-setting", reason: "changes the address a model provider is called at, where its saved key is sent, which an admin alone answers" },
  { verb: "mcp", acts: givesConnector, class: "admin-setting", reason: "adds a connector, gives one to an agent, or changes what it signs in with, which an admin alone answers" },
  // Whether what a collection keeps to some people is used in a group: for the whole of memory it is a setting, an admin's.
  { verb: "knowledge", acts: (rest) => rest[0] === "in-groups" && rest[2] !== undefined, class: "admin-setting", reason: "changes whether a collection kept to some people is used in a group, which an admin alone answers" },
  // What Nouride keeps, written to a file by the daemon's user, who reads every agent's chats and files whichever of them
  // asked: what was each one's own is then in the hands of the one that ran it. So it is asked as a copy of another
  // agent's file is. And what opens all of it: a sign-in (`auth device`), and the terminal's own word, for which the daemon
  // reads any file by its path (`chat`, `acp`). The `nouride` tool refuses an agent those three, and the ones that take the
  // saved secrets out (`tools/builtins/copies-out.ts`).
  { verb: "secret", acts: actions("decrypt", "unseal"), class: "agent-copy", reason: "writes every saved secret to a file in the clear, which an admin alone answers" },
  { verb: "export", acts: (rest) => !flagged(rest, "--no-secrets"), class: "agent-copy", reason: "copies every agent's chats, memory and files to one file, every saved secret with them, which an admin alone answers" },
  { verb: "export", acts: () => true, class: "agent-copy", reason: "copies every agent's chats, memory and files to one file, without the saved secrets, which an admin alone answers" },
  { verb: "auth", acts: actions("device"), class: "agent-copy", reason: "makes a sign-in as the dashboard's first admin, for whoever holds it, which an admin alone answers" },
  { verb: "chat", acts: () => true, class: "agent-copy", reason: "speaks to an agent as the person at this machine's terminal, which an admin alone answers" },
  { verb: "acp", acts: () => true, class: "agent-copy", reason: "speaks to an agent as the person at this machine's terminal, which an admin alone answers" },
  { verb: "doctor", acts: (rest) => flagged(rest, "--snapshot"), class: "agent-copy", reason: "writes all that is in this daemon's memory to a file, conversations and saved secrets among it, which an admin alone answers" },
  // A program every agent runs, installed as the daemon's user (0.8.1): asked under trusted too (`shared-tools`).
  { verb: "tools", acts: actions("run"), class: "shared-tools", reason: "installs or updates a program every agent runs, as the daemon's user, and its install scripts run as the user that owns every pack and the secret store" },
  // A coding CLI updated (0.8.24) or installed: installed as `tools run` installs, for every agent on it. An install by
  // the CLI's own row went unasked while `tools run` and an update asked; its maker's script runs as the same user.
  { verb: "agents", acts: actions("update", "install"), class: "shared-tools", reason: "installs a coding CLI, or another version of one, that every agent on it runs, as the daemon's user, and its install scripts run as the user that owns every pack and the secret store" },
  // And taken off: every agent on it stops answering until it is installed again, which is a person's to decide.
  { verb: "agents", acts: actions("uninstall"), class: "shared-tools", reason: "takes a coding CLI off this server, and every agent on it stops answering until it is installed again" },
  // This machine's packages, as root, through nouride-pkg (0.8.15): `check`, `status` and `refresh` change nothing.
  { verb: "pkg", acts: actions("install", "remove", "upgrade"), class: "system-packages", reason: "changes this machine's installed packages, as root, through nouride-pkg" },
  // Asleep (0.8.0) is a person's to set: an agent does not silence another, nor wake one a person put to sleep.
  { verb: "agent", acts: actions("sleep", "wake", "pause", "resume"), class: "access", reason: "puts an agent to sleep or wakes it: a person's decision, not another agent's" },

  // 2. Someone given access, or answered for.
  /**
   * Answering an approval — the question that was put to a person. With no id, `approvals allow-always` answers
   * whatever is first in the queue, and that can be the agent's own request: `delegate` runs helpers in parallel, so
   * one can ask while another answers. `deny` as well: refusing on somebody's behalf is still answering for them.
   */
  { verb: "approvals", acts: (rest) => APPROVAL_ANSWERS.has(rest[0] ?? ""), class: "access", reason: "answers an approval request: a decision that was put to a person, not to an agent" },
  // What a person says to a mission. The CLI says it as the operator, so through it an agent started its own draft, took
  // its own result and raised its own limit. Stopping and pausing one lose no decision of anybody's, and stay off.
  { verb: "mission", acts: actions("accept", "answer", "continue", "tell"), class: "access", reason: "accepts, answers or goes on with a mission as its person: a decision that is theirs, not an agent's" },
  // And one deleted: what it did, was told and handed back goes with it, its folder too.
  { verb: "mission", acts: actions("delete"), class: "access", reason: "deletes a mission for good, with its conversation, its checklist and its folder: its person's decision, not an agent's" },
  // A standing permission a person granted, taken back. Rarely harmful, and still theirs to take.
  { verb: "grants", acts: actions("revoke"), class: "access", reason: "revokes standing permissions a person granted" },
  /**
   * Who People says a person is (0.8.9): an admin is a person there holding an admin's dashboard account, so a chat id
   * linked to their entry answers what only an admin may. `access approve --as <key>` and `--me` link the sender to a
   * person, and `--new` makes one for them — taking their id off whoever held it, an admin too (`linkIdentity`); `people
   * set` renames one or makes one of an account, and `people remove` takes an admin's chats away. Above the two rows of
   * `access`, which would take them otherwise.
   */
  { verb: "access", acts: (rest) => rest[0] === "approve" && ["--as", "--me", "--new"].some((flag) => rest.includes(flag)), class: "people", reason: "links whoever sent this code to a person in People; linked to an admin, that chat answers what only an admin may" },
  { verb: "people", acts: actions("set", "remove"), class: "people", reason: "changes who the agents know a person to be, and an admin is one" },
  // What is remembered of a person: a fact that waits for a yes, or for which of two is true, and all of it deleted, which the route keeps to an admin
  // as well, since it cannot be undone.
  { verb: "memory", acts: actions("approve", "deny", "keep"), class: "people", reason: "answers for a person what is to be remembered of somebody, which an admin alone answers" },
  { verb: "memory", acts: actions("forget"), class: "people", reason: "forgets a person: the conversations with them and what is remembered of them are deleted or stripped of their name, which cannot be undone and an admin alone answers" },
  // Somebody let in to write to the agents here, by a code or by an id: what `[security.access]` holds, so it is asked as
  // that is, and the key sends an agent here. Kept out, or made to ask again, lets nobody in.
  { verb: "access", acts: actions("approve", "allow"), class: "admin-setting", reason: "lets somebody write to the agents on this daemon, which an admin alone answers" },
  { verb: "access", acts: (rest) => ACCESS_CHANGES.has(rest[0] ?? ""), class: "access", reason: "changes who may talk to the agents on this daemon" },
  { verb: "users", acts: (rest) => bare(rest)[0] === "reset", class: "access", reason: "resets a dashboard login" },
  { verb: "mcp-server", acts: (rest) => rest[0] === "token" && rest[1] === "revoke", class: "access", reason: "takes a program's way to this daemon's MCP server" },
  // A login is the person's to give: it is their account at Notion or Linear the agent then acts as.
  { verb: "mcp", acts: actions("login", "logout"), class: "access", reason: "logs an MCP server in or out on a person's account: theirs to do, not an agent's" },

  // 3. The daemon stopped, or — `careful` only — replaced.
  { verb: "stop", acts: () => true, class: "stop", reason: "stops this daemon" },
  { verb: "service", acts: actions("install", "uninstall"), class: "stop", reason: "rewrites or removes the service that keeps this daemon running" },
  /**
   * Replacing this daemon's own binary: it downloads an executable and puts it where this process is started from
   * next. Gated on `--start`, not on the absence of `--check`: the bare command reports, and reading a version number
   * is never gated — an agent that has to interrupt somebody to answer "are we current?" is one nobody asks.
   */
  { verb: "update", acts: (rest) => rest.includes("--start"), class: "replace", reason: "replaces this daemon's own binary with one downloaded from the release channel, and restarts it" },
  // The way back, and the build put aside put in again: without `--apply` each only says what it would do. Both are refused
  // while the daemon runs, as the database's own commands and an import are; a job an agent leaves behind may outlive it.
  { verb: "update", acts: (rest) => flagged(rest, "--rollback") && flagged(rest, "--apply"), class: "replace", reason: "puts back the version of this daemon before this one, and the database as it was then" },
  { verb: "update", acts: (rest) => flagged(rest, "--retry") && flagged(rest, "--apply"), class: "replace", reason: "puts in place of this daemon's binary the one an update set aside" },

  // 4. A stored secret replaced or deleted. The CLI cannot tell a new name from a kept one, so `set` is asked.
  { verb: "secret", acts: actions("set", "rm", "delete", "import", "restore"), class: "secret", reason: "changes a credential this daemon resolves its keys from" },

  // 5. The database, written.
  { verb: "db", acts: (rest) => ["restore", "adopt"].includes(bare(rest)[0] ?? ""), class: "database", reason: "replaces the daemon's database, which holds every agent's conversations" },
  { verb: "import", acts: (rest) => bare(rest).length > 0, class: "database", reason: "puts an export in place of everything this install holds: its agents, chats, memory, accounts and secrets" },

  // 6. Deleted for good: a document somebody put in a collection, its file with it.
  { verb: "knowledge", acts: actions("rm"), class: "delete", reason: "removes a document from the knowledge kept here, its file too" },

  // 9. Work that later runs with nobody asked.
  { verb: "cron", acts: actions("add", "update", "enable"), class: "unattended", reason: "schedules work that runs later with nobody asked" },
  { verb: "webhook", acts: actions("add", "rotate"), class: "unattended", reason: "lets a request from outside start a turn with nobody asked" },
];

/** The CLI where an install has no program of that name, as the container image: one file, which Bun runs, and finds without its `.js` as well. */
const BUNDLE = /^nouride\.bundle(?:\.js)?$/;

/** What `bun`, `bun run` and `bunx` all take a folder or a package by: the word behind one is no program, whatever its name. */
const BUN_PLACES: ReadonlySet<string> = new Set(["--cwd", "--filter", "-F"]);

/** The plurals the CLI dispatches to the same command — `COMMAND_ALIASES` in `cli-kit`, held to it by the test. */
const ALIASES: Readonly<Record<string, string>> = { providers: "provider", secrets: "secret", webhooks: "webhook" };

/** The commands on the list, each as it may be typed. */
const LISTED: ReadonlySet<string> = new Set([...ROWS.map((row) => row.verb), ...Object.keys(ALIASES)]);

/** How `argv` calls this CLI: the words that may name it, and the words after the one to judge. Null for any other command. */
export function ownCliIn(argv: readonly string[]): { named: string[]; args: string[] } | null {
  const program = programName(argv[0] ?? "");
  const found = program === "nouride" ? [0] : program === "bun" || program === "bunx" ? runByBun(argv, program === "bunx") : [];
  return found.length === 0 ? null : { named: [...new Set(found.map((at) => argv[at]!))], args: argv.slice(found.at(-1)! + 1) };
}

/**
 * Where the words of a call of Bun may name this CLI as what it runs, the last of them the one to judge. The image's
 * file, unless another file stands before it or it is only built: a word that is neither, as `node` in `bun node <file>`,
 * is taken for one that runs it. The CLI by its name, only where `run`, `x` or `bunx` starts that very word: `bun test
 * nouride` looks for tests.
 *
 * Which option takes the next word as its value is not the same for `bun`, `bun run` and `bunx`. So the word behind one
 * may be what runs or may not (`bunx -d nouride`, `bun run --title nouride <file>`): it counts, and the reading goes on
 * to the first that has a command of the list behind it. One pass: an agent writes the words.
 */
function runByBun(argv: readonly string[], bunx: boolean): number[] {
  const found: number[] = [];
  let starts = bunx;
  let another = false;
  for (let at = 1; at < argv.length; at++) {
    const word = argv[at]!;
    const before = argv[at - 1]!;
    if (word.startsWith("-")) continue;
    const name = programName(word);
    // `--cwd` names a folder, but not as the value of the option before it: `--title --cwd nouride` runs the CLI.
    const place = BUN_PLACES.has(before) && !argv[at - 2]!.startsWith("-");
    if (BUNDLE.test(name) || (name === "nouride" && starts && !another && !place)) {
      found.push(at);
      let next = at + 1;
      while (argv[next] === "--" || argv[next] === "--json") next++;
      if (LISTED.has(argv[next] ?? "")) return found;
    } else if (word === "run" || word === "x") starts = true;
    else if (before.startsWith("-")) continue;
    else if (word === "build" || /[./]/.test(word)) return found;
    // Bun run by Bun, as `bunx bun run nouride`: the words behind it are a call of its own.
    else if (!another && (word === "bun" || word === "bunx")) starts = word === "bunx";
    else another = true;
  }
  return found;
}

/**
 * `given` as the CLI dispatches them — `dispatchedArgv` in `cli/args.ts`, held to it by `own-cli-verbs.test.ts`: a `--`
 * before the command left out, `--flag=value` split into two words, then every `--json` before `--` taken off, since it
 * is every command's; what follows a bare `--arg` is left as it is. Read as given, `["--json", "approvals",
 * "allow-always"]` had `--json` for its verb and was on no list, so `balanced` answered it itself — and the CLI
 * answered the approval.
 */
function asDispatched(given: readonly string[]): string[] {
  const command = given.findIndex((word) => word !== "--");
  const args = command < 0 ? [] : given.slice(command);
  const end = args.indexOf("--");
  const head = end === -1 ? args : args.slice(0, end);
  const words = [
    ...head.flatMap((arg, at) => {
      if (head[at - 1] === "--arg") return [arg];
      const pair = /^(--[a-z][a-z0-9-]*)=([\s\S]*)$/.exec(arg);
      return pair ? [pair[1]!, pair[2]!] : [arg];
    }),
    ...args.slice(head.length),
  ];
  // Split first, then up to the first `--` of what was split: the order the CLI does it in.
  const options = words.indexOf("--");
  return words.filter((word, at) => word !== "--json" || words[at - 1] === "--arg" || (options !== -1 && at > options));
}

/**
 * `args` is the argv after `nouride`. Null when the command only reads, or acts on nothing on the list; and for one that
 * asks for its command's help (`helpAsked` in `cli-kit`): the CLI prints that before it reads another word, and runs
 * nothing. An agent looks a command up first, and a person was asked to approve that.
 */
export function classifyOwnCli(args: readonly string[]): HardlineVerdict | null {
  const [said, ...rest] = asDispatched(args);
  if (flagged(rest, "--help") || flagged(rest, "-h")) return null;
  const verb = ALIASES[said ?? ""] ?? said;
  const row = ROWS.find((candidate) => candidate.verb === verb && candidate.acts(rest));
  return row ? { class: row.class, reason: row.reason } : null;
}

/**
 * A command this CLI runs for the agent, to classify as itself: `tools run -- <command>`, which runs it as the daemon's
 * user (`asDaemon`, so the daemon's own state is in reach), and `cron add|update --command <shell>`, which runs it
 * later with no model and no gate — so a command that would ask now asks when it is put in a job.
 */
export function ownCliInner(given: readonly string[]): { argv: string[]; how: string; asDaemon: boolean } | null {
  const args = asDispatched(given);
  const [verb, action] = args;
  if (verb === "tools" && action === "run") {
    const at = args.indexOf("--");
    return at < 0 ? null : { argv: args.slice(at + 1), how: "as the daemon's user, through `nouride tools run`", asDaemon: true };
  }
  if (verb === "cron" && (action === "add" || action === "update")) {
    const at = args.indexOf("--command");
    const shell = at < 0 ? undefined : args[at + 1];
    return shell ? { argv: ["sh", "-c", shell], how: "scheduled, to run with no model and no gate", asDaemon: true } : null;
  }
  return null;
}
