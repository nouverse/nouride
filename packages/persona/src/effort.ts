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
