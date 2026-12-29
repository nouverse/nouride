/**
 * A finish that is no answer: a reply the provider declined, and one that ended because the conversation had filled the
 * model's window.
 *
 * Both are a success on the wire. Read as any other finish, a declined reply was an answer of no words: a person was
 * told that nothing came of it and to rephrase, and a helper was asked for its last words and handed back as `success`.
 * Each is asked here as a stream, as a whole reply, and as the stream a server sends when it was asked for neither.
 */

import { describe, expect, test } from "bun:test";
import { LLMError, type ChatParams, type LLMProvider, type StreamChunk } from "@nouride/shared";
import { AnthropicProvider } from "../src/anthropic.ts";
import { OpenAIProvider } from "../src/openai.ts";
import { fakeFetch, jsonResponse, noSleep, sseResponse } from "./helpers.ts";

const ASK: ChatParams = { model: "a-model", messages: [{ role: "user", content: "hello" }] };
const openai = (res: Response): LLMProvider => new OpenAIProvider({ baseUrl: "https://api.example.com/v1", apiKey: "sk-test", http: { fetchImpl: fakeFetch(res).fn, sleep: noSleep } });
const anthropic = (res: Response): LLMProvider => new AnthropicProvider({ baseUrl: "https://api.anthropic.com/v1", apiKey: "sk-ant-test", http: { fetchImpl: fakeFetch(res).fn, sleep: noSleep } });

/** What a stream gave before it ended, and what it ended on. */
async function read(stream: AsyncIterable<StreamChunk>): Promise<{ chunks: StreamChunk[]; failed?: LLMError }> {
  const chunks: StreamChunk[] = [];
  try {
    for await (const chunk of stream) chunks.push(chunk);
    return { chunks };
  } catch (err) {
    if (!(err instanceof LLMError)) throw err;
    return { chunks, failed: err };
  }
}

const failureOf = async (asked: Promise<unknown>): Promise<LLMError> => {
  const err = await asked.then(() => null, (thrown: unknown) => thrown);
  if (!(err instanceof LLMError)) throw new Error(`expected an LLMError, got ${String(err)}`);
  return err;
};

const openaiFrames = (reason: string, words = ""): string[] => [
  ...(words ? [`data: {"choices":[{"delta":{"content":"${words}"}}]}\n\n`] : []),
  `data: {"choices":[{"delta":{},"finish_reason":"${reason}"}],"usage":{"prompt_tokens":40,"completion_tokens":7}}\n\n`,
  "data: [DONE]\n\n",
];
const anthropicFrames = (reason: string, words = ""): string[] => [
  'data: {"type":"message_start","message":{"usage":{"input_tokens":40}}}\n\n',
  ...(words ? [`data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"${words}"}}\n\n`] : []),
  `data: {"type":"message_delta","delta":{"stop_reason":"${reason}"},"usage":{"output_tokens":7}}\n\n`,
  'data: {"type":"message_stop"}\n\n',
];
const openaiWhole = (reason: string, content: string | null) => ({ choices: [{ message: { content }, finish_reason: reason }], usage: { prompt_tokens: 40, completion_tokens: 7 } });
const anthropicWhole = (reason: string, text: string) => ({ content: text ? [{ type: "text", text }] : [], stop_reason: reason, usage: { input_tokens: 40, output_tokens: 7 } });

const DIALECTS = [
  { name: "OpenAI-compatible, content_filter", at: openai, frames: (words?: string) => openaiFrames("content_filter", words), whole: (words: string) => openaiWhole("content_filter", words || null) },
  { name: "Anthropic, refusal", at: anthropic, frames: (words?: string) => anthropicFrames("refusal", words), whole: (words: string) => anthropicWhole("refusal", words) },
];

describe.each(DIALECTS)("a reply the provider declined: $name", ({ at, frames, whole }) => {
  test("streamed, it fails as the declining it is, once its cost was said", async () => {
    const { chunks, failed } = await read(at(sseResponse(frames())).stream(ASK));
    expect(failed?.failure).toMatchObject({ class: "content_policy", action: "stop", alertOperator: false });
    expect(failed?.retryable).toBe(false);
    expect(failed?.userMessage).toBe("The model declined to answer that on content grounds.");
    expect(chunks.map((chunk) => chunk.type)).toEqual(["usage"]);
    expect(chunks[0]).toMatchObject({ usage: { inputTokens: 40, outputTokens: 7 } });
  });

  test("stopped part-way, what had arrived is no answer either", async () => {
    const { chunks, failed } = await read(at(sseResponse(frames("The first half"))).stream(ASK));
    expect(failed?.failure?.class).toBe("content_policy");
    expect(chunks.map((chunk) => chunk.type)).toEqual(["text", "usage"]);
  });

  test("whole, with words or none, it fails the same and carries what it cost", async () => {
    for (const words of ["", "The first half"]) {
      const failed = await failureOf(at(jsonResponse(whole(words))).chat(ASK));
      expect(failed.failure?.class).toBe("content_policy");
      expect(failed.usage).toMatchObject({ inputTokens: 40, outputTokens: 7 });
    }
  });

  test("streamed by a server that was not asked to stream, the same", async () => {
    const failed = await failureOf(at(sseResponse(frames("The first half"))).chat(ASK));
    expect(failed.failure?.class).toBe("content_policy");
    expect(failed.usage).toMatchObject({ inputTokens: 40, outputTokens: 7 });
  });
});

describe("a reply that ended because the conversation filled the model's window", () => {
  const FILLED = "model_context_window_exceeded";

  test("with nothing in it, it is the overflow that asking again with less answers", async () => {
    const streamed = await read(anthropic(sseResponse(anthropicFrames(FILLED))).stream(ASK));
    expect(streamed.failed?.failure).toMatchObject({ class: "context_overflow", action: "shrink" });
    expect(streamed.chunks.map((chunk) => chunk.type)).toEqual(["usage"]);
    const whole = await failureOf(anthropic(jsonResponse(anthropicWhole(FILLED, ""))).chat(ASK));
    expect(whole.failure?.class).toBe("context_overflow");
    expect(whole.usage).toMatchObject({ outputTokens: 7 });
  });

  test("with words in it, it is an answer cut off, as at the output limit", async () => {
    const { chunks, failed } = await read(anthropic(sseResponse(anthropicFrames(FILLED, "Half of"))).stream(ASK));
    expect(failed).toBeUndefined();
    expect(chunks.at(-1)).toEqual({ type: "done", stopReason: "max_tokens", cutAtLimit: true });
    expect(chunks.at(-2)).toMatchObject({ type: "usage", usage: { stopReason: "max_tokens" } });
    expect(await anthropic(jsonResponse(anthropicWhole(FILLED, "Half of"))).chat(ASK)).toMatchObject({ text: "Half of", stopReason: "max_tokens", cutAtLimit: true });
  });

  test("while a tool call was being written, the call arrives, and as cut off", async () => {
    const { chunks, failed } = await read(
      anthropic(
        sseResponse([
          'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"write"}}\n\n',
          'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"path\\":\\"a"}}\n\n',
          ...anthropicFrames(FILLED).slice(1),
        ]),
      ).stream(ASK),
    );
    expect(failed).toBeUndefined();
    expect(chunks.some((chunk) => chunk.type === "tool_call")).toBe(true);
    expect(chunks.at(-1)).toEqual({ type: "done", stopReason: "tool_calls", cutAtLimit: true });
  });
});
