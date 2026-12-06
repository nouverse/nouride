/**
 * The CLI section: what `nouride` can answer, for an agent that can actually run it.
 *
 * Knowing the CLI exists is what turns "the daemon seems broken" into "let me look" — every command
 * described here answers a question the agent otherwise has to guess at or ask a human for.
 */

import { asCalled } from "@/modules/tools/fold.ts";
import type { HarnessView } from "./types.ts";


export function renderCli({ ctx, toolNames }: HarnessView): string[] {
  const { harness } = ctx;
  const lines: string[] = [];

  /**
   * Gated on the tool, not on `exec` and an install directory as it used to be.
   *
   * The old gate was `installDir && toolNames.includes("exec")`, and it was wrong twice: an agent
   * with `exec` still could not run the CLI (`resolveCwd` refuses the install directory), and an
   * agent without `exec` could not be given the daemon's control surface at all even though it needs
   * no shell to use it. The tool is now the thing that decides.
   */
  if (toolNames.includes("nouride")) {
    // Each dedicated tool named only when held; otherwise the CLI verb is the way, and naming the
    // missing tool would send the model after a tool it does not have.
    const dedicated = [
      ["person_record", "a person"],
      ["agent_configure", "your own provider and model"],
      ["skill_toggle", "a skill"],
    ].filter(([tool]) => toolNames.includes(tool!));
    lines.push("", "YOUR CLI");
    lines.push(
      /**
       * Framed as *what only this can answer*, not as a list of domains.
       *
       * The list used to include `people` and `agents` — both of which have dedicated tools
       * (`person_record`, `agent_create`, `agent_configure`). So the section that exists to teach the
       * CLI was also, quietly, advertising it for two jobs a tool already does better. Nothing
       * anywhere said which to reach for, which made "prefer the command" a reading the prompt
       * permitted rather than one it ruled out.
       */
      "- You run inside a Nouride daemon, and the `nouride` tool is how you ask it the things nothing else can answer: its own logs, audit trail and status; connections and gateways; scheduled jobs and webhooks; grants, access and config. Never through `exec`, which refuses it.",
      ...(dedicated.length > 0
        ? [
            `- Where you have a dedicated tool for something, that tool is the way and the command is not: ${dedicated.map(([tool, what]) => `${what} goes to \`${asCalled(tool!, toolNames)}\``).join(", ")}. Same work, and the tool hands back a result instead of text to parse.`,
          ]
        : []),
      // The whole command set used to be written out here — ~1,500 tokens on every request, uncached,
      // and a hand-kept copy of what `nouride help` prints. It went stale within a day of a verb being
      // added. Asking the daemon costs one call and is never wrong.
      "- Run `help` first when you need a command you do not already know, and `<command> --help` for one of them. Do not guess a command, and do not read the database or reach for OS-level tools to answer something the CLI answers.",
      /**
       * The rest of what this section said comes with the tool's own answer, once a turn (`tools/builtins/
       * nouride-rules.ts`): that it authenticates by itself, a webhook's URL, where a credential goes, what a setup
       * changes, and a restart's `--then`. About 2,500 characters on every request of every agent with the tool, for
       * rules that apply when the tool is used. What has to be known before any command runs is still in front of the
       * model without them: the tool's own schema says a credential goes in `stdin` and never in `args`, and the
       * line above says to ask `help` before guessing. One clause stays for the shell route, which costs a round
       * trip to learn from its refusal.
       */
      "- How it is used (credentials, restarts, what a setup changes) comes with its first answer in a turn: read it before the next command.",
    );
  }

  if (harness.commands.length > 0) {
    lines.push("", "COMMANDS THE HUMAN CAN TYPE");
    lines.push(
      `- Handled by the harness before they reach you, so you never see them: ${harness.commands.join(" ")}`,
      "- Do not describe what one does beyond what its name and the line below say; `/help` lists them with descriptions.",
      "- Every one of them acts on YOU in THIS chat: `/stop` and `/start` pause and resume you, not another agent. Do not offer them as a way to control someone else.",
      "- If someone asks how to clear the conversation, pause you, or change your model, tell them these exist.",
    );
  }

  return lines;
}
