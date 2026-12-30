/**
 * Where a scheduled job's results go: the chat it was proposed in, or the one `to` names.
 *
 * Found on a live install. Asked from the dashboard for a news digest on a person's WhatsApp every morning, an agent
 * could only propose a job that reports to the dashboard's chat, so it wrote "send it with `send`" into the
 * job's prompt. Each run then looked the chat up again, sent the digest as a message of its own, and reported a second
 * time where it was made. `to` is resolved as `send` resolves its own, against the chats of the agent that
 * will run the job, and the card a person turns on says where the results go.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import type { JobDelivery, Tool, ToolContext } from "@nouride/shared";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { deliveryTarget } from "@/modules/cron/addressing.ts";
import { CronStore } from "@/modules/cron/cron.store.ts";
import { ProposalCards } from "@/modules/cron/proposal-cards.ts";
import { turnOnProposal } from "@/modules/cron/proposals.ts";
import { createScheduleTool } from "@/modules/tools/builtins/schedule.ts";
import { describeAddress, type ReachableChat, type SendTargets } from "@/modules/tools/builtins/send-message.ts";

const here: ReachableChat = { gatewayId: "web:dashboard", chatId: "web-1", platform: "web", kind: "dm", people: [{ key: "gading", name: "Gading" }], lastActive: 300 };
const whatsapp: ReachableChat = { gatewayId: "whatsapp:nouva", chatId: "2671@lid", platform: "whatsapp", kind: "dm", people: [{ key: "gading", name: "Gading" }], lastActive: 200 };
const family: ReachableChat = { gatewayId: "whatsapp:nouva", chatId: "1203@g.us", platform: "whatsapp", kind: "group", title: "Keluarga Besar", people: [{ name: "Mira" }], lastActive: 100 };
const noxDm: ReachableChat = { gatewayId: "telegram:nox", chatId: "8142", platform: "telegram", kind: "dm", people: [{ key: "gading", name: "Gading" }], lastActive: 50 };
/** Each agent's own chats: a result goes out on the connection of the agent that runs the job. */
const CHATS: Record<string, SendTargets> = {
  nouva: { chats: [here, whatsapp, family], othersGateways: ["telegram:nox"] },
  nox: { chats: [noxDm], othersGateways: ["whatsapp:nouva"] },
};
const chats = (agentId: string) => CHATS[agentId] ?? { chats: [], othersGateways: [] };

const DASHBOARD = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1", gateway: "web", senderId: "usr_1", workspaceRoots: [] } as unknown as ToolContext;

let dir = "";
let db: SqliteDb;
let store: CronStore;
let cardsSaid: string[];
let tool: Tool;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "results-elsewhere-"));
  db = openDatabase(join(dir, "t.db"));
  await migrate(db);
  store = new CronStore({ db, config: DEFAULT_CONFIG.cron, timezone: "Asia/Jakarta" });
  cardsSaid = [];
  const cards = new ProposalCards({
    store,
    notifier: { ask: async (_target, text) => (cardsSaid.push(text(true)), { ids: ["m1"], buttons: true }), settle: async () => true },
    voice: (_agentId, gatewayId) => gatewayId,
    isAdmin: () => false,
    isOwner: () => true,
    nameOf: String,
    when: () => "every day at 07:00",
    // As the daemon wires it: the job's own chat for results, in the words of the agent that runs it.
    results: (job) => (job.delivery.gatewayId && job.delivery.chatId ? describeAddress(chats(job.agentId), { gatewayId: job.delivery.gatewayId, chatId: job.delivery.chatId }) : null),
  });
  tool = createScheduleTool({ store, timezone: () => "Asia/Jakarta", agentExists: (id) => id === "nouva" || id === "nox", post: (job) => cards.post(job), chats });
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const propose = (args: Record<string, unknown>, ctx = DASHBOARD) => tool.execute({ name: "Berita pagi", when: "cron 0 7 * * *", prompt: "Write a digest of today's news in Indonesia.", ...args }, ctx);
const jobs = () => store.list({ includeDisabled: true });

describe("a job's results", () => {
  test("go to the group an emoji names, not to another whose name is an emoji too", async () => {
    const group = (chatId: string, title: string): ReachableChat => ({ ...family, chatId, title });
    const before = CHATS.nouva!.chats;
    CHATS.nouva!.chats = [...before, group("1@g.us", "❤️"), group("2@g.us", "⚽")];
    try {
      expect((await propose({ to: "⚽" })).isError).toBe(false);
      expect(jobs()[0]!.delivery.chatId).toBe("2@g.us");
    } finally {
      CHATS.nouva!.chats = before;
    }
  });

  test("go to the chat `to` names: kept on the job, and said on its card and in the tool's answer, in words", async () => {
    const result = await propose({ to: "whatsapp:nouva:2671@lid" });
    expect(result.isError).toBe(false);
    const job = jobs()[0]!;
    expect(job.delivery).toEqual({ mode: "announce", gatewayId: "whatsapp:nouva", chatId: "2671@lid" });
    // Made here: its card is here, and so is who answers it.
    expect(job.target).toEqual({ gatewayId: "web:dashboard", chatId: "web-1" });
    expect(job.enabled).toBe(false);
    expect(cardsSaid[0]).toContain("Results: sent to the whatsapp one-to-one with Gading, not here");
    expect(result.content).toContain("Each run's result goes to the whatsapp one-to-one with Gading, not here.");
  });

  test("a group by its name, however it is cased", async () => {
    expect((await propose({ to: "keluarga besar" })).isError).toBe(false);
    expect(jobs()[0]!.delivery).toMatchObject({ gatewayId: "whatsapp:nouva", chatId: "1203@g.us" });
    expect(cardsSaid[0]).toContain('Results: sent to the whatsapp group "Keluarga Besar" (Mira), not here');
  });

  test("come here with no `to`, and with a `to` that names this chat: the card says here", async () => {
    await propose({});
    await propose({ name: "Kedua", to: "web:dashboard:web-1" });
    for (const job of jobs()) {
      expect(job.delivery.gatewayId).toBeUndefined();
      expect(job.delivery.chatId).toBeUndefined();
    }
    expect(cardsSaid).toHaveLength(2);
    for (const card of cardsSaid) expect(card).toContain("Results: here");
  });

  test("a person with several chats is not guessed at, and a name that is no chat is refused: nothing is proposed, and the chats are listed", async () => {
    const several = await propose({ to: "gading" });
    expect(several.isError).toBe(true);
    expect(several.content).toStartWith('`to` names no chat its results could go to. "gading" has 2 chats you can reach.');
    expect(several.content).toContain("`whatsapp:nouva:2671@lid`");
    const none = await propose({ to: "kantor" });
    expect(none.content).toStartWith('`to` names no chat its results could go to. No chat you can reach is "kantor".');
    expect(jobs()).toEqual([]);
    expect(cardsSaid).toEqual([]);
  });

  test("for a job another agent runs, `to` is one of that agent's chats: its own connection sends the result", async () => {
    // Nouva's WhatsApp is not Nox's to send through.
    const refused = await propose({ agent: "nox", to: "whatsapp:nouva:2671@lid" });
    expect(refused.isError).toBe(true);
    expect(refused.content).toContain("whatsapp:nouva is another agent's connection");
    expect((await propose({ agent: "nox", to: "telegram:nox:8142" })).isError).toBe(false);
    const job = jobs()[0]!;
    expect(job.agentId).toBe("nox");
    expect(job.delivery).toMatchObject({ gatewayId: "telegram:nox", chatId: "8142" });
    expect(cardsSaid[0]).toContain("Results: sent to the telegram one-to-one with Gading, not here");
  });

  test("with `once`, both are kept", async () => {
    await propose({ to: "whatsapp:nouva:2671@lid", once: true, for: "2d" });
    expect(jobs()[0]!.delivery).toEqual({ mode: "announce", once: true, lasts: 2 * 86_400_000, gatewayId: "whatsapp:nouva", chatId: "2671@lid" });
  });

  test("a change that says no `to` keeps where the job it replaces sends; one that says a `to` moves it", async () => {
    await propose({ to: "whatsapp:nouva:2671@lid" });
    const first = jobs()[0]!;
    store.settleProposal(first.id, "Gading");
    store.setEnabled(first.id, true, "Gading");
    cardsSaid = [];

    await propose({ replaces: first.id, when: "cron 0 6 * * *" });
    const sameChat = jobs().find((job) => job.proposal?.replaces === first.id)!;
    expect(sameChat.delivery).toMatchObject({ gatewayId: "whatsapp:nouva", chatId: "2671@lid" });
    expect(cardsSaid[0]).toContain("Results: sent to the chat they go to now, not here");
    store.delete(sameChat.id, "t");

    await propose({ replaces: first.id, to: "Keluarga Besar" });
    const moved = jobs().find((job) => job.proposal?.replaces === first.id)!;
    expect(moved.delivery).toMatchObject({ gatewayId: "whatsapp:nouva", chatId: "1203@g.us" });
    expect(cardsSaid[1]).toContain('Results: sent to the whatsapp group "Keluarga Besar" (Mira), not here');
  });

  test("the chat they stay in is named to nobody who asks for a change from another one: it may be a person's number", async () => {
    const hers = store.create({ agentId: "nouva", name: "Berita", trigger: { kind: "cron", expr: "0 7 * * *" }, payload: { kind: "agentTurn", message: "x" }, target: { gatewayId: "web:dashboard", chatId: "web-9" }, delivery: { mode: "announce", gatewayId: "whatsapp:nouva", chatId: "62811000222@s.whatsapp.net" }, owner: "web:u1", createdBy: "cli" });
    const { content } = await propose({ replaces: hers.id });
    expect([content, cardsSaid.at(-1)!].filter((said) => said.includes("62811000222"))).toEqual([]);
    expect(content).toContain("Each run's result goes to the chat it goes to now, not here.");
    expect(cardsSaid.at(-1)).toContain("Results: sent to the chat they go to now, not here");
    // Changed again while it waits, the card posted anew says no more.
    await propose({ replaces: jobs().find((job) => job.proposal)!.id, when: "cron 0 5 * * *" });
    expect(cardsSaid).toHaveLength(2);
    expect(cardsSaid.at(-1)).not.toContain("62811000222");
  });

  test("a change asked for from another chat keeps where they went and the job its own chat; one that names that chat moves them alone", async () => {
    const inGroup = { ...DASHBOARD, gatewayId: "whatsapp:nouva", chatId: "1203@g.us", gateway: "whatsapp", senderId: "628999" } as ToolContext;
    await propose({}, inGroup);
    const digest = jobs()[0]!;
    store.update(digest.id, { session: "isolated" }, "Gading");
    turnOnProposal(store, digest.id, { actor: "Mira", as: "628999" });
    const accepted = async (args: Record<string, unknown>) => {
      const answer = await propose({ replaces: digest.id, ...args });
      const turned = turnOnProposal(store, jobs().find((job) => job.proposal)!.id, { actor: "Gading", as: "usr_1" });
      return { answer, job: "job" in turned ? turned.job : null };
    };

    const later = await accepted({ when: "cron 0 6 * * *" });
    expect(cardsSaid.at(-1)).toContain("Results: sent to the chat they go to now, not here");
    expect(later.answer.content).toContain("Each run's result goes to the chat it goes to now, not here.");
    // Its own chat is also where what it remembers between runs is kept.
    expect(later.job).toMatchObject({ id: digest.id, trigger: { expr: "0 6 * * *" }, target: digest.target, session: "isolated" });
    expect(later.job!.delivery).toEqual({ mode: "announce" });

    const moved = await accepted({ to: "web:dashboard:web-1" });
    expect(cardsSaid.at(-1)).toContain("Results: here");
    expect(moved.job).toMatchObject({ target: digest.target, delivery: { gatewayId: "web:dashboard", chatId: "web-1" } });
  });

  test("a proposal still waiting keeps the chat its card is in, wherever a change to it is asked for", async () => {
    await propose({});
    const card = jobs()[0]!;
    const inGroup = { ...DASHBOARD, gatewayId: "whatsapp:nouva", chatId: "1203@g.us", gateway: "whatsapp", senderId: "628999" } as ToolContext;
    const answer = await propose({ replaces: card.id, when: "cron 0 6 * * *" }, inGroup);
    expect(jobs()).toHaveLength(1);
    expect(jobs()[0]).toMatchObject({ id: card.id, target: { gatewayId: "web:dashboard", chatId: "web-1" }, trigger: { expr: "0 6 * * *" } });
    // The card says "here" in the chat it stands in, so that is where the runs report.
    expect(cardsSaid.at(-1)).toContain("Results: here");
    expect(jobs()[0]!.delivery.chatId).toBeUndefined();
    expect(answer.content).toContain("It stays off until a person turns it on from its card, in the chat it was proposed in and not this one.");
    // `to` is read from there too: that chat is "here", and the one the change came from is another.
    await propose({ replaces: card.id, to: "web:dashboard:web-1" }, inGroup);
    expect(jobs()[0]!.delivery.chatId).toBeUndefined();
    await propose({ replaces: card.id, to: "whatsapp:nouva:1203@g.us" }, inGroup);
    expect(jobs()[0]!.delivery).toMatchObject({ gatewayId: "whatsapp:nouva", chatId: "1203@g.us" });
    expect(cardsSaid.at(-1)).toContain("not here");
  });

  test("the tool says it, in the words a model reads: where results go, and that a run needs no send for them", () => {
    expect(tool.definition.description).toContain("Each run's result comes to this chat; `to` sends it to another one instead, so no run needs `send` for its result or a file.");
    const fields = tool.definition.parameters.properties as Record<string, { description?: string }>;
    expect(fields.to?.description).toBe("A run's result and the files it sends go there: as `send`'s `to`.");
  });
});

describe("a change that waits while its job's results are sent elsewhere", () => {
  const digest = (delivery: JobDelivery) =>
    store.create({ agentId: "nouva", name: "Berita", trigger: { kind: "cron", expr: "0 7 * * *" }, payload: { kind: "agentTurn", message: "x" }, target: { gatewayId: "whatsapp:nouva", chatId: "62811000222@s.whatsapp.net" }, delivery, createdBy: "cli" });
  const waiting = () => jobs().find((job) => job.proposal)!;
  const accepted = () => {
    const turned = turnOnProposal(store, waiting().id, { actor: "Gading", as: "usr_1" });
    return "job" in turned ? turned.job.delivery : turned;
  };

  test("leaves them where the owner put them, and says so when it is changed again, in both ways an owner moves them", async () => {
    for (const moved of [{ target: { gatewayId: "whatsapp:nouva", chatId: "1203@g.us" } }, { delivery: { mode: "announce" as const, gatewayId: "whatsapp:nouva", chatId: "1203@g.us" } }]) {
      const live = digest({ mode: "announce" });
      await propose({ replaces: live.id });
      expect(cardsSaid.at(-1)).toContain("Results: sent to the chat they go to now, not here");
      store.update(live.id, moved, "Gading");
      const { content } = await propose({ replaces: waiting().id, when: "cron 0 5 * * *" });
      expect(content).toContain("Each run's result goes to the chat it goes to now, not here.");
      expect(cardsSaid.at(-1)).toContain("Results: sent to the chat they go to now, not here");
      expect([content, cardsSaid.at(-1)!].filter((said) => said.includes("62811000222"))).toEqual([]);
      accepted();
      const now = store.get(live.id)!;
      expect({ trigger: now.trigger, to: deliveryTarget(now) }).toEqual({ trigger: { kind: "cron", expr: "0 5 * * *" }, to: { gatewayId: "whatsapp:nouva", chatId: "1203@g.us" } });
      store.delete(live.id, "t");
    }
  });

  test("goes to the chat that it names itself", async () => {
    const live = digest({ mode: "announce" });
    await propose({ replaces: live.id, to: "Keluarga Besar" });
    store.update(live.id, { delivery: { mode: "announce", gatewayId: "whatsapp:nouva", chatId: "2671@lid" } }, "Gading");
    expect(accepted()).toEqual({ mode: "announce", gatewayId: "whatsapp:nouva", chatId: "1203@g.us" });
    // Told there, also once the owner wants the automation quiet.
    await propose({ replaces: live.id, to: "web:dashboard:web-1" });
    store.update(live.id, { delivery: { mode: "none" } }, "Gading");
    expect(accepted()).toEqual({ mode: "announce", gatewayId: "web:dashboard", chatId: "web-1" });
  });

  test("tells nobody, or tells, as the owner has set it since: but for a mission, which always tells", async () => {
    const live = digest({ mode: "announce", gatewayId: "web:dashboard", chatId: "web-1" });
    const after = async (set: JobDelivery, args: Record<string, unknown> = {}) => {
      await propose({ replaces: live.id, ...args });
      store.update(live.id, { delivery: set }, "Gading");
      return accepted();
    };
    // Where the card said "here", and the change would tell once.
    expect(await after({ mode: "none" }, { once: true, for: "30d" })).toEqual({ mode: "none", lasts: 30 * 86_400_000, endsAt: expect.any(Number) });
    expect(await after({ mode: "announce" })).toMatchObject({ mode: "announce" });
    expect(await after({ mode: "none" }, { prompt: undefined, mission: "The digest is written." })).toMatchObject({ mode: "announce" });
    expect(deliveryTarget(store.get(live.id)!)).toEqual(live.target);
  });

  test("tells in the quiet hours too, or no longer, as the owner has set it since: also where the change names a chat", async () => {
    const always = { atOnce: true as const };
    for (const to of [undefined, "Keluarga Besar"]) {
      for (const [was, set] of [[{}, always], [always, {}]]) {
        const live = digest({ mode: "announce", ...was });
        await propose({ replaces: live.id, to });
        store.update(live.id, { delivery: { mode: "announce", ...set } }, "Gading");
        expect(accepted()).toEqual({ mode: "announce", ...set, ...(to ? { gatewayId: "whatsapp:nouva", chatId: "1203@g.us" } : {}) });
        store.delete(live.id, "t");
      }
    }
    // Set on the change itself, on its own page, it stands.
    const live = digest({ mode: "announce" });
    await propose({ replaces: live.id });
    store.update(waiting().id, { delivery: { ...waiting().delivery, ...always } }, "Gading");
    store.update(live.id, { name: "Berita pagi ini" }, "Gading");
    expect(accepted()).toMatchObject({ mode: "announce", ...always });
  });

  test("goes to the other app at the address it has by then, or to the chat they were taken back to", async () => {
    const first = digest({ mode: "webhook", webhookUrl: "https://hooks.example/in/old" });
    await propose({ replaces: first.id });
    store.update(first.id, { delivery: { mode: "webhook", webhookUrl: "https://hooks.example/in/new" } }, "Gading");
    expect(accepted()).toEqual({ mode: "webhook", webhookUrl: "https://hooks.example/in/new" });
    await propose({ replaces: first.id });
    store.update(first.id, { delivery: { mode: "announce" } }, "Gading");
    expect(accepted()).toEqual({ mode: "announce" });
  });

  test("is as it was where the job is changed in anything else", async () => {
    const live = digest({ mode: "announce" });
    await propose({ replaces: live.id, once: true, for: "30d" });
    const before = waiting().delivery;
    store.update(live.id, { name: "Berita pagi" }, "Gading");
    expect(waiting().delivery).toEqual(before);
  });
});

describe("a change to a job that tells no chat", () => {
  test("keeps it so, and neither its card nor the answer names a chat, or the address another app is sent results at", async () => {
    const live = (delivery: { mode: "none" } | { mode: "webhook"; webhookUrl: string }) =>
      store.create({ agentId: "nouva", name: "Berita", trigger: { kind: "cron", expr: "0 7 * * *" }, payload: { kind: "agentTurn", message: "x" }, target: { gatewayId: "whatsapp:nouva", chatId: "1203@g.us" }, delivery, createdBy: "cli" });
    const said = async (id: string) => {
      const { content } = await propose({ replaces: id });
      return { names: content.includes("result goes to") || content.includes("hooks.example"), results: /^Results: .*$/m.exec(cardsSaid.at(-1)!)?.[0] };
    };
    expect(await said(live({ mode: "none" }).id)).toEqual({ names: false, results: "Results: kept with each run, and nothing is sent" });
    expect(await said(live({ mode: "webhook", webhookUrl: "https://hooks.example/in/k3y" }).id)).toEqual({ names: false, results: "Results: sent to another app, as they are now" });
  });
});

describe("a chat named for a quiet job's results", () => {
  test("is told", async () => {
    const quiet = store.create({ agentId: "nouva", name: "Berita", trigger: { kind: "cron", expr: "0 7 * * *" }, payload: { kind: "agentTurn", message: "x" }, target: { gatewayId: "web:dashboard", chatId: "web-1" }, delivery: { mode: "none" }, createdBy: "cli" });
    expect((await propose({ replaces: quiet.id, to: "keluarga besar" })).isError).toBe(false);
    expect(jobs().find((job) => job.proposal)!.delivery).toEqual({ mode: "announce", gatewayId: "whatsapp:nouva", chatId: "1203@g.us" });
  });
});
