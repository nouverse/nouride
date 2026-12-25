/**
 * An agent's settings command (`config get`, `set`, `reset`) as its `nouride` tool has it: what is refused before
 * anybody is asked, and what a person is asked instead of the command line, which says a key and a value and not whose
 * it is, what it does or what it was.
 *
 * Here and not left to the CLI, which runs with the operator's own token and cannot tell which agent called it, or
 * whether anybody said yes.
 */

import { settingCommand } from "@nouride/cli-kit";
import { classifyHardline } from "@nouride/policy";
import type { GateDecision, ToolContext } from "@nouride/shared";
import type { SettingKeys, SettingVerdict } from "@/modules/config/by-key/index.ts";
import { NOT_RECORDED } from "@/modules/tools/audited.ts";

/** The settings by their key, as this tool asks of them. */
export type SettingsAsked = Pick<SettingKeys, "verdict" | "notThisYes" | "unrecordable">;

/** What becomes of the command in `argv`, the CLI's words as it dispatches them; null for any other command. */
export function settingVerdict(argv: readonly string[], agentId: string, settings: SettingsAsked | undefined): SettingVerdict | null {
  const command = settingCommand(argv);
  if (!command) return null;
  if ("refused" in command) return { action: "refuse", reason: `${command.refused}. ${command.usage}` };
  return settings ? settings.verdict(agentId, command) : { action: "refuse", reason: "Settings are not read or changed by their key on this daemon" };
}

/** The command line's own decision with the question in place of its reason: asked whatever that decision was, and kept for no other call. */
export function askedInstead(decision: GateDecision, verdict: SettingVerdict): GateDecision {
  if (verdict.action !== "ask" || decision.action === "refuse") return decision;
  return { action: "ask", grantable: false, hardline: true, hardlineClass: verdict.hardlineClass, reason: verdict.reason };
}

/** Why a change is not made though the call was let run: no person's yes to this very question came with it. Null for any other command. */
export function notSaidYesTo(verdict: SettingVerdict | null, ctx: ToolContext, settings: SettingsAsked | undefined, approval: ((id: string) => Parameters<SettingKeys["notThisYes"]>[2]) | undefined): string | null {
  if (verdict?.action !== "ask" || !settings) return null;
  return settings.notThisYes(ctx.agentId, verdict, ctx.approved ? (approval?.(ctx.approved.id) ?? null) : null);
}

/** The yes a change of a setting is made on, for its command to bring to the daemon; nothing for any other command. */
export function approvalBrought(argv: readonly string[], ctx: Pick<ToolContext, "approved">): Record<string, string> {
  const command = settingCommand(argv);
  const changes = command !== null && !("refused" in command) && command.action !== "get";
  return changes && ctx.approved ? { NOURIDE_APPROVAL_ID: ctx.approved.id } : {};
}

/** The settings command in a program's text that is no shell's: its words one after another, whatever stands between them. */
const IN_A_PROGRAM = /nouride["'`\s,]+(?:--json["'`\s,]+)?config["'`\s,]+(?:--json["'`\s,]+)?(?:set|reset)\b/;

/**
 * Why a line or a script an agent proposes for later is not taken: run by a job, a change of a setting would be made
 * each time on the one yes the job was given, with the value it had that day in nobody's question.
 */
export function changesSettingLater(text: string): string | null {
  const told = classifyHardline(["sh", "-c", text]);
  if (told?.class !== "admin-setting" && !told?.also?.includes("admin-setting") && !IN_A_PROGRAM.test(text)) return null;
  return "A job does not change a setting: each change waits for a person's yes of its own. Change it now with the `nouride` tool, or propose a `prompt` that asks for it when the time comes.";
}

/** The call's words as the audit log keeps them: what was typed for a secret's name and is no name is left out. */
export function recordedWords(words: readonly string[], settings: SettingsAsked | undefined): string[] {
  const left = settings?.unrecordable(words);
  return words.map((word) => (left?.has(word) ? NOT_RECORDED : word));
}
