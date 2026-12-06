/**
 * What an agent on a coding CLI is told of the credentials kept for its commands. A model's prompt has them in its
 * FILES lines (`harness-files.ts`); a CLI had no line at all, and its own shell starts with those kept for every
 * command and no other (`launchFor`). One kept for `curl` alone was an empty variable there: the agent read that as the
 * credential missing, tried other ways to the same service, and asked the person for a key already kept.
 *
 * Said as two lists, by where each credential is: in its own shell, and handed by Nouride's `exec` alone to the command
 * it is kept for. Where the turn holds no `exec` the second list is out of its reach, and it is told what a person
 * changes, so it says that instead of trying.
 */

import { secretsFor } from "@nouride/policy";
import type { ExecSecret, LoadedAgent } from "@nouride/shared";
import { secretFieldsLine, variableOf } from "@/modules/tools/exec-secrets.ts";

/**
 * The credentials of an agent on a coding CLI that nothing hands to a command: kept for some commands, so not in its
 * CLI's own shell, with Nouride's `exec` off for it. The binding reads as working where it is listed, and the agent
 * meets an empty variable: said at boot, on the Secrets page, and to the agent (`credentialsSaid`).
 *
 * `argv`: what its CLI's process is started as, where the install knows that CLI; else only what is kept for every
 * command counts as in its shell. Nothing for an agent on a model, whose `exec` is how its commands run at all.
 */
export function outOfReach(agent: Pick<LoadedAgent, "config">, argv: readonly string[] | null): ExecSecret[] {
  const { external, execSecrets, tools } = agent.config;
  if (!external || tools.enabled.includes("exec")) return [];
  const inShell = new Set(secretsFor(argv, execSecrets));
  return execSecrets.filter((secret) => !inShell.has(secret.name));
}

/** A credential as it is named to the agent: its variable, the commands it is kept for, and what is said about it. */
function named(secret: ExecSecret, withCommands: boolean): string {
  const said = [withCommands ? `only \`${secret.commands.join("`, `")}\`` : "", secretFieldsLine(secret.name)].filter(Boolean);
  return `$${variableOf(secret.name)}${said.length ? ` (${said.join("; ")})` : ""}`;
}

/**
 * The lines, or nothing where the agent's pack keeps no credential for a command.
 *
 * `argv`: what its CLI's process is started as, which is what its own shell's credentials are read by. `exec`: the
 * turn holds Nouride's `exec`. `asks`: on this approval level a command handed a credential kept for it asks a person.
 */
export function credentialsSaid(input: { bindings: readonly ExecSecret[]; argv: readonly string[]; exec: boolean; asks: boolean }): string {
  if (input.bindings.length === 0) return "";
  const inShell = new Set(secretsFor(input.argv, input.bindings));
  const own = input.bindings.filter((secret) => inShell.has(secret.name));
  const kept = input.bindings.filter((secret) => !inShell.has(secret.name));
  const lines: string[] = [];
  if (own.length > 0) lines.push(`- In your own shell, as environment variables: ${own.map((secret) => named(secret, false)).join(", ")}.`);
  if (kept.length > 0 && input.exec) {
    lines.push(
      `- Not in your own shell, where each of these is empty: ${kept.map((secret) => named(secret, true)).join(", ")}. ` +
        "An empty one is not a missing credential. Nouride's `exec` tool (the `nouride` MCP server's) hands each to the command it is kept for: " +
        "run that command with it, the variable by name inside the command. " +
        `Every part of the command line has to be one of those commands, so anything chained to it gets none${input.asks ? ", and such a command asks a person before it runs" : ""}.`,
    );
  }
  if (kept.length > 0 && !input.exec) {
    lines.push(
      `- Kept for some commands only, and out of your reach: ${kept.map((secret) => named(secret, true)).join(", ")}. ` +
        "Your own shell is not handed these, and Nouride's `exec`, the one tool that hands each to its command, is not on for you. " +
        "Do not ask the person for one again: it is kept. Tell them what stops you: `exec` is turned on for you on your Tools tab in the dashboard.",
    );
  }
  lines.push("- Their values are never shown to you: use one by its name, and never print it.");
  return lines.join("\n");
}
