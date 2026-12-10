/**
 * `[llm] effort` in a pack: the agent's one effort, its model's and, where a coding CLI answers it, the CLI's too.
 *
 * One of Nouride's levels is both. A CLI names levels of its own besides (Codex offers `ultra` for one of its models),
 * and no provider would take such a word: for an agent a CLI answers it is kept for the CLI's session alone
 * (`ExternalAgentConfig.effort`), and what a model of Nouride's is sent for that agent stays the install's.
 *
 * Refused at load when it is neither: every request the agent makes would carry it, and fail.
 */

import { ConfigError, isCliEffortName, isLlmEffort, LLM_EFFORTS, type LlmEffort } from "@nouride/shared";

export function effortOf(raw: unknown, on: { where: string; external: boolean; fallback: LlmEffort | undefined }): { effort?: LlmEffort; cliEffort?: string } {
  const fallback = on.fallback ? { effort: on.fallback } : {};
  if (raw === undefined) return fallback;
  if (isLlmEffort(raw)) return { effort: raw };
  if (on.external && isCliEffortName(raw)) return { ...fallback, cliEffort: raw };
  throw new ConfigError(
    `${on.where} [llm] effort must be one of ${LLM_EFFORTS.join(", ")}${on.external ? ", or one word its coding CLI names a level by" : ""}, got ${JSON.stringify(raw)}`,
  );
}

/**
 * `[llm] small_effort` / `high_effort`: the effort the small and the high tier work at (`types/tiers.ts` `tierEffort`),
 * held to what `[llm] effort` is held to. Absent stays absent: the install's is resolved where it is used.
 */
export function tierEffortOf(raw: { small: unknown; high: unknown }, where: string, external: boolean): { smallEffort?: string; highEffort?: string } {
  const read = (value: unknown, key: string): string | undefined => {
    if (value === undefined) return undefined;
    if (isLlmEffort(value) || (external && isCliEffortName(value))) return value;
    throw new ConfigError(`${where} [llm] ${key} must be one of ${LLM_EFFORTS.join(", ")}${external ? ", or one word its coding CLI names a level by" : ""}, got ${JSON.stringify(value)}`);
  };
  const smallEffort = read(raw.small, "small_effort");
  const highEffort = read(raw.high, "high_effort");
  return { ...(smallEffort ? { smallEffort } : {}), ...(highEffort ? { highEffort } : {}) };
}
