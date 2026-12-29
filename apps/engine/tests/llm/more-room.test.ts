/**
 * An answer cut at its output limit, asked for once more with more room (`more-room.ts`). Live, on a model that thinks
 * before it writes: 15 of 327 answers of the memory pass stopped at its 1,500 tokens, each half a JSON object. A
 * conversation asked about at the same limit night after night was given up on after three, and never filed.
 */

import { describe, expect, test } from "bun:test";
import type { ChatParams, ChatResponse, LLMProvider } from "@nouride/shared";
import { withMoreRoom } from "@/modules/llm/more-room.ts";

const CUT = { text: '{"summary": "half of', cutAtLimit: true as const, stopReason: "max_tokens" as const, usage: { inputTokens: 900, outputTokens: 1_500, cachedInputTokens: 800 } };
const WHOLE = { text: '{"summary": "whole"}', usage: { inputTokens: 900, outputTokens: 2_100, stopReason: "stop" as const } };

/** A model that gives these answers in turn, and what it was asked. */
function model(...answers: (Partial<ChatResponse> | Error)[]) {
  const asked: ChatParams[] = [];
  const provider = {
    kind: "openai",
    baseUrl: "https://gw.test/v1",
    chat: async (params: ChatParams) => {
      const next = answers[asked.push(params) - 1];
      if (!next) throw new Error("asked more often than it should have been");
      if (next instanceof Error) throw next;
      return { text: "", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "m", ...next } as ChatResponse;
    },
  } as unknown as LLMProvider;
  return { provider, rooms: () => asked.map((params) => params.maxTokens), asked };
}

const ask = (maxTokens?: number): ChatParams => ({ model: "m", messages: [{ role: "user", content: "file this" }], temperature: 0, ...(maxTokens === undefined ? {} : { maxTokens }) });

describe("an answer cut at its output limit", () => {
  test("is asked for once more, the same question with four times the room, and what both took is what it took", async () => {
    const thinks = model(CUT, WHOLE);
    const answer = await withMoreRoom(thinks.provider).chat(ask(1_500));
    expect(answer.text).toBe('{"summary": "whole"}');
    expect(answer.usage).toEqual({ inputTokens: 1_800, outputTokens: 3_600, cachedInputTokens: 800, stopReason: "stop" });
    expect(thinks.rooms()).toEqual([1_500, 6_000]);
    expect(thinks.asked[1]).toEqual({ ...thinks.asked[0]!, maxTokens: 6_000 });
  });

  test("a call for one line is given room to think in, and none is asked for more than a request may have", async () => {
    const line = model(CUT, WHOLE);
    await withMoreRoom(line.provider).chat(ask(200));
    expect(line.rooms()).toEqual([200, 4_096]);
    const long = model(CUT, WHOLE);
    await withMoreRoom(long.provider).chat(ask(14_000));
    expect(long.rooms()).toEqual([14_000, 32_000]);
  });

  test("once: cut again it stands as it came, and so does one at the most there is or with no limit of its own", async () => {
    const rambles = model(CUT, { ...CUT, text: '{"summary": "more, and still' });
    expect(await withMoreRoom(rambles.provider).chat(ask(1_500))).toMatchObject({ text: '{"summary": "more, and still', cutAtLimit: true });
    expect(rambles.rooms()).toEqual([1_500, 6_000]);
    for (const room of [32_000, 64_000, undefined]) {
      const only = model(CUT);
      expect((await withMoreRoom(only.provider).chat(ask(room))).text).toBe(CUT.text);
      expect(only.rooms()).toEqual([room]);
    }
  });

  test("stands where the endpoint refuses the larger room, and once the caller has stopped", async () => {
    const small = model(CUT, new Error("400 max_tokens is too large"));
    expect(await withMoreRoom(small.provider).chat(ask(1_500))).toMatchObject({ text: CUT.text, cutAtLimit: true, usage: CUT.usage });
    const stop = new AbortController();
    stop.abort();
    const stopped = model(CUT);
    expect((await withMoreRoom(stopped.provider).chat({ ...ask(1_500), signal: stop.signal })).text).toBe(CUT.text);
    expect(stopped.rooms()).toEqual([1_500]);
  });
});

test("a whole answer is asked for once, a failure is the provider's own, and the rest of the provider is as it was", async () => {
  const fine = model(WHOLE);
  const provider = withMoreRoom(fine.provider);
  expect(await provider.chat(ask(1_500))).toMatchObject(WHOLE);
  expect(fine.rooms()).toEqual([1_500]);
  expect(provider).toMatchObject({ kind: "openai", baseUrl: "https://gw.test/v1" });
  await expect(withMoreRoom(model(new Error("503")).provider).chat(ask(1_500))).rejects.toThrow("503");
});
