/**
 * Which prompt a turn is planned with: the whole one where its model's window has room for a conversation after it,
 * the compact one where it has not.
 *
 * The prompt and the tool schemas go whole with every request, and a turn can make neither smaller. On a window they
 * nearly fill, the conversation was what gave way: its history cut to nothing, its tool results cleared each round.
 * So the choice is made before anything is asked of a model, from the same numbers the request is sent with. The
 * compact profile is the compact harness (`prompt/harness-compact.ts`), the skills by one sentence each, and the tools
 * an agent works with at every step sent whole with every other behind `use_tool` (`tools/fold.ts`). An agent on it
 * holds every tool it held: one that is not sent whole costs a round trip to open, the first time it is needed.
 *
 * Whether even that fits is not decided here: a window somebody stated that it does not fit is refused, with the
 * numbers (`window-fit.ts`).
 */

import { estimateToolsTokens } from "@nouride/llm";
import { createLogger } from "@nouride/shared";
import type { BuiltPrompt } from "@/modules/llm/prompt/types.ts";
import { foldDefinitions } from "@/modules/tools/fold.ts";
import type { AgentToolset } from "@/modules/tools/registry.ts";
import { MIN_CONVERSATION_TOKENS } from "./types.ts";

export interface Profile {
  prompt: BuiltPrompt;
  /** The tool schemas as this profile sends them. */
  toolsTokens: number;
  compact: boolean;
}

const log = createLogger("llm.profile");

/**
 * The prompt and the tools' weight a turn is planned with. The turn's toolset is told which profile it is sent as
 * (`AgentToolset.compact`), since every later step of the turn sends and reads its tools the same way.
 */
export function profileFor(of: {
  build: (compact: boolean) => BuiltPrompt;
  toolset: Pick<AgentToolset, "definitions" | "compact">;
  /** What a request may use of the window, less what is kept for a reply and what rides at its end. */
  room: number;
  /** Whose turn, for the log. */
  about: Record<string, unknown>;
}): Profile {
  const chosen = choose(of);
  of.toolset.compact = chosen.compact;
  if (chosen.prompt.trimmed.length > 0) log.warn("system prompt sections trimmed to fit the context window", { ...of.about, trimmed: chosen.prompt.trimmed });
  return chosen;
}

function choose(of: { build: (compact: boolean) => BuiltPrompt; toolset: Pick<AgentToolset, "definitions">; room: number }): Profile {
  const { definitions } = of.toolset;
  const whole = of.build(false);
  const wholeTools = estimateToolsTokens(foldDefinitions(definitions));
  // The least conversation worth having (`MIN_CONVERSATION_TOKENS`): under it the whole prompt has taken the turn's room.
  if (of.room - whole.tokens - wholeTools >= MIN_CONVERSATION_TOKENS) return { prompt: whole, toolsTokens: wholeTools, compact: false };
  return { prompt: of.build(true), toolsTokens: estimateToolsTokens(foldDefinitions(definitions, true)), compact: true };
}
