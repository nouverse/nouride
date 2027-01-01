/**
 * What a stop reason of the Anthropic API means here. Each is a success on the wire, and not each is an answer: one says
 * the reply was declined, two that it was cut short.
 */

import type { LLMError, StopReason, TokenUsage } from "@nouride/shared";
import { declined, windowFilled } from "./http.ts";

/** Stopped where the conversation and the reply together filled the model's window: cut off, as at the output limit. */
const WINDOW_FILLED = "model_context_window_exceeded";

/** Whether the reply stopped because there was no more room, and not because it was done. */
export function cutShort(reason: string | undefined): boolean {
  return reason === "max_tokens" || reason === WINDOW_FILLED;
}

/**
 * The failure a finish stands for, or null where the reply is one to read: one the provider declined, whatever of it
 * arrived, and one the full window left no room for (`arrived`: words, or a call).
 */
export function noAnswerIn(reason: string | undefined, usage: TokenUsage, arrived: boolean): LLMError | null {
  if (reason === "refusal") return declined(usage);
  return reason === WINDOW_FILLED && !arrived ? windowFilled(usage) : null;
}

export function mapStopReason(reason: string | undefined, hasToolCalls: boolean): StopReason {
  if (hasToolCalls || reason === "tool_use") return "tool_calls";
  if (cutShort(reason)) return "max_tokens";
  return "stop";
}

/**
 * The stop reason as the record keeps it (`TokenUsage.stopReason`): the API's own word, normalised — `max_tokens`
 * for a reply cut short, whatever it carried. `refusal`, `pause_turn`, or nothing at all, is no reason rather than a
 * guessed one.
 */
export function reportedStop(reason: string | undefined): StopReason | undefined {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return "stop";
    case "max_tokens":
    case WINDOW_FILLED:
      return "max_tokens";
    case "tool_use":
      return "tool_calls";
    default:
      return undefined;
  }
}
