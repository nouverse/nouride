/**
 * The effort a piece of work on a tier is sent with (`tierEffort` in `types/tiers.ts`): a level of Nouride's goes to
 * whatever answers (`effort`); a word a coding CLI names a level by goes to that CLI alone (`cliEffort`), as a chat's
 * `/effort` does. Nothing where the tier names none: the agent's own `effort` holds, as for any turn.
 *
 * A mission's turns and its reviewer work on the high tier, a helper and an asked agent on the tier they were given:
 * each was sent the agent's one effort, so a stronger model for missions thought no longer than a chat.
 */

import { isLlmEffort, tierEffort, type LLMDefaultsSection, type LoadedAgent, type ModelTier } from "@nouride/shared";
import type { TurnRequest } from "@/modules/llm/executor/types.ts";

export function effortOfTier(agent: LoadedAgent, install: Pick<LLMDefaultsSection, "smallEffort" | "highEffort">, tier: ModelTier): Pick<TurnRequest, "effort" | "cliEffort"> {
  const level = tierEffort(agent.config.llm, install, tier);
  if (!level) return {};
  return isLlmEffort(level) ? { effort: level } : { cliEffort: level };
}
