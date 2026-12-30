/**
 * A command's reply with buttons under it, through the pipeline that runs: `/drafts` typed in a chat leaves with a
 * draft's Approve, Deny and Show where the connection carries buttons, whoever rewrites the message later is told
 * where it went, and a press is answered for a person the daemon knows by name and for nobody else.
 *
 * The cards' own tests (`reflection/draft-cards.test.ts`) hand the command its context; here the context is the
 * pipeline's, so the button a person sees is the one the path that runs put there.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Notifier } from "@/commons/notify.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import { DraftCards } from "@/modules/reflection/draft-cards.ts";
import { DraftStore, ReflectionEngine } from "@/modules/reflection/index.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

/** The door closed to everybody not named, and one person named: who types and presses in these tests unless one says. */
const closed = { security: { access: { mode: "allowlist", allowlist: ["telegram:main:user-1"] } } };

/** A daemon with one draft waiting, its cards wired as boot wires them, on a connection with buttons or without. */
async function withDraft(options: { buttons: boolean; config?: Record<string, unknown>; agents?: BenchOptions["agents"] }) {
  const gateway = new FakeGateway();
  gateway.buttons = options.buttons;
  let engine!: ReflectionEngine;
  let cards!: DraftCards;
  const bench: Bench = await pipelineBench({
    gateway,
    config: options.config ?? closed,
    ...(options.agents ? { agents: options.agents } : {}),
    deps: ({ db, agentsDir, registry, providers, gateways }) => {
      const notifier = new Notifier({ gateways });
      cards = new DraftCards({ notifier, drafts: () => engine, mayAnswer: (press) => bench.pipeline.isAdmin(press) || bench.pipeline.takesCommandsFrom(press), nameOf: (id) => registry.get(id)?.config.displayName || id });
      engine = new ReflectionEngine({
        config: { mode: "ask", model: "", notifyChat: true },
        drafts: new DraftStore(db),
        // Nothing learns in these tests: a draft is put in the queue as a pass would leave it.
        toolMemory: { record: () => {}, recentFailures: () => [] } as never,
        registry,
        providers,
        agentsDir,
        notifier,
        cards,
      });
      return { reflection: engine } as Partial<PipelineDeps>;
    },
  });
  benches.push(bench);
  bench.pipeline.attach();
  routePresses([gateway], [cards]);
  const draft = new DraftStore(bench.db).create({
    agentId: "nouva",
    gatewayId: gateway.id,
    chatId: "chat-1",
    sessionId: "ses_1",
    triggerKind: "error_recovery",
    triggerReason: "two failures, then a fix that worked",
    name: "restart-stuck-ingress",
    description: "Use when the ingress answers 502 after a node reboot.",
    requires: "kubectl",
    body: "## Procedure\n1. `kubectl rollout restart`",
  });
  const typed = async (text: string, more: Parameters<typeof envelope>[0] = {}) => {
    const before = gateway.sent.length;
    gateway.receive(envelope({ id: `m${before + 1}`, timestamp: Date.now(), text, ...more }));
    await eventually(() => gateway.sent.length > before, 4_000, `an answer to ${text}`);
    return gateway.sent.at(-1)!;
  };
  return { bench, gateway, engine, draft, typed };
}

describe("`/drafts` typed in a chat", () => {
  test("leaves with the draft's three buttons where the connection carries them, and a press on one decides", async () => {
    const { bench, gateway, engine, draft, typed } = await withDraft({ buttons: true });
    const said = await typed("/drafts");
    expect(said.text).toContain("**restart-stuck-ingress**");
    // Whose it is, by the name its person knows the agent by.
    expect(said.text).toContain(`\n_${bench.registry.get(draft.agentId)!.config.displayName}, `);
    expect(said.text).not.toContain("/drafts");
    expect((said.buttons ?? []).map((button) => [button.label, button.data])).toEqual([
      ["Approve", `draft:yes:${draft.id}`],
      ["Deny", `draft:no:${draft.id}`],
      ["Show", `draft:show:${draft.id}`],
    ]);

    const answer = await gateway.press({ chatId: "chat-1", chatType: "dm", messageId: `${gateway.id}#1`, data: `draft:no:${draft.id}`, senderId: "user-1", senderName: "Gading" });
    expect(answer.notice).toBe("Discarded.");
    expect(engine.get(draft.id)).toBeNull();
    expect(gateway.sent[0]!.buttons).toBeUndefined();
    expect(gateway.sent[0]!.text).toBe("🗑️ **restart-stuck-ingress**: discarded by Gading. The draft and its transcript are gone.");
  });

  test("its replies are rewritten when the draft is decided somewhere else: the pipeline said where each went", async () => {
    const { gateway, engine, draft, typed } = await withDraft({ buttons: true });
    await typed("/drafts show restart-stuck-ingress");
    expect((gateway.sent[0]!.buttons ?? []).map((button) => button.label)).toEqual(["Approve", "Deny"]);
    // The list of one draft carries that draft's buttons too.
    await typed("/drafts");

    expect(engine.deny(draft.id, "cli")).toEqual({ ok: true });
    await eventually(() => gateway.settled.length === 2, 2_000, "both replies rewritten");
    expect(gateway.settled.map((one) => one.messageId).sort()).toEqual([`${gateway.id}#1`, `${gateway.id}#2`]);
    expect(gateway.settled[0]!.text).toBe("🗑️ **restart-stuck-ingress**: discarded. The draft and its transcript are gone.");
    for (const message of gateway.sent) expect(message.buttons).toBeUndefined();
  });

  test("carries no button and says the commands where the connection has none", async () => {
    const { typed } = await withDraft({ buttons: false });
    const said = await typed("/drafts");
    expect(said.buttons).toBeUndefined();
    expect(said.text).toContain("`/drafts approve <name>`: add it to the skills");
  });
});

describe("who a press answers for", () => {
  test("behind a closed door: the person on the allowlist, and not a stranger in the same room", async () => {
    const { bench, gateway, engine, draft, typed } = await withDraft({ buttons: true });
    expect(bench.pipeline.takesCommandsFrom({ gatewayId: gateway.id, chatId: "chat-1", senderId: "user-1" })).toBe(true);
    expect(bench.pipeline.takesCommandsFrom({ gatewayId: gateway.id, chatId: "chat-1", senderId: "stranger" })).toBe(false);

    await typed("/drafts");
    const pressed = (senderId: string) => gateway.press({ chatId: "chat-1", chatType: "group", messageId: `${gateway.id}#1`, data: `draft:yes:${draft.id}`, senderId, senderName: senderId });
    expect(await pressed("stranger")).toEqual({ notice: "Only a person this Nouride has let in can answer this one." });
    expect(engine.pending()).toHaveLength(1);
    expect((gateway.sent[0]!.buttons ?? []).map((button) => button.label)).toEqual(["Approve", "Deny", "Show"]);

    expect((await pressed("user-1")).notice).toBe("Approved.");
    expect(engine.pending()).toHaveLength(0);
  });

  test("somebody let in by their username, whose number nobody knew: they press as they write", async () => {
    const { bench, gateway, engine, draft, typed } = await withDraft({ buttons: true, config: { security: { access: { mode: "allowlist", allowlist: ["telegram:main:@Mira_K"] } } } });
    await typed("/drafts", { senderId: "9001", senderAlso: ["@mira_k"] });
    const pressed = (senderAlso?: string[]) => gateway.press({ chatId: "chat-1", chatType: "group", messageId: `${gateway.id}#1`, data: `draft:yes:${draft.id}`, senderId: "9001", senderName: "Mira", ...(senderAlso ? { senderAlso } : {}) });
    expect([await pressed(), await pressed(["@sam_l"])]).toEqual(Array(2).fill({ notice: "Only a person this Nouride has let in can answer this one." }));
    expect((await pressed(["@mira_k"])).notice).toBe("Approved.");
    expect(engine.pending()).toHaveLength(0);
    expect(bench.pipeline.takesCommandsFrom({ gatewayId: gateway.id, chatId: "chat-1", senderId: "9002" })).toBe(false);
  });

  test("a stranger an open agent lets in has no `/drafts`, and no button of it either", async () => {
    // The agent's own door open on its bot, the install's closed: its strangers have three commands and no more.
    const { bench, gateway, engine, draft, typed } = await withDraft({
      buttons: true,
      agents: [{ id: "nouva", configToml: '[agent]\ndisplay_name = "Nouva"\naccess = "open"\n\n[open]\nmax_daily_tokens = 1000000\nmax_daily_messages_per_person = 50\n\n[llm]\nprovider = "test"\n' }],
      config: { security: { access: { mode: "pair", allowlist: ["owner-1"] } }, gateways: { telegram: { main: { enabled: true, token: "t-main", agent: "nouva" } } } },
    });
    expect(bench.pipeline.takesCommandsFrom({ gatewayId: gateway.id, chatId: "dm-9", senderId: "visitor" })).toBe(false);
    expect(bench.pipeline.takesCommandsFrom({ gatewayId: gateway.id, chatId: "dm-1", senderId: "owner-1" })).toBe(true);
    expect((await typed("/drafts", { chatId: "dm-9", senderId: "visitor" })).text).toBe("That command is not for this chat. /help shows what is.");
    const answer = await gateway.press({ chatId: "dm-9", chatType: "dm", messageId: `${gateway.id}#1`, data: `draft:yes:${draft.id}`, senderId: "visitor", senderName: "Visitor" });
    expect(answer).toEqual({ notice: "Only a person this Nouride has let in can answer this one." });
    expect(engine.pending()).toHaveLength(1);
  });
});
