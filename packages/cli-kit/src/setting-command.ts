/**
 * The settings command (`config get`, `set` and `reset`) read once, for the two that read it: the CLI, which does it,
 * and the daemon's `nouride` tool, which has a person asked before an agent's runs. Read by each for itself, the
 * question could name one setting while the command changed another.
 *
 * So it is strict: one key, and for `set` one value. A word left over, a flag said twice, one it does not take or one
 * with nothing after it is no command, rather than one read some way. After `--` nothing is a flag, for a value that
 * starts with a dash.
 */

export interface SettingCommand {
  action: "get" | "set" | "reset";
  key: string;
  /** For `set`: the value as it was typed. */
  value?: string;
  /** Whose setting: this agent's own, or the install's where none is named. */
  agent?: string;
}

const ACTIONS: ReadonlySet<string> = new Set(["get", "set", "reset"]);

const USAGE = {
  get: "Usage: nouride config get <key> [--agent <id>]",
  set: "Usage: nouride config set <key> <value> [--agent <id>]",
  reset: "Usage: nouride config reset <key> [--agent <id>]",
} as const;

/** The command in `argv`, the words after `nouride` as they are dispatched; null for any other command, `refused` for one of these that is not whole. */
export function settingCommand(argv: readonly string[]): SettingCommand | { refused: string; usage: string } | null {
  const [verb, action, ...rest] = argv;
  if (verb !== "config" || action === undefined || !ACTIONS.has(action)) return null;
  const which = action as SettingCommand["action"];
  const refuse = (refused: string) => ({ refused, usage: USAGE[which] });
  const end = rest.indexOf("--");
  const head = end < 0 ? rest : rest.slice(0, end);
  const words: string[] = [];
  let agent: string | undefined;
  for (let at = 0; at < head.length; at += 1) {
    const word = head[at]!;
    if (word === "--agent") {
      if (agent !== undefined) return refuse("--agent is given twice: one setting of one agent at a time");
      agent = head[(at += 1)];
      if (!agent) return refuse("--agent names no agent");
    } else if (/^--?[a-zA-Z]/.test(word)) return refuse(`\`config ${which}\` does not take ${word}`);
    else words.push(word);
  }
  if (end >= 0) words.push(...rest.slice(end + 1));
  const [key, value, ...more] = words;
  if (!key) return refuse("no setting is named");
  if (which === "set" && value === undefined) return refuse(`no value for ${key}`);
  const extra = which === "set" ? more : words.slice(1);
  if (extra.length > 0) return refuse(`one setting at a time: ${extra.map((word) => JSON.stringify(word)).join(" ")} is left over`);
  return { action: which, key, ...(which === "set" ? { value: value! } : {}), ...(agent === undefined ? {} : { agent }) };
}
