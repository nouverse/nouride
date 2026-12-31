/**
 * What each command takes: its actions, and the flags each one reads.
 *
 * Checked in `main.ts` before a command runs, so a flag a command does not read is refused with exit 2, naming it —
 * found in 0.7.9's e2e, where `nouride memory pass --dry-run` (exit 2 now) ran a real pass: `pass` reads no flag, so the one that
 * meant "change nothing" was dropped without a word. Every command read its flags for itself, ad hoc, so nothing
 * could say a flag was not read; this list can. It is one rule for every command, before anything is sent or
 * written, and it is what a person or an agent is told when they ask for something that is not there.
 *
 * The list is held to the code and the help by `scripts/check-cli-help.ts`: every flag a command's source reads is
 * declared for it here, and every action and flag declared here is in its lines of `nouride help` — except what is
 * `untaught`: a second name for an action, kept on purpose. The old spellings 0.7.x read beside today's are not here;
 * 0.8.0 refuses them by name (`retired.ts`).
 *
 * A form is keyed by the action words it starts with: `""` is the command with none, `"*"` the command given a word
 * that is not an action (an agent id, a count), `"tags tidy"` two words deep. A flag written `--name <value>` takes
 * a value, which is skipped rather than read as a flag, so `--arg -y` passes `-y` to a server.
 */

import { COMMAND_ALIASES, commandNamed, plain, usageError } from "@nouride/cli-kit";
import { entryOf } from "@nouride/shared";
import { refuseRetired } from "./retired.ts";
import { nearest } from "./nearest.ts";

/** The words after the action are another command's own, flags included: `policy check rm -rf /tmp/x`. */
export const VERBATIM = "<command…>";

export interface CommandGrammar {
  forms: Readonly<Record<string, readonly string[]>>;
  /** Actions and flags `nouride help` need not show: a second name for one it does, such as `rm`'s `delete`. */
  untaught?: readonly string[];
}

/** `--then` and where to come back to — every command that ends the conversation it was run from. */
const WAKE = ["--then <follow-up>", "--in <seconds>", "--gateway <id>", "--chat <id>", "--agent <id>", "--no-then"];
const NONE: readonly string[] = [];

export const GRAMMAR: Readonly<Record<string, CommandGrammar>> = {
  // `nouride help cron`: these two answer whatever word follows them, as they always did.
  help: { forms: { "": NONE, "*": NONE } },
  version: { forms: { "": NONE, "*": NONE } },
  start: { forms: { "": NONE } },
  stop: { forms: { "": NONE } },
  setup: {
    forms: { "": ["--config <file>", "--yes", "--provider <kind>", "--base-url <url>", "--api-key-from-env <var>", "--agent <id>", "--name <name>", "--model <model>", "--prompt <text>", "--headline <text>", "--cli <id>", "--folder <path>"] },
  },
  service: {
    forms: {
      "": NONE,
      status: NONE,
      diff: NONE,
      install: ["--kind <kind>", "--dir <path>", "--user <user>", "--exec <path>", "--privileged", "--agent-users"],
      uninstall: ["--kind <kind>"],
    },
  },
  doctor: { forms: { "": ["--fix", "--heap", "--snapshot"] } },
  pkg: { forms: { "": NONE, status: NONE, refresh: NONE, check: NONE, install: NONE, remove: NONE, upgrade: NONE } },
  tools: { forms: { "": NONE, run: NONE } },
  chat: { forms: { "": NONE, "*": NONE } },
  status: { forms: { "": NONE } },
  agents: { forms: { "": NONE, scan: NONE, login: NONE, install: NONE, update: NONE, uninstall: NONE } },
  acp: { forms: { "": ["--agent <id>", "--url <address>"] } },
  // `pause` and `resume`, what asleep was called before 0.8.0: kept, untaught.
  agent: {
    forms: { "": NONE, sleep: NONE, wake: NONE, pause: NONE, resume: NONE, reload: NONE, enable: NONE, disable: NONE, external: ["--profile <name>"], internal: NONE, "skill-root add": NONE, "skill-root rm": NONE, "folder add": ["--read-only"], "folder rm": ["--now-at <path>", "--gone", "--drive-gone"], "folder list": NONE, "machine-group add": NONE, "machine-group rm": NONE, "machine-group list": NONE, delete: NONE },
    untaught: ["pause", "resume"],
  },
  gateway: {
    forms: {
      "": NONE,
      list: NONE,
      status: NONE,
      restart: WAKE,
      add: ["--platform <platform>", "--name <name>", "--agent <id>", "--stdin", "--token <value>", "--token-secret <name>", "--session-dir <path>", "--disabled"],
      set: ["--platform <platform>", "--name <name>", "--agent <id>", "--stdin", "--token <value>", "--token-secret <name>", "--session-dir <path>", "--disabled", "--enabled"],
      rm: NONE,
      delete: NONE,
      rename: ["--apply"],
    },
    untaught: ["status", "delete"],
  },
  db: { forms: { "": NONE, backup: NONE, list: NONE, verify: NONE, restore: NONE, adopt: NONE } },
  users: { forms: { "": NONE, reset: NONE } },
  export: { forms: { "": ["--out <file>", "--folders", "--stdin", "--no-secrets"] } },
  import: { forms: { "": ["--stdin"], "*": ["--stdin"] } },
  provider: {
    forms: {
      "": NONE,
      list: NONE,
      add: ["--kind <kind>", "--url <url>", "--stdin", "--key <value>", "--no-probe"],
      set: ["--kind <kind>", "--url <url>", "--stdin", "--key <value>", "--no-probe"],
      rm: NONE,
      delete: NONE,
    },
    untaught: ["set", "delete"],
  },
  secret: {
    forms: {
      "": NONE,
      list: NONE,
      set: ["--stdin", "--value <value>", "--field <name=text>"],
      import: ["--stdin", "--as <kind>", "--name <file>", "--prefix <p>", "--replace", "--yes"],
      field: ["--remove <name>"],
      fields: ["--remove <name>"],
      give: ["--to <agent>", "--only <programs>"],
      take: ["--from <agent>"],
      rm: NONE,
      delete: NONE,
      seal: ["--stdin", "--off"],
      unseal: ["--stdin", "--out <path>"],
      decrypt: ["--out <path>"],
      restore: ["--stdin"],
    },
    untaught: ["delete", "fields"],
  },
  approvals: {
    forms: { "": ["--all"], list: ["--all"], show: NONE, "allow-once": NONE, "allow-always": NONE, always: NONE, deny: NONE },
    untaught: ["always"],
  },
  grants: { forms: { "": ["--all"], list: ["--all"], revoke: ["--all", "--agent <id>"] } },
  people: {
    forms: { "": NONE, list: NONE, set: ["--name <name>", "--note <note>", "--reattach"], remove: NONE },
  },
  memory: {
    forms: {
      "": NONE,
      settings: NONE,
      set: NONE,
      episodes: ["--agent <id>", "--person <key>", "--tag <tag>", "--since <day>", "--until <day>", "--status <status>", "--limit <n>"],
      show: NONE,
      pass: NONE,
      proposals: NONE,
      approve: NONE,
      deny: NONE,
      keep: NONE,
      changes: ["--person <key>"],
      failed: NONE,
      retry: NONE,
      undo: NONE,
      forget: ["--anonymize"],
      reindex: NONE,
      embed: NONE,
      tags: NONE,
      "tags tidy": ["--apply", "--only <kinds>"],
      "tags suggest": NONE,
      "tags merge": ["--into <tag>"],
      "tags undo": NONE,
    },
  },
  access: {
    forms: {
      "": ["--find <text>"],
      list: ["--find <text>"],
      pending: NONE,
      approved: ["--find <text>"],
      denied: NONE,
      blocked: NONE,
      approve: ["--me", "--as <key>", "--new <name>"],
      mode: NONE,
      allow: ["--name <name>", "--from <file>", "--gateway <connection>", "--dry-run"],
      deny: NONE,
      block: NONE,
      revoke: NONE,
      reset: NONE,
      unblock: NONE,
    },
  },
  jobs: { forms: { "": ["--all"], list: ["--all"], log: NONE, kill: NONE } },
  mission: { forms: { "": ["--all"], list: ["--all"], show: NONE, stop: NONE, pause: NONE, continue: NONE, accept: ["--outside"], answer: NONE, tell: NONE, delete: ["--force"] } },
  cron: {
    forms: {
      "": ["--all"],
      list: ["--all"],
      add: [
        "--name <name>", "--at <when>", "--every <interval>", "--cron <expression>", "--tz <zone>", "--gateway <id>", "--chat <id>",
        "--agent <id>", "--text <message>", "--message <prompt>", "--command <shell>", "--then <agent>", "--cwd <dir>",
        "--script <file>", "--run <program>", "--about <words>", "--secrets <names>",
        "--mission <goal>", "--check <command>", "--no-review", "--draft", "--steps <file>", "--manual", "--session <mode>", "--quiet", "--keep",
        "--once", "--for <length>",
      ],
      update: ["--name <name>", "--at <when>", "--every <interval>", "--cron <expression>", "--tz <zone>", "--text <message>", "--message <prompt>", "--steps <file>", "--agent <id>"],
      rm: NONE,
      remove: NONE,
      enable: NONE,
      disable: NONE,
      run: NONE,
      runs: NONE,
      continue: NONE,
      stop: NONE,
    },
    untaught: ["list", "remove"],
  },
  webhook: {
    forms: {
      "": NONE,
      ls: NONE,
      list: NONE,
      add: ["--name <name>", "--agent <id>", "--gateway <id>", "--chat <id>", "--message <prompt>", "--text <message>", "--session <mode>", "--quiet"],
      rotate: NONE,
      test: NONE,
    },
    untaught: ["ls", "list"],
  },
  skills: {
    forms: {
      "": ["-v", "--all"],
      "*": ["-v", "--all"],
      on: NONE,
      off: NONE,
      drafts: NONE,
      draft: NONE,
      approve: NONE,
      deny: NONE,
      search: ["--source <hubs>"],
      install: NONE,
    },
  },
  policy: { forms: { "": NONE, check: [VERBATIM] } },
  audit: { forms: { "": NONE, "*": NONE } },
  logs: { forms: { "": ["-n <count>", "--lines <count>", "-f", "--follow", "--level <level>", "--component <name>"] } },
  mcp: {
    forms: {
      "": NONE,
      ls: NONE,
      list: NONE,
      add: ["--agent <id>", "--name <name>", "--command <exe>", "--url <url>", "--arg <value>", "--cwd <dir>", "--sse", "--stdin", "--token <value>", "--header <name=value>", "--env-secret <VAR=secret>", "--env <VAR=value>", "--per-agent", "--from <registry-name>"],
      enable: ["--agent <id>", "--name <name>", "--own-login", "--env-secret <VAR=secret>", "--stdin", "--token <value>", "--library-credential"],
      disable: ["--agent <id>", "--name <name>"],
      search: NONE,
      rm: ["--agent <id>", "--name <name>"],
      remove: ["--agent <id>", "--name <name>"],
      login: ["--agent <id>", "--server <name>", "--client-id <id>"],
      logout: ["--agent <id>", "--server <name>"],
      tools: ["--agent <id>", "--name <name>", "--only <tools>", "--all"],
      header: ["--agent <id>"],
    },
    untaught: ["ls", "list", "remove"],
  },
  auth: { forms: { "": NONE, device: ["--name <label>"] } },
  "mcp-server": {
    forms: {
      "": NONE,
      on: NONE,
      off: NONE,
      token: NONE,
      "token create": ["--person <key>", "--agents <ids>", "--label <client>", "--scopes <scopes>", "--ttl <days>"],
      "token list": NONE,
      "token revoke": NONE,
    },
  },
  sessions: { forms: { "": NONE, "*": NONE } },
  turns: { forms: { "": ["--limit <n>", "--agent <id>"], list: ["--limit <n>", "--agent <id>"], show: NONE }, untaught: ["list"] },
  knowledge: {
    forms: { "": NONE, list: NONE, search: ["--in <collection>"], add: ["--to <collection>", "--name <file name>"], reindex: NONE, archive: NONE, unarchive: NONE, "in-groups": NONE, title: NONE, rm: NONE },
    untaught: ["list"],
  },
  events: { forms: { "": ["--turn <id>", "--gateway <id>", "--chat <id>", "--kinds <kinds>", "--since <seq>", "--limit <n>", "-f", "--follow"] } },
  config: { forms: { "": NONE, check: NONE, schema: NONE, explain: NONE, get: ["--agent <id>"], set: ["--agent <id>"], reset: ["--agent <id>"] } },
  "tool-budget": { forms: { "": ["--agent <id>"], "*": ["--agent <id>"] } },
  "turn-budget": { forms: { "": ["--agent <id>"], "*": ["--agent <id>"] } },
  artifact: { forms: { "": NONE, link: NONE, check: NONE } },
  update: { forms: { "": ["--check", "--start", "--now", "--wait", "--rollback", "--retry", "--apply", "--track <latest|lts>", ...WAKE] } },
  restart: { forms: { "": [...WAKE, "--now", "--force", "--wait"] } },
};

/** A flag's name: `--name <value>` → `--name`. */
export const flagName = (spec: string): string => spec.split(" ")[0]!;

const isFlag = (token: string): boolean => /^--?[a-zA-Z]/.test(token);

/** What a command reads, by its name or its plural. */
const grammarOf = (command: string): CommandGrammar | undefined => entryOf(GRAMMAR, commandNamed(command));

/** The form `args` asks for, and how many of its leading words name it — or null where no form matches. */
function formOf(grammar: CommandGrammar, args: readonly string[]): { key: string; words: number } | null {
  const words: string[] = [];
  for (const token of args) {
    if (token === "--" || isFlag(token)) break;
    words.push(token);
  }
  for (let depth = Math.min(words.length, 2); depth > 0; depth -= 1) {
    const key = words.slice(0, depth).join(" ");
    if (entryOf(grammar.forms, key)) return { key, words: depth };
  }
  if (words.length === 0) return grammar.forms[""] ? { key: "", words: 0 } : null;
  return grammar.forms["*"] ? { key: "*", words: 0 } : null;
}

/**
 * The first flag in `args` that `command`'s form does not read, or null. A command or action not in the grammar is
 * the command's own to refuse — it says which actions it has — so it is passed on unchecked.
 */
export function unreadFlag(command: string, args: readonly string[]): string | null {
  const grammar = grammarOf(command);
  if (!grammar) return null;
  const form = formOf(grammar, args);
  if (!form) return null;
  const specs = grammar.forms[form.key]!;
  if (specs.includes(VERBATIM)) return null;
  const takes = new Map(specs.map((spec) => [flagName(spec), spec.includes(" ")]));
  for (let at = form.words; at < args.length; at += 1) {
    const token = args[at]!;
    if (token === "--") return null;
    if (!isFlag(token)) continue;
    if (!takes.has(token)) return token;
    if (takes.get(token)) at += 1;
  }
  return null;
}

/** The flags an empty value says something for: an argument of another program's, a note cleared, no prefix. */
const MAY_BE_EMPTY: ReadonlySet<string> = new Set(["--arg", "--note", "--prefix"]);
/** The flags whose command reads the words beside them, written behind a `=` or not. */
const WORDS_BESIDE: ReadonlySet<string> = new Set(["--outside"]);

/**
 * What is wrong with a flag's value, or null: one given to a flag that takes none (`--apply=false` applied), or none
 * given to a flag that takes one, which its command read as not given. `valued` is `dispatchedArgv`'s.
 */
function misgivenValue(command: string, args: readonly string[], valued: readonly string[]): string | null {
  if (valued.includes("--json")) return "`--json` takes no value.";
  const grammar = grammarOf(command);
  const form = grammar && formOf(grammar, args);
  if (!grammar || !form) return null;
  const specs = grammar.forms[form.key]!;
  if (specs.includes(VERBATIM)) return null;
  const takes = new Map(specs.map((spec) => [flagName(spec), spec.includes(" ")]));
  const extra = valued.find((flag) => takes.get(flag) === false && !WORDS_BESIDE.has(flag));
  if (extra) return `\`${extra}\` takes no value.`;
  for (let at = form.words; at < args.length; at += 1) {
    const token = args[at]!;
    if (token === "--") return null;
    if (!takes.get(token)) continue;
    const next = args[at + 1];
    // What follows `--arg` is another program's word, whatever it looks like.
    if (next === undefined || (token !== "--arg" && (next === "--" || takes.has(next)))) return `\`${token}\` takes a value.`;
    // An empty variable reads as the flag not given, and one that narrows then covers everything.
    if (next.trim() === "" && !MAY_BE_EMPTY.has(token)) return `\`${token}\` was given an empty value.`;
    at += 1;
  }
  return null;
}

/**
 * The first word `args` gives `command` that is none of its actions, where it takes no word of its own (no `"*"` form)
 * — or null. Found in 0.7.7 → 0.7.10's upgrade run: `nouride agents reload` (exit 2 now) listed the agents and dropped `reload`, as
 * `--dry-run` was dropped before a flag was checked. A command not in the grammar is its own to refuse, and passes.
 */
export function unreadWord(command: string, args: readonly string[]): string | null {
  const grammar = grammarOf(command);
  if (!grammar || formOf(grammar, args)) return null;
  return args.find((token) => !isFlag(token)) ?? null;
}

/** The command a word was meant for, when this one's name is a letter from it: `agents reload` is `agent reload`. */
function meantFor(command: string, word: string): string | null {
  for (const other of [command.replace(/s$/, ""), `${command}s`]) {
    if (other !== command && entryOf(entryOf(GRAMMAR, other)?.forms ?? {}, word)) return other;
  }
  return null;
}

/** The command a mistyped one most likely meant, by its own name (0.8.23): `missions` is `mission`. */
export function meantCommand(typed: string): string | null {
  return nearest(typed, [...Object.keys(GRAMMAR), ...Object.keys(COMMAND_ALIASES)], (name) => COMMAND_ALIASES[name] ?? name);
}

/** The action of `command` a mistyped word most likely meant, among those its help teaches (0.8.23): `lst` is `list`. */
function meantAction(command: string, word: string): string | null {
  const grammar = grammarOf(command);
  if (!grammar) return null;
  const actions = Object.keys(grammar.forms)
    .filter((key) => key !== "" && key !== "*")
    .map((key) => key.split(" ")[0]!)
    .filter((action) => !grammar.untaught?.includes(action));
  return nearest(word, actions);
}

/**
 * Exit 2 when `args` gives `command` a word or a flag it does not read — before anything is asked of the daemon or
 * written. A word is said as an unknown action is (`unknownAction`), with the command's lines of help.
 */
export function refuseUnread(command: string, args: readonly string[], help: string | null, valued: readonly string[] = []): void {
  const misgiven = misgivenValue(command, args, valued);
  if (misgiven) usageError(misgiven, plain(help ?? "Run `nouride help`."));
  const word = unreadWord(command, args);
  if (word !== null) {
    refuseRetired(commandNamed(command), { action: word });
    const other = meantFor(command, word);
    const close = other ? null : meantAction(command, word);
    usageError(
      `\`nouride ${command}\` has no "${word}".`,
      [
        ...(close ? [`Did you mean \`nouride ${command} ${close}\`?`] : []),
        plain(help ?? "Run `nouride help`."),
        ...(other ? [`\`nouride ${other} ${word}\` is the one that takes it.`] : []),
      ].join("\n"),
    );
  }
  const flag = unreadFlag(command, args);
  if (!flag) return;
  const grammar = grammarOf(command)!;
  const form = formOf(grammar, args)!;
  const what = form.key === "" || form.key === "*" ? `nouride ${command}` : `nouride ${command} ${form.key}`;
  refuseRetired(commandNamed(command), { flag, what, reads: grammar.forms[form.key]!.map(flagName) });
  const reads = grammar.forms[form.key]!.map(flagName).filter((name) => !grammar.untaught?.includes(name));
  usageError(
    `\`${what}\` does not take ${flag}${reads.length ? `: it reads ${reads.join(", ")}` : ": it takes no flags"}.`,
    plain(help ?? "Run `nouride help`."),
  );
}
