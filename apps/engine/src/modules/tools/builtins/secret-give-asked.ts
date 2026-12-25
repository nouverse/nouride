/**
 * What a person reads when an agent's `nouride secret give|take` asks them: whose commands get which saved secret, and
 * where, in one sentence made from the call.
 *
 * The command line alone ("nouride secret give nougate_sandbox --to nouva --only curl") left the person to work out
 * what it hands to whom, and an agent that needed a key wrote a paragraph instead. Where it reaches differs by the
 * agent: a coding CLI's own shell is handed only what is kept for every command, so one kept for some programs reaches
 * them only through Nouride's terminal, and the sentence says so. A secret other agents' commands hold is named as
 * theirs, so nobody gives away a key without seeing whose it was.
 */

import { envNamesFor } from "@nouride/secrets";

/** What the sentence needs of the daemon: the coding CLI an agent answers through, and who holds a secret now. */
export interface GiveFacts {
  cli: (agentId: string) => string | undefined;
  holders: (name: string) => readonly string[];
}

/** The flags `secret give` and `take` read, each with its value: what is left is the secret's name. */
const VALUED = new Set(["--to", "--only", "--from"]);

/** `a`, `a and b`, `a, b and c`. */
export function listed(words: readonly string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** A `secret give`/`take` command line read once, as the question and the give it notes both read it. */
function giveWords(argv: readonly string[]): { action: "give" | "take"; name: string; flags: Map<string, string> } | null {
  const [verb, action, ...rest] = argv;
  if ((verb !== "secret" && verb !== "secrets") || (action !== "give" && action !== "take")) return null;
  const flags = new Map<string, string>();
  const words: string[] = [];
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at]!;
    // A flag said twice is no command a person can read one way: the question is not put, and nothing is noted.
    if (VALUED.has(word)) {
      if (flags.has(word)) return null;
      flags.set(word, rest[(at += 1)] ?? "");
    } else if (!word.startsWith("-")) words.push(word);
  }
  return words.length === 1 ? { action, name: words[0]!, flags } : null;
}

/** The secret `nouride secret give <name> --to <agent>` gives, and to whom, read as its question reads it; null for any other command. */
export function secretGiven(argv: readonly string[]): { name: string; to: string } | null {
  const read = giveWords(argv);
  const to = read?.flags.get("--to");
  return read?.action === "give" && to ? { name: read.name, to } : null;
}

/**
 * The sentence for `argv` (the CLI's words after `nouride`, as it dispatches them) asked by `asker`; null for any
 * other command, or one missing the agent it names, which the CLI refuses before anything is asked. With no full stop
 * of its own: the approval puts one after a reason, and the person read "..".
 */
export function secretGiveAsked(argv: readonly string[], asker: string, facts: GiveFacts): string | null {
  const read = giveWords(argv);
  if (!read) return null;
  const { action, name, flags } = read;
  if (action === "take") {
    const from = flags.get("--from");
    if (!from) return null;
    return `${from === asker ? "" : `${asker} asks: `}${from}'s commands no longer get \`${name}\``;
  }
  const to = flags.get("--to");
  if (!to) return null;
  const whose = to === asker ? "its" : `${to}'s`;
  const variable = `$${envNamesFor(name)[0]}`;
  const only = [...new Set((flags.get("--only") ?? "").split(",").map((one) => one.trim()).filter(Boolean))];
  const reach =
    only.length === 0 || only.includes("*")
      ? `every command in ${whose} own shell gets it as \`${variable}\``
      : facts.cli(to)
        ? `only through Nouride's terminal, for ${listed(only)}; ${whose} own shell does not get it`
        : `only ${listed(only)} ${only.length === 1 ? "gets" : "get"} it, as \`${variable}\``;
  const others = facts.holders(name).filter((agent) => agent !== to);
  const theirs = others.length === 0 ? "" : `. It is ${listed(others)}'s now; ${others.length === 1 ? `${others[0]} keeps` : "they keep"} it too`;
  // What the yes also does, said where the person answers: given to the asker's own commands, its first run in this turn
  // is not asked again (`given-once.ts`).
  const first = to === asker ? ", and its first run here is not asked again" : "";
  return `${asker} asks for \`${name}\` in ${whose} commands: ${reach}${first}${theirs}`;
}
