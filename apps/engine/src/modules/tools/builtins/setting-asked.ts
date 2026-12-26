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

/** `secret seal`: a passphrase an agent chose would be one its person does not hold, and nothing here opens a backup without it. */
const SEAL_IS_A_PERSONS = "The passphrase of the backups is a person's to set, to take off and to keep: `nouride secret seal` in a terminal";
/** What `memory set` does by rules of its own: a model is asked once before it is kept, and one for the nightly pass goes with its provider. */
const MEMORY_OWN: ReadonlySet<string> = new Set(["semantic", "semantic_dimensions", "pass_model"]);
/** What one reply may spend: the install's key, and an agent's own. */
const BUDGETS: ReadonlyMap<string | undefined, readonly [install: string, agent: string]> = new Map([
  ["tool-budget", ["llm.limits.max_tool_iterations", "llm.max_tool_iterations"]],
  ["turn-budget", ["llm.limits.max_turn_duration_ms", "llm.max_turn_seconds"]],
]);

/**
 * The same change by its key, for a command that changes one setting and says neither its value now nor the new one;
 * null for any other. An agent is sent to the key, where every change is asked: `tool-budget 500` asked nobody.
 */
function byItsKey([verb, ...rest]: readonly string[]): string | null {
  if (verb === "update") return rest.includes("--track") ? "config set update.track <value>" : null;
  if (verb === "memory") return rest[0] === "set" && rest[1] !== undefined && !MEMORY_OWN.has(rest[1]) ? "config set memory.<name> <value>" : null;
  const keys = BUDGETS.get(verb);
  if (!keys || rest.length === 0) return null;
  if (!rest.includes("--agent")) return `config set ${keys[0]} <value>`;
  return rest.includes("follow") ? `config reset ${keys[1]} --agent <id>` : `config set ${keys[1]} <value> --agent <id>`;
}

/** What becomes of the command in `argv`, the CLI's words as it dispatches them; null for any other command. */
export function settingVerdict(argv: readonly string[], agentId: string, settings: SettingsAsked | undefined): SettingVerdict | null {
  if ((argv[0] === "secret" || argv[0] === "secrets") && argv[1] === "seal") return { action: "refuse", reason: SEAL_IS_A_PERSONS };
  const instead = byItsKey(argv);
  if (instead) return { action: "refuse", reason: `An agent changes this one by its key, with \`${instead}\`: a person is asked, with the value now and the new one` };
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

/** This CLI's name in a program's text, or its one file's in the container image. */
const CLI = "nouride(?:\\.bundle(?:\\.js)?)?";
/**
 * What stands between two of a command's words in a program's text that is no shell's: after a comma a list may start, as
 * in `spawn("nouride", ["config", "set"])`. With `--json` and `--` where the CLI passes over them. Here and below each
 * character is read one way only: the text is an agent's, and read twice over it held the daemon for seconds.
 */
const NEXT = "(?:[\"'`\\s]|,(?:\\s*\\[)*)+(?:--(?:json)?[\"'`\\s,]+)*";
/** The two of `mcp`'s commands that change something by a flag alone, which may stand anywhere on the line, up to the next such call. */
const BY_A_FLAG = `${CLI}${NEXT}mcp${NEXT}(?:tools|disable)\\b`;
/**
 * The commands that change a setting, by its key or their own, or hand on a connector, a saved secret or access: their
 * words one after another.
 */
const CHANGES = [
  ["config", "(?:set|reset)"], ["memory", "set"], ["setup"], ["gateway", "(?:add|set|rm|delete)"], ["providers?", "(?:add|set|rm|delete)"], ["agent", "(?:enable|disable|external|internal)"],
  ["mcp", "(?:add|enable|header)"], ["mcp-server", "(?:on|off)"], ["mcp-server", "token", "create"],
  ["secrets?", "(?:give|take)"], ["access", "(?:approve|allow)"], ["access", "mode", "(?:pair|allowlist)"],
];
const IN_A_PROGRAM = new RegExp(
  `(?:${[...CHANGES.map((words) => [CLI, ...words].join(NEXT)), `${BY_A_FLAG}(?:(?!${BY_A_FLAG})[^\\n;])*--(?:only|all|env-secret|token|stdin|own-login|library-credential)`].join("|")})(?![\\w.-])`,
);

/**
 * Why a line or a script an agent proposes for later is not taken: run by a job, such a change would be made each time
 * on the one yes the job was given, by whoever may answer in that chat, with what it changes that day in nobody's question.
 */
export function changesSettingLater(text: string): string | null {
  const told = classifyHardline(["sh", "-c", text]);
  // `config` too: what a command of its own writes into config.toml is as much a setting as what a key does.
  const changes = [told?.class, ...(told?.also ?? [])].some((one) => one === "admin-setting" || one === "config");
  if (!changes && !IN_A_PROGRAM.test(text)) return null;
  return "A job does not change a setting, nor hand on a connector, a saved secret or access: each change waits for a person's yes of its own. Change it now with the `nouride` tool, or propose a `prompt` that asks for it when the time comes.";
}

/** The call's words as the audit log keeps them: what was typed for a secret's name and is no name is left out. */
export function recordedWords(words: readonly string[], settings: SettingsAsked | undefined): string[] {
  const left = settings?.unrecordable(words);
  return words.map((word) => (left?.has(word) ? NOT_RECORDED : word));
}
