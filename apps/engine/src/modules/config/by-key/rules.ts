/**
 * What a value has to be beside its kind and its ends: the rules the dashboard's own setters keep, asked of a change
 * made by its key before anybody is asked about it. Each is the setter's own refusal wherever there is one, so what one
 * of the two refuses the other does.
 *
 * What the loader refuses is not here. The file is read whole as the change would leave it (`change.ts`).
 */

import { formatQuietHours, isModelTier, parseQuietHours, type GlobalConfig, type LoadedAgent } from "@nouride/shared";
import type { AgentRegistry } from "@nouride/persona";
import type { TomlValue } from "@/modules/config/edit.ts";
import { maxRunningRefusal } from "@/modules/config/settings/missions.ts";
import { dailyCostRefusal, noOtherSignIn } from "@/modules/config/settings/policy.ts";
import { tiersRefusal } from "@/modules/config/settings/tiers.ts";
import { endpointRefusal } from "@/modules/config/settings/web.ts";
import { agentSlotsCaution, boxSlotsCaution } from "@/modules/missions/slots.ts";
import type { SettingField } from "./fields.ts";

/** What the daemon knows that the two files do not. */
export interface RuleFacts {
  config: GlobalConfig;
  registry: Pick<AgentRegistry, "enabled">;
  /** Every tool an agent's list may name. */
  tools: () => readonly string[];
  /** Whether a secret of this name is saved. */
  secretSet: (name: string) => boolean;
  /** Why this agent cannot be the orchestrator, or null. */
  notOrchestrator: (agentId: string) => string | null;
  /** Why an agent cannot be called this, or null. */
  notAName: (name: string) => string | null;
  /** How many missions the machine has room for at once (`atOnceBy`). */
  missionRoom: () => number;
}

/** `value` is what the setting would hold: its default where it is put back to it, undefined where that is none. */
type Rule = (value: TomlValue | undefined, facts: RuleFacts, agent: LoadedAgent | undefined) => string | null;

const model: Rule = (value) => (typeof value === "string" && isModelTier(value) ? `it names a model, and "${value}" is a tier` : null);

const INSTALL: Readonly<Record<string, Rule>> = {
  "llm.defaults.model": (value) => tiersRefusal({ model: String(value ?? "") }, "")?.error ?? null,
  "llm.limits.max_turn_duration_ms": (value) => (Number.isInteger(Number(value) / 1000) ? null : "it is in whole seconds, each 1000"),
  "llm.limits.max_daily_cost_usd": (value) => dailyCostRefusal(Number(value)),
  "missions.max_running": (value, { config, registry }) =>
    value === undefined ? null : maxRunningRefusal(Number(value), registry.enabled().map((agent) => agent.config.missionsPerAgent), config.missions.perAgent),
  "dashboard.password_login": (value, { config, secretSet }) => (value === false ? noOtherSignIn(config.dashboard, secretSet) : null),
  "security.web.search_endpoint": (value) => (value ? endpointRefusal(String(value)) : null),
  "daemon.orchestrator": (value, { notOrchestrator }) => (value === undefined || value === null ? null : notOrchestrator(String(value))),
};

const AGENT: Readonly<Record<string, Rule>> = {
  "agent.display_name": (value, { notAName }) => (value === undefined ? null : notAName(String(value))),
  // Opened with its limits and closed with them, on a page that says what that means.
  "agent.access": (value, _facts, agent) =>
    value === "open" || agent?.config.access === "open" ? "an admin opens an agent to everyone, and closes it, on the agent's Access page" : null,
  "llm.model": model,
  "llm.small_model": model,
  "llm.high_model": model,
  "tools.enabled": (value, { tools }) => (Array.isArray(value) ? toolListRefusal(value as string[], tools()) : null),
};

/** Why this setting may not hold `value`, in the words after its key, with no full stop; null where it may. */
export function ruleAgainst(field: SettingField, value: TomlValue | undefined, facts: RuleFacts, agent: LoadedAgent | undefined): string | null {
  if (field.secretRef && value) return facts.secretSet(String(value)) ? null : "it takes the name of a secret that is saved, and there is none of that name";
  return (agent ? AGENT : INSTALL)[field.path]?.(value, facts, agent)?.replace(/\.$/, "") ?? null;
}

/**
 * What to know beside a value that is taken all the same, as sentences: said in the question a person answers, and once
 * it is saved. Null where there is nothing.
 */
export function cautionOf(field: SettingField, value: unknown, { config, missionRoom }: RuleFacts): string | null {
  if (typeof value !== "number") return null;
  if (field.path === "missions.per_agent") return agentSlotsCaution(value, config.missions, missionRoom());
  return field.path === "missions.max_running" ? boxSlotsCaution(value, missionRoom()) : null;
}

/** `value` in the one form a save writes it in, where it may be typed in several. */
export function asSaved(field: SettingField, value: TomlValue, facts: Pick<RuleFacts, "tools">): TomlValue {
  if (field.path === "tools.enabled" && Array.isArray(value)) return inToolOrder(value as string[], facts.tools());
  const hours = field.path === "cron.quiet_hours" && typeof value === "string" ? parseQuietHours(value) : null;
  return hours ? formatQuietHours(hours) : value;
}

/** Why `[tools] enabled` may not be this list on this daemon, or null. */
export function toolListRefusal(tools: readonly string[], available: readonly string[]): string | null {
  // `"*"` is every tool: this release's and a later one's. Alone, as the file holds it; a list is a list.
  if (tools.includes("*")) return tools.length > 1 ? '"*" is every tool: send it alone' : null;
  const unknown = tools.filter((name) => !available.includes(name));
  return unknown.length > 0 ? `no such tool on this daemon: ${unknown.join(", ")}` : null;
}

/** The list in the daemon's order, whatever order it was given in, so the file does not churn. */
export function inToolOrder(tools: readonly string[], available: readonly string[]): string[] {
  return tools.includes("*") ? ["*"] : available.filter((name) => tools.includes(name));
}
