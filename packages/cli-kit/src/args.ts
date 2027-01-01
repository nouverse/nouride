/**
 * Reading flags and arguments out of an argv tail.
 *
 * Still not an option parser with a spec per command: a command asks for what it reads, as it always did. What
 * lives here are the three things every command got wrong by asking `args.indexOf(flag) + 1` for itself:
 *
 * - **`--flag=value`**, which `normalizeArgv` makes `--flag value` once, before any command sees its arguments.
 * - **`--`**, after which nothing is a flag. `nouride policy check -- ls --help` asks about `ls --help` instead of
 *   showing help, and a value of a flag can start with a dash when written `--flag=-x`.
 * - **One name for "read it from stdin"**, `--stdin`. The names each command had before it (`--token-stdin`,
 *   `--key-stdin`, `--value-stdin`) were read beside it until 0.8.0, which refuses them by name (`retired.ts`).
 */

/** What comes before a bare `--` — the part of an argv where flags are read. */
function options(args: readonly string[]): readonly string[] {
  const end = args.indexOf("--");
  return end === -1 ? args : args.slice(0, end);
}

/** The word after a bare `--arg` is an argument for another program (`mcp add`), whatever it looks like. */
const isArgument = (args: readonly string[], at: number): boolean => args[at - 1] === "--arg";

/** `--flag=value` as `--flag value`, up to `--`; everything from `--` on, and what follows `--arg`, exactly as given. */
export function normalizeArgv(argv: readonly string[]): string[] {
  const head = options(argv);
  const split = head.flatMap((arg, at) => {
    if (isArgument(head, at)) return [arg];
    const pair = /^(--[a-z][a-z0-9-]*)=([\s\S]*)$/.exec(arg);
    return pair ? [pair[1]!, pair[2]!] : [arg];
  });
  return [...split, ...argv.slice(head.length)];
}

/**
 * Where `policy check`'s command begins: it is asked about as typed, so nothing of it is split or taken off. A `--json`
 * straight after `check` is still ours, since no command begins with one.
 */
function typedFrom(given: readonly string[]): number {
  const [verb, action] = given.flatMap((word, at) => (word === "--json" ? [] : [at]));
  if (given[verb!] !== "policy" || given[action!] !== "check") return given.length;
  let from = action! + 1;
  while (given[from] === "--json") from += 1;
  return from;
}

/**
 * The argv a command is dispatched on — `--flag=value` split, and `--json`, everybody's, taken off wherever it stands
 * before `--` — and whether `--json` was there. One function for `main.ts` and for the `nouride` tool, which
 * decides on the words the CLI will run: read at fixed positions, `["--json", "tools", "run", …]` had `--json` for
 * its verb and passed the tool's refusals, while the CLI ran `tools run`. `@nouride/policy` keeps a copy
 * (`own-cli.ts`), held to this one by `own-cli-verbs.test.ts`.
 *
 * A `--` before the command says nothing: no option stands before it. Bun takes one for its own where it runs the CLI
 * from a file (a checkout, the container image), so `nouride -- cron add` was `cron add` there, and a command named `--`
 * to whoever decided on it.
 */
export function dispatchedArgv(raw: readonly string[]): { argv: string[]; json: boolean; valued: string[] } {
  const command = raw.findIndex((word) => word !== "--");
  const given = command < 0 ? [] : raw.slice(command);
  const typed = typedFrom(given);
  const argv = normalizeArgv(given.slice(0, typed));
  const json = takeFlag(argv, "--json");
  argv.push(...given.slice(typed));
  // The flags written `--flag=value`: split, a flag that takes no value no longer shows it was given one.
  const head = options(given.slice(0, typed));
  const valued = head.flatMap((arg, at) => (isArgument(head, at) ? [] : (/^(--[a-z][a-z0-9-]*)=/.exec(arg)?.slice(1) ?? [])));
  return { argv, json, valued };
}

/** The value given after `flag`, or after any of its other names — read only before `--`. */
export function flagValue(args: readonly string[], flag: string, ...aliases: string[]): string | undefined {
  const head = options(args);
  for (const name of [flag, ...aliases]) {
    const at = head.findIndex((arg, i) => arg === name && !isArgument(head, i));
    if (at >= 0) return head[at + 1];
  }
  return undefined;
}

/** Whether `flag`, or any of its other names, was given — before `--`. */
export function hasFlag(args: readonly string[], flag: string, ...aliases: string[]): boolean {
  const head = options(args);
  return head.some((arg, at) => [flag, ...aliases].includes(arg) && !isArgument(head, at));
}

/** Takes `flag` out of `args` wherever it stands before `--`, and says whether it was there — for a flag every command shares. */
export function takeFlag(args: string[], flag: string): boolean {
  let found = false;
  for (let at = options(args).length - 1; at >= 0; at -= 1) {
    if (args[at] !== flag || isArgument(args, at)) continue;
    args.splice(at, 1);
    found = true;
  }
  return found;
}

/**
 * The arguments that are not flags, for a command whose flags take no values: before `--`, those not starting with a
 * dash; after it, every one. `db` dropped every argument starting with `--` instead, `--` included.
 */
export function bareArgs(args: readonly string[]): string[] {
  const head = options(args);
  return [...head.filter((arg) => !arg.startsWith("-")), ...args.slice(head.length + 1)];
}

/**
 * `--session fresh|isolated|chat`. The bare `--isolated` it replaced is refused by name since 0.8.0 (`retired.ts`).
 *
 * Nothing given means nothing sent: the daemon's default (`fresh`) applies, and it stays the one
 * place that decides. Returning `"chat"` here on an absent flag is what the two `add` commands used
 * to do, and it made every job created from the CLI append to the human's conversation whether the
 * operator had thought about it or not.
 */
export function sessionMode(given: string | undefined): "fresh" | "isolated" | "chat" | undefined {
  const value = given?.trim().toLowerCase();
  return value === "fresh" || value === "isolated" || value === "chat" ? value : undefined;
}
