/**
 * A side call's answer that was cut at its output limit, asked for once more with more room.
 *
 * The calls Nouride makes around a turn (a conversation filed into memory, a name, a skill learned, the second look, the
 * notes of a long conversation) each say how long an answer they have room for. A model that thinks before it writes
 * thinks in that same room, and what comes back may be half a JSON object, or no word at all. Nothing asked why: a
 * conversation was asked about again at the same limit night after night, then given up on and never filed; a chat kept
 * the first thing asked for its name; an action was held for a person because the look at it "gave no clear answer".
 *
 * Once for each call, and only where there is more room to give. What a model may write at most is not known here, so an
 * endpoint that refuses the larger number leaves the first answer standing.
 */

import type { ChatParams, ChatResponse, LLMProvider, TokenUsage } from "@nouride/shared";

/** How much more the second ask has room for. */
const TIMES = 4;
/** And no less than this: a call for one line leaves a model no room to think at four times it either. */
const AT_LEAST = 4_096;
/** Nor more: what `[llm.limits] max_tokens_per_turn` allows a request unless somebody changed it. */
const AT_MOST = 32_000;

/** Two calls' counts as one, for who counts by the answer. How long the call took and why it ended are the second's. */
function both(first: TokenUsage, second: TokenUsage): TokenUsage {
  const sum = (key: "cachedInputTokens" | "cacheCreationInputTokens") => (first[key] === undefined && second[key] === undefined ? {} : { [key]: (first[key] ?? 0) + (second[key] ?? 0) });
  return {
    ...second,
    inputTokens: first.inputTokens + second.inputTokens,
    outputTokens: first.outputTokens + second.outputTokens,
    ...sum("cachedInputTokens"),
    ...sum("cacheCreationInputTokens"),
    ...(first.estimated || second.estimated ? { estimated: true } : {}),
  };
}

/** `provider`, a whole answer cut at its limit asked for again; its usage says what both asks took. */
export function withMoreRoom(provider: LLMProvider): LLMProvider {
  const chat = async (params: ChatParams): Promise<ChatResponse> => {
    const first = await provider.chat(params);
    if (!first.cutAtLimit || !params.maxTokens || params.signal?.aborted) return first;
    const room = Math.min(Math.max(params.maxTokens * TIMES, AT_LEAST), AT_MOST);
    if (room <= params.maxTokens) return first;
    try {
      const second = await provider.chat({ ...params, maxTokens: room });
      return { ...second, usage: both(first.usage, second.usage) };
    } catch {
      return first;
    }
  };
  return Object.assign(Object.create(provider) as LLMProvider, { chat });
}
