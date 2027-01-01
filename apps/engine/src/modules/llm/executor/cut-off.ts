/**
 * What a reply cut off at the output limit is answered with: a tool call whose arguments did not arrive whole, and a
 * reply that was all thinking, with no words and no call.
 *
 * Found live (2026-10-21, turn 44d1bdd4): a `write` of a long document stopped at exactly 8192 output tokens, three
 * calls in a row. Each was answered "not valid JSON — send the call again", so the model sent the same oversized call
 * again, and then an `exec` with no arguments at all. The reply had been cut at the output limit, and nothing said so.
 * When it was (`ChatResponse.cutAtLimit`), the answer says that, and the way out: send big content in parts.
 */

import { redact } from "@nouride/secrets";
import type { ChatMessage, ToolCall, ToolResult } from "@nouride/shared";

/** The one way out, said the same in both answers below — and in the prompt (`prompt/sections`). */
const IN_PARTS =
  "Do not send the same call again: it would be cut off the same way. Send big content in parts (`write` the first part, " +
  "then `write` with `append: true` for each next one), or split the work into several smaller calls.";

/** How much of what arrived goes into the turn's record: enough to see what the call was, never the whole file. */
const RECORDED_CHARS = 2048;

/** A call that parsed, as nothing — what a cut left of an `exec` (2026-10-21). One with arguments is not touched. */
export function arrivedEmpty(call: ToolCall): boolean {
  return call.argumentsError === undefined && Object.keys(call.arguments).length === 0;
}

/** Arguments that are not one JSON object, answered — and recorded, so the failure can be read afterwards. */
export function malformedArguments(call: ToolCall & { argumentsError: NonNullable<ToolCall["argumentsError"]> }, cutAt?: number): ToolResult {
  const { raw, reason } = call.argumentsError;
  const content =
    cutAt === undefined
      ? `The arguments for ${call.name} were ${reason}. Send the call again with its arguments as one JSON object. What arrived: ${raw.slice(0, 300)}`
      : `Your reply was cut off at the output limit of ${cutAt} tokens, so this ${call.name} call arrived incomplete ` +
        `(its arguments were ${reason}) and did not run. ${IN_PARTS}`;
  return {
    content,
    isError: true,
    // `args` as `{}` was all the record said about such a call. What arrived, capped and redacted like any argument.
    metadata: { audit: { callId: call.id, tool: call.name, args: { unparsed: redact(raw.slice(0, RECORDED_CHARS)).text }, error: true, ms: 0 } },
  };
}

/** A call that ran with nothing — an empty `exec` — and failed: its own error, then why it was empty. */
export function withCutNote(result: ToolResult, cutAt: number): ToolResult {
  return {
    ...result,
    content: `${result.content}\n\nYour reply was cut off at the output limit of ${cutAt} tokens, so this call arrived without its arguments. ${IN_PARTS}`,
  };
}

/** Replies in a row cut off while the model still thought, after which its turn is over: the one asked again, and that one. */
export const CUT_OFFS_IN_A_ROW = 2;

/**
 * Whether a reply stopped at the output limit with nothing in it a turn can use: the model was still thinking. Two
 * helpers in one evening thought for the whole 32,000 tokens of a reply, and each was taken for a model that had
 * finished and said nothing: its turn was closed with its work half done, and handed back as `success`.
 */
export function cutOffThinking(reply: { text: string; toolCalls: readonly unknown[]; cutAt?: number }): boolean {
  return reply.cutAt !== undefined && reply.toolCalls.length === 0 && !reply.text.trim();
}

/**
 * The conversation as the next request carries it after such a reply: with a note at its end, once. In that request
 * alone, since nothing of the reply is kept either: the next one is the turn as it stood, and its cached prefix with it.
 */
export function askedAgain(messages: readonly ChatMessage[], cutAt: number, tools: boolean): ChatMessage[] {
  return withNote(
    messages,
    `[system] Your last reply was cut off at the output limit of ${cutAt} tokens before any of it arrived: no words and no tool call. ` +
      "The work is not finished, and nothing is wrong with the conversation's length. Go on from here with one small step in this reply: " +
      (tools ? "the next tool call, or a few sentences if the work is done." : "a few sentences, with the most important first."),
  );
}

/** A note of the daemon's after the last message, as a nudge goes: some endpoints refuse two messages of a person's in a row. */
export function withNote(messages: readonly ChatMessage[], note: string): ChatMessage[] {
  const last = messages.at(-1);
  if (!last || last.role === "assistant") return [...messages, { role: "user", content: note }];
  const content = typeof last.content === "string" ? `${last.content}\n\n${note}` : [...last.content, { type: "text" as const, text: `\n\n${note}` }];
  return [...messages.slice(0, -1), { ...last, content }];
}
