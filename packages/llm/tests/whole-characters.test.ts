/**
 * Half of a character never reaches a provider: one text cut through an emoji had it refuse the whole conversation
 * ("The request body is not valid JSON … A string contains an unpaired surrogate").
 */

import { describe, expect, test } from "bun:test";
import type { ChatParams } from "@nouride/shared";
import { AnthropicProvider } from "../src/anthropic.ts";
import { OpenAIProvider } from "../src/openai.ts";
import { jsonResponse, noSleep } from "./helpers.ts";

const CUT = "cut \ud83e";
const asked: ChatParams = {
  model: "any",
  system: CUT,
  messages: [
    { role: "user", content: CUT },
    { role: "assistant", content: CUT, toolCalls: [{ id: "c1", name: "look", arguments: { at: CUT, whole: "🦊" } }] },
    { role: "tool", toolCallId: "c1", content: CUT },
  ],
};

/** Every text of a request, those that are JSON themselves read too. */
function textsOf(value: unknown): string[] {
  if (typeof value === "string") return value.startsWith("{") ? textsOf(JSON.parse(value)) : [value];
  return value !== null && typeof value === "object" ? Object.values(value).flatMap(textsOf) : [];
}

describe("a conversation with a text cut through an emoji", () => {
  for (const [name, wire] of [
    ["OpenAI's", (fetchImpl: typeof fetch) => new OpenAIProvider({ baseUrl: "https://api.example.com/v1", apiKey: "k", http: { fetchImpl, sleep: noSleep } })],
    ["Anthropic's", (fetchImpl: typeof fetch) => new AnthropicProvider({ baseUrl: "https://api.anthropic.com/v1", apiKey: "k", http: { fetchImpl, sleep: noSleep } })],
  ] as const) {
    test(`is sent in ${name} form with whole characters alone, a call's arguments too`, async () => {
      let body = "";
      const provider = wire((async (_url: string, init: RequestInit) => {
        body = String(init.body);
        return jsonResponse(name === "OpenAI's" ? { choices: [{ message: { content: "hi" }, finish_reason: "stop" }] } : { content: [{ type: "text", text: "hi" }], stop_reason: "end_turn" });
      }) as unknown as typeof fetch);
      await provider.chat(asked);

      const texts = textsOf(JSON.parse(body));
      expect(texts.filter((text) => text === "cut \ufffd")).toHaveLength(5);
      expect(texts).toContain("🦊");
      expect(texts.filter((text) => !text.isWellFormed())).toEqual([]);
    });
  }
});
