/**
 * An agent's coding CLI as the model of Nouride's own work around it (`helper-provider.ts`), on an install set up on a
 * subscription alone: a request in, one helper prompt to the CLI, its words back as a model's answer. The learning
 * pass and the weekly review asked a provider that was not there.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import type { ChatParams, LoadedAgent, StreamChunk } from "@nouride/shared";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { askThroughCli, cliProviderOf, helperCliModel, helperText, providerThroughCli } from "@/modules/external-agents/helper-provider.ts";

const params = (more: Partial<ChatParams> = {}): ChatParams => ({ model: "", messages: [{ role: "user", content: "Is this a skill?", timestamp: 1 }], ...more }) as ChatParams;

describe("a request as the one text a helper prompt is", () => {
  test("the instructions, then what was said; one message of a person's is its words alone", () => {
    expect(helperText(params({ system: "Answer in JSON." }))).toBe("Answer in JSON.\n\nIs this a skill?");
    expect(helperText(params({ system: [{ text: "Answer in JSON." }, { text: "Be brief." }] as never }))).toBe("Answer in JSON.\n\nBe brief.\n\nIs this a skill?");
    expect(helperText(params())).toBe("Is this a skill?");
  });

  test("a conversation keeps who said what, and what is not words is named, never dropped silently", () => {
    const messages = [
      { role: "user", content: "restart it", timestamp: 1 },
      { role: "assistant", content: "done", timestamp: 2 },
      { role: "user", content: [{ type: "text", text: "and this?" }, { type: "image", mimeType: "image/png", data: "" }], timestamp: 3 },
    ];
    expect(helperText(params({ messages: messages as never }))).toBe("user: restart it\n\nassistant: done\n\nuser: and this?\n[image]");
  });
});

describe("the provider that answers through a coding CLI", () => {
  test("its answer is the CLI's words, with no tool call, and the tokens the CLI said the prompt took", async () => {
    const asked: string[] = [];
    const provider = providerThroughCli(async (text) => (asked.push(text), { text: '{"decision":"skip"}', tokens: 1234 }), "Claude Code");
    const answer = await provider.chat(params({ system: "Answer in JSON.", tools: [{ name: "exec" }] as never }));
    expect(asked).toEqual(["Answer in JSON.\n\nIs this a skill?"]);
    expect(answer).toEqual({ text: '{"decision":"skip"}', toolCalls: [], stopReason: "stop", usage: { inputTokens: 1234, outputTokens: 0 }, model: "Claude Code" });
  });

  test("the request's model goes with the text, and an empty one as none", async () => {
    const asked: (string | undefined)[] = [];
    const provider = providerThroughCli(async (_text, model) => (asked.push(model), { text: "ok", tokens: 1 }), "Codex");
    await provider.chat(params({ model: "gpt-5.5-mini" }));
    await provider.chat(params({ model: "" }));
    expect(asked).toEqual(["gpt-5.5-mini", undefined]);
  });

  test("what the CLI is asked for: the agent's lighter or stronger model where the job names it, else its model, never another name", () => {
    const external = { model: "gpt-5.5-codex", smallModel: "gpt-5.5-mini", highModel: "gpt-5.5-pro" };
    expect(helperCliModel(external, "gpt-5.5-mini")).toBe("gpt-5.5-mini");
    expect(helperCliModel(external, "gpt-5.5-pro")).toBe("gpt-5.5-pro");
    expect(helperCliModel(external, "gpt-5.5-codex")).toBe("gpt-5.5-codex");
    expect(helperCliModel(external, undefined)).toBe("gpt-5.5-codex");
    // The agent's `[llm]` model, or one a helper key names: a name on another endpoint.
    expect(helperCliModel(external, "claude-haiku-4-5")).toBe("gpt-5.5-codex");
    expect(helperCliModel({}, "claude-haiku-4-5")).toBeUndefined();
    expect(helperCliModel({ smallModel: "gpt-5.5-mini" }, undefined)).toBeUndefined();
  });

  test("a CLI that says no count gets this daemon's estimate of the words, marked as one: never a zero", async () => {
    const answer = await providerThroughCli(async () => ({ text: "four words of answer", tokens: null }), "Fake").chat(params());
    expect(answer.usage.estimated).toBe(true);
    expect(answer.usage.inputTokens).toBeGreaterThan(0);
    expect(answer.usage.outputTokens).toBeGreaterThan(0);
  });

  test("streamed, it is the same answer in one piece, its usage, and the end", async () => {
    const chunks: StreamChunk[] = [];
    for await (const chunk of providerThroughCli(async () => ({ text: "ok", tokens: 7 }), "Fake").stream(params())) chunks.push(chunk);
    expect(chunks).toEqual([{ type: "text", delta: "ok" }, { type: "usage", usage: { inputTokens: 7, outputTokens: 0 } }, { type: "done", stopReason: "stop" }]);
  });

  test("a CLI that fails is the call's failure, as a provider's is", async () => {
    await expect(providerThroughCli(async () => Promise.reject(new Error("Claude Code is not signed in")), "Claude Code").chat(params())).rejects.toThrow("Claude Code is not signed in");
  });
});

describe("the provider of an agent on a coding CLI", () => {
  const agent = (external?: { cli: string }) => ({ config: { id: "nox", ...(external ? { external } : {}) } }) as unknown as LoadedAgent;
  const clis = { connection: async () => Promise.reject(new Error("started")), row: (id: string) => (id === "claude-code" ? { name: "Claude Code" } : undefined) };

  test("none for an agent a model answers", () => {
    expect(cliProviderOf(clis as never, () => agent())(agent())).toBeUndefined();
  });

  test("its CLI is started when first asked, for the agent as it is loaded now; one gone since has nothing to ask", async () => {
    const loaded = agent({ cli: "claude-code" });
    const made = cliProviderOf(clis as never, (id) => (id === "nox" ? loaded : undefined));
    await expect(made(loaded)!.chat(params())).rejects.toThrow("started");
    const gone = cliProviderOf(clis as never, () => undefined);
    await expect(gone(loaded)!.chat(params())).rejects.toThrow("nox is no longer an agent a coding CLI answers");
  });
});

describe("a helper prompt of an agent with more accounts than one", () => {
  const services: ExternalAgents[] = [];
  const dirs: string[] = [];
  afterEach(async () => {
    for (const service of services.splice(0)) await service.stopAll();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  test("after a restart, goes on one that is not at a limit: the marks kept say which", async () => {
    const dir = mkdtempSync(join(tmpdir(), "helper-account-"));
    dirs.push(dir);
    mkdirSync(privateWorkspace(dir, "coder"), { recursive: true });
    const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [join(import.meta.dir, "fixtures/fake-cli.ts")], install: "x", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: {}, sharedLogin: { env: "FAKE_TOKEN" } as NonNullable<CliRow["sharedLogin"]>, modes: { folder: "a", risky: "a", all: "a" }, instructionFile: "AGENTS.md" };
    const marks = { "fake|first|default": { until: Date.now() + 3_600_000, known: true } };
    const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} }, limits: { load: () => marks, save: () => {} }, accounts: { tokens: { get: (name: string) => name, set: async () => {}, delete: async () => false } } });
    services.push(service);
    const agent = { config: { id: "coder", displayName: "Coder", external: { cli: "fake", accounts: ["first", "second"] } }, persona: { identity: "" }, dir } as unknown as LoadedAgent;

    await askThroughCli(service)(agent, "Is this a skill?");

    expect(service.rotation.accountOf("coder")).toBe("second");
  });
});
