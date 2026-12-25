/**
 * What this daemon's own CLI writes to a file of what Nouride keeps, asked for by an agent: the saved secrets in the
 * clear (`secret decrypt`, `secret unseal`), and the whole install (`export`), with the secrets in it or without.
 *
 * The CLI runs as the daemon's user, whichever agent asked: that user reads every agent's chats and files, and opens the
 * secret store wherever its key is not kept in root's file. An agent uses a saved secret by its name and holds none, so
 * what takes them out is a person's, refused before anyone is asked: a yes to a path does not say who reads the file
 * after, and the agent that types an export's passphrase is who can open it. The rest is asked of an admin, as a copy of
 * another agent's file is (`agent-copy`, `@nouride/policy`'s rows of the CLI).
 */

import { hasFlag } from "@nouride/cli-kit";
import { classifyHardline } from "@nouride/policy";

/** Why the command in `argv`, the CLI's words as it dispatches them, is not an agent's to run; null for any other. */
export function takesSecretsOut(argv: readonly string[]): string | null {
  const [verb, action] = argv;
  if ((verb === "secret" || verb === "secrets") && (action === "decrypt" || action === "unseal")) {
    return `Writing the saved secrets to a file in the clear is a person's: \`nouride secret ${action}\` in a terminal on this machine`;
  }
  if (verb !== "export" || hasFlag(argv, "--no-secrets")) return null;
  return "An export with the saved secrets in it is a person's: Settings, Export and import on the dashboard, or `nouride export` in a terminal on this machine. With `--no-secrets` it holds none of them, and an admin is asked first";
}

/** What stands between two words of a command in a program's text: a space where it is one string, or the end of one string of a list and the start of the next. */
const NEXT = "(?:[ \\t]+|[\"'`]\\s*,\\s*[\"'`])";
/**
 * One of these commands in a program's text that is no shell's. Never over a line's end alone: `export` is a word of the
 * shell's own, and one that follows `cd /srv/nouride` on the next line sets a variable.
 */
const IN_A_PROGRAM = new RegExp(`nouride${NEXT}(?:--json${NEXT})?(?:export|secrets?${NEXT}(?:--json${NEXT})?(?:decrypt|unseal))\\b`);

/**
 * Why a line or a script an agent proposes for later is not taken: turned on once, by whoever may answer in that chat,
 * a job would write the copy at every run with no admin asked.
 */
export function copiesOutLater(text: string): string | null {
  const told = classifyHardline(["sh", "-c", text]);
  if (told?.class !== "agent-copy" && !told?.also?.includes("agent-copy") && !IN_A_PROGRAM.test(text)) return null;
  return "A job does not write what Nouride keeps to a file: an admin is asked each time. Run `export` with `--no-secrets` now with the `nouride` tool, or say what is wanted, and a person sets it up.";
}
