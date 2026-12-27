/**
 * What this daemon's own CLI hands out of what Nouride keeps, asked for by an agent: the saved secrets in the clear
 * (`secret decrypt`, `secret unseal`), the whole install (`export`), with the secrets in it or without, a sign-in as its
 * first admin (`auth device`), and the word of the person at the terminal (`chat`, `acp`).
 *
 * The CLI runs as the daemon's user, whichever agent asked: that user reads every agent's chats and files, and opens the
 * secret store wherever its key is not kept in root's file. An agent uses a saved secret by its name and holds none, so
 * what takes them out is a person's, refused before anyone is asked: a yes to a path does not say who reads the file
 * after, and the agent that types an export's passphrase is who can open it. So is that sign-in: whoever holds it answers
 * the questions only an admin may, the agent's own among them. And so is the terminal's word: it answers a question, and
 * a file it names (`/attach`) is opened by the daemon, another agent's or the control token's as well. The rest is asked of
 * an admin, as a copy of another agent's file is (`agent-copy`, `@nouride/policy`'s rows of the CLI).
 */

import { hasFlag } from "@nouride/cli-kit";
import { classifyHardline } from "@nouride/policy";

/** Why the command in `argv`, the CLI's words as it dispatches them, is not an agent's to run; null for any other. */
export function takesSecretsOut(argv: readonly string[]): string | null {
  const [verb, action] = argv;
  if (verb === "chat" || verb === "acp") {
    return `\`nouride ${verb}\` speaks as the person at this machine's terminal, so it is theirs to run: another agent is asked with \`ask_agent\``;
  }
  if (verb === "auth" && action === "device") {
    return "A sign-in for an app is a person's to make, since whoever holds it is signed in here as an admin: `nouride auth device` in a terminal on this machine";
  }
  if ((verb === "secret" || verb === "secrets") && (action === "decrypt" || action === "unseal")) {
    return `Writing the saved secrets to a file in the clear is a person's: \`nouride secret ${action}\` in a terminal on this machine`;
  }
  if (verb !== "export" || hasFlag(argv, "--no-secrets")) return null;
  return "An export with the saved secrets in it is a person's: Settings, Export and import on the dashboard, or `nouride export` in a terminal on this machine. With `--no-secrets` it holds none of them, and an admin is asked first";
}

/** What stands between two words of a command in a program's text: a space where it is one string, or the end of one string and the start of the next, of the same list or of one that starts there. */
const BETWEEN = "(?:[ \\t]+|[\"'`]\\s*,\\s*(?:\\[\\s*)*[\"'`])";
/** And `--json` and `--`, where the CLI passes over them. */
const NEXT = `${BETWEEN}(?:--(?:json)?${BETWEEN})*`;
/**
 * One of these commands in a program's text that is no shell's. Never over a line's end alone: `export` is a word of the
 * shell's own, and one that follows `cd /srv/nouride` on the next line sets a variable.
 */
const IN_A_PROGRAM = new RegExp(`nouride(?:\\.bundle(?:\\.js)?)?${NEXT}(?:export|chat|acp|secrets?${NEXT}(?:decrypt|unseal)|auth${NEXT}device)(?![\\w.-])`);

/**
 * Why a line or a script an agent proposes for later is not taken: turned on once, by whoever may answer in that chat,
 * a job would hand it out at every run with no admin asked.
 */
export function copiesOutLater(text: string): string | null {
  const told = classifyHardline(["sh", "-c", text]);
  if (told?.class !== "agent-copy" && !told?.also?.includes("agent-copy") && !IN_A_PROGRAM.test(text)) return null;
  return "A job does not hand out what Nouride keeps, in a file or by a sign-in, nor speak as the person at the terminal: an admin is asked each time. Run `export` with `--no-secrets` now with the `nouride` tool, or say what is wanted, and a person sets it up.";
}
