/**
 * What leaves the daemon is masked of every credential it knows (`commons/egress.ts`): each request a model is sent —
 * the very first one too — each text it embeds, and each line a chat is sent; whole values only, and none too short or
 * too plain to be told from a word.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecretStore } from "@nouride/secrets";
import type { ChatParams, Gateway, LLMProvider, OutboundMessage } from "@nouride/shared";
import { egressValues, maskAll, maskOutbound, maskRequest, withEgressMask } from "@/commons/egress.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { FakeGateway, noSleep, scriptedOpenAI } from "../helpers.ts";

const KEY = "sk-nou-Zq9xW2vB7nM4kL8pR3sT6uY1aD5fG0hJ";
const known = { nougate: KEY };

describe("what is worth masking in a conversation", () => {
  test("a credential is; a value too short, or a plain word somebody stored, is not", () => {
    expect(egressValues({ nougate: KEY, pin: "1234567", wifi: "postgres", phrase: "correct-horse-battery" })).toEqual({ nougate: KEY, phrase: "correct-horse-battery" });
    // Letters alone, but as many as no word has: what a mail account gives an app to sign in with.
    expect(egressValues({ mail: "qhzkwpyvmtrbxjdf", place: "Internationally" })).toEqual({ mail: "qhzkwpyvmtrbxjdf" });
  });
});

describe("a model's request", () => {
  test("is masked everywhere text is: the system prompt, every message, the arguments of the calls in them, and the work notes at its end", () => {
    const params: ChatParams = {
      model: "m",
      system: [{ text: `memory says the key is ${KEY}` }, { text: "nothing here" }],
      messages: [
        { role: "user", content: `pasted before 0.7.17: ${KEY}` },
        { role: "user", content: [{ type: "text", text: `and again ${KEY}` }, { type: "image", mediaType: "image/png", data: "AAAA" } as never] },
        { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "exec", arguments: { command: `curl -H "x-key: ${KEY}"`, env: [KEY] } }] },
        { role: "tool", content: `echoed ${KEY}`, toolCallId: "c1" },
      ],
      tail: `[Work notes]\n\nthe key to use: ${KEY}`,
    };
    const masked = JSON.stringify(maskRequest(params, egressValues(known)));
    expect(masked).not.toContain(KEY);
    expect(masked.match(/\[REDACTED:nougate\]/g)?.length).toBe(7);
    expect(masked).toContain('"data":"AAAA"');
    expect(maskRequest({ model: "m", system: `the key ${KEY}`, messages: [] }, egressValues(known)).system).toBe("the key [REDACTED:nougate]");
  });

  test("keeps the start of a value: a conversation is not a command's output", () => {
    const masked = maskRequest({ model: "m", messages: [{ role: "user", content: `keys look like ${KEY.slice(0, 12)}…` }] }, egressValues(known));
    expect(masked.messages[0]!.content).toBe(`keys look like ${KEY.slice(0, 12)}…`);
    // What is the key's alone is not kept: eight characters after what every key of its maker begins with.
    const more = maskRequest({ model: "m", messages: [{ role: "user", content: `it ends in ${KEY.slice(-12)}` }] }, egressValues(known));
    expect(more.messages[0]!.content).toBe("it ends in [REDACTED:nougate]");
  });

  test("goes out masked from a provider the registry hands over — the first request as much as the next", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nouride-egress-"));
    try {
      const secrets = await SecretStore.open(dir, { TESTKEY: "sk-test-key-0000000000" });
      await secrets.set("deploy_token", "dpl-0123456789abcdef");
      const { fetchImpl, requests } = scriptedOpenAI([{ text: "ok" }, { text: "ok" }]);
      const providers = new ProviderRegistry(
        { test: { kind: "openai", baseUrl: "https://fake.test/v1", apiKeySecret: "testkey" } } as never,
        secrets,
        { fetchImpl, sleep: noSleep },
        () => secrets.knownValues(),
      );
      const ask = (text: string) => providers.get("test").chat({ model: "m", messages: [{ role: "user", content: text }] });
      await ask("the deploy token is dpl-0123456789abcdef, and the key sk-test-key-0000000000");
      await ask("again: dpl-0123456789abcdef");
      const sent = JSON.stringify(requests);
      expect(sent).not.toContain("dpl-0123456789abcdef");
      // Resolved from the environment for this very provider, so known — and masked like a stored one.
      expect(sent).not.toContain("sk-test-key-0000000000");
      expect(sent.match(/\[REDACTED:deploy_token\]/g)?.length).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("embedding is masked too, and the provider is otherwise the one it wraps", async () => {
    const seen: string[][] = [];
    const inner = { kind: "openai", baseUrl: "https://x", chat: async () => ({}) as never, stream: async function* () {}, embed: async (p: { input: string[] }) => (seen.push(p.input), { vectors: [], model: "e" }) } as unknown as LLMProvider;
    const wrapped = withEgressMask(inner, () => known);
    await wrapped.embed!({ model: "e", input: [`a memory with ${KEY}`] });
    expect(seen).toEqual([["a memory with [REDACTED:nougate]"]]);
    expect([wrapped.kind, wrapped.baseUrl]).toEqual(["openai", "https://x"]);
  });
});

describe("a line a chat is sent", () => {
  test("is masked, sent or edited — on the adapter itself, which stays the instance it was", async () => {
    const gateway = new FakeGateway("telegram:nouva");
    const edits: string[] = [];
    const options: unknown[] = [];
    gateway.editMessage = async (_chat: string, _id: string, text: string, how?: unknown) => (edits.push(text), options.push(how), true);
    maskOutbound(gateway, () => known);
    await gateway.send({ gatewayId: "telegram:nouva", chatId: "1", text: `here: ${KEY}` } as OutboundMessage);
    await (gateway as Gateway).editMessage!("1", "m1", `edited: ${KEY}`, { closing: true });
    expect(gateway.sent.map((message) => message.text)).toEqual(["here: [REDACTED:nougate]"]);
    expect(edits).toEqual(["edited: [REDACTED:nougate]"]);
    expect(options).toEqual([{ closing: true }]);
    expect(gateway).toBeInstanceOf(FakeGateway);
  });

  test("is masked in a question answered too: its message written again, by the daemon or as the answer to a press", async () => {
    const gateway = new FakeGateway("telegram:nouva");
    maskOutbound(gateway, () => known);
    const line = `Approved: mysql -p'${KEY}'`;
    const [asked = ""] = await gateway.send({ gatewayId: "telegram:nouva", chatId: "1", text: `May it run mysql -p'${KEY}'?`, buttons: [{ label: `Yes, ${KEY}`, data: "yes" }] });
    await gateway.settleButtons("1", asked, `Waiting: ${KEY}`, [{ label: KEY, data: "yes" }]);
    expect(gateway.sent[0]).toMatchObject({ text: "Waiting: [REDACTED:nougate]", buttons: [{ label: "[REDACTED:nougate]", data: "yes" }] });
    // As Discord carries it out: what the handler answers is the message, with no `settleButtons` between.
    gateway.onPress(async () => ({ notice: `You allowed ${KEY}.`, settled: line, links: [{ label: "Open", url: "https://example.test/a" }] }));
    expect(await gateway.press({ chatId: "1", chatType: "dm", messageId: asked, data: "yes", senderId: "7", senderName: "Mira" })).toEqual({ notice: "You allowed [REDACTED:nougate].", settled: "Approved: mysql -p'[REDACTED:nougate]'", links: [{ label: "Open", url: "https://example.test/a" }] });
    expect(gateway.settled.map((one) => one.text)).toEqual(["Waiting: [REDACTED:nougate]", "Approved: mysql -p'[REDACTED:nougate]'"]);
    // One acknowledged and nothing more stays that.
    gateway.onPress(async () => ({}));
    expect(await gateway.press({ chatId: "1", chatType: "dm", messageId: asked, data: "yes", senderId: "7", senderName: "Mira" })).toEqual({});
  });
});

describe("what a tool answers a connected app", () => {
  test("is masked however deep a value sits in it, and is otherwise the same", () => {
    const answer = { reply: `it is ${KEY}`, steps: [{ seq: 3, text: KEY, data: { args: [null, true, { env: KEY }] } }], partial: undefined };
    expect(maskAll(answer, egressValues(known))).toEqual({ reply: "it is [REDACTED:nougate]", steps: [{ seq: 3, text: "[REDACTED:nougate]", data: { args: [null, true, { env: "[REDACTED:nougate]" }] } }], partial: undefined });
    expect(answer.reply).toContain(KEY);
  });
});

describe("the store", () => {
  test("knows what it holds and what the environment answered for — not a name nobody asked about", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nouride-known-"));
    try {
      const key = "q3m4XK8pX0n0m2gYk1y1Yd8rS2c0Hc3o0W0J8n5s7Vw=";
      const store = await SecretStore.open(dir, { NOUGATE: "from-the-environment-1", UNASKED: "never-resolved-2", NOURIDE_ENCRYPTION_KEY: key });
      await store.set("stored", "stored-value-3");
      // And the store's own key, once (0.8.19): a value that must never leave the daemon either.
      expect(store.knownValues()).toEqual({ stored: "stored-value-3", "the secret store's key": key });
      store.resolve("nougate");
      expect(store.knownValues()).toEqual({ stored: "stored-value-3", nougate: "from-the-environment-1", "the secret store's key": key });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
