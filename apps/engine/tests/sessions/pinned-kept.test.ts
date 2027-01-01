/**
 * A conversation somebody pinned is kept past `[retention] session_days`, all of it: what was said, each turn with its
 * steps and its helpers', its notices, and its files with the copies its agent opens. Over the daily sweep itself
 * (`boot/maintenance.ts`) and the real stores: each has rows of its own to pass over, and one that did not would leave a
 * transcript with nothing under it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { removePath } from "@nouride/runtime";
import { childSessionId, sessionIdFor, type GlobalConfig, type SessionKey } from "@nouride/shared";
import { startRetentionSweep } from "@/boot/maintenance.ts";
import { openAndMigrate } from "@/db/index.ts";
import { placedIn } from "@/modules/attachments/agent-folder.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { AttachmentStore, isStored } from "@/modules/attachments/store.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { endConversation, type ConversationEndDeps } from "@/modules/pipeline/conversation-end.ts";
import { ConversationPinStore } from "@/modules/sessions/conversation-pins.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { cheapPasswords, tempDir, turnStore } from "../helpers.ts";
import { eventually } from "../wait.ts";

const DAY = 86_400_000;
const NOUVA = { agentId: "nouva", gatewayId: "telegram:nouva" };

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

async function house() {
  const dir = tempDir("pinned-kept");
  cleanup.push(() => removePath(dir));
  const db = await openAndMigrate(join(dir, "t.db"));
  cleanup.push(() => db.close());
  const users = new UserStore({ db, passwords: cheapPasswords });
  const account = async (username: string) => (await users.create({ username, password: "correct horse battery", role: "operator", createdBy: "test" })).id;
  const [rina, mira] = [await account("rina"), await account("mira")];
  const sessions = new SessionStore(db);
  const turns = turnStore(db);
  const chatEvents = new ChatEventStore(db);
  const attachmentIndex = new ChatAttachmentIndex(db);
  const pins = new ConversationPinStore(db);
  const files = (now?: Date) => new AttachmentStore({ rootDir: join(dir, "attachments"), maxBytes: 10_000, ...(now ? { now: () => now } : {}) });
  const own = (agentId: string) => join(dir, "private", agentId);

  /** A conversation as its turn leaves it, every part of it `ago` days old. */
  const talked = async (where: SessionKey, ago: number) => {
    const at = Date.now() - ago * DAY;
    const id = sessionIdFor(where);
    const [stored] = await placedIn(own(where.agentId), where.agentId, [
      await files(new Date(at)).store(where, { type: "file", mimeType: "application/pdf", filename: "invoice.pdf" }, async () => new TextEncoder().encode("%PDF-1.7"), 0),
    ]);
    if (!stored || !isStored(stored) || !stored.openAt) throw new Error("the file was not stored");
    attachmentIndex.register({ key: id, gateway: "telegram", gatewayId: where.gatewayId, chatId: where.chatId, name: "invoice.pdf", mimeType: "application/pdf", kind: "file", localPath: stored.localPath, at });
    const asked = turns.begin({ sessionId: id, ...where, senderId: "814", prompt: "check this invoice" });
    const helper = turns.begin({ sessionId: childSessionId(id, "sub"), ...where, prompt: "GOAL\nadd it up", cause: { via: "delegate", parent: asked } });
    for (const turn of [helper, asked]) {
      turns.step(turn, "note", "reading it");
      turns.finish(turn, { status: "done", reply: "It adds up.", model: "m" });
      db.prepare("UPDATE turn_records SET started_at = ?, ended_at = ? WHERE id = ?").run(at, at, turn);
      db.prepare("UPDATE events SET at = ? WHERE turn_id = ?").run(at, turn);
    }
    sessions.save(where, [{ role: "user", content: "check this invoice", timestamp: at }], 1);
    db.prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(at, id);
    chatEvents.record({ gatewayId: where.gatewayId, chatId: where.chatId, audience: "ui", kind: "note", text: "The mission has started.", at });
    return { where, id, turns: [asked, helper], file: stored.localPath, copy: stored.openAt };
  };

  const steps = db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM events WHERE turn_id = ? AND kind = 'note'");
  /** How much of a conversation there is: one of each, but for its turn's and its helper's. */
  const left = (one: Awaited<ReturnType<typeof talked>>) => ({
    said: sessions.load(one.where).messages.length,
    turns: one.turns.filter((turn) => turns.get(turn) !== null).length,
    steps: one.turns.reduce((sum, turn) => sum + (steps.get(turn)?.n ?? 0), 0),
    notices: chatEvents.forChat(one.where.gatewayId, one.where.chatId).length,
    listed: attachmentIndex.recent({ gateway: "telegram", ...one.where, chatType: "dm" }, 9).length,
    file: Number(existsSync(one.file)),
    copy: Number(existsSync(one.copy)),
  });

  const nothing = { sweep: () => 0 };
  const forgotten: string[] = [];
  const sweep = () => {
    const timer = startRetentionSweep({
      config: { ...DEFAULT_CONFIG, daemon: { ...DEFAULT_CONFIG.daemon, dataDir: dir, workspaceDir: dir } } as GlobalConfig,
      sessions, turns, chatEvents, attachmentIndex, conversationPins: pins,
      attachments: files(),
      forgetCliSession: (agentId, gatewayId, chatId) => forgotten.push(`${agentId} ${gatewayId} ${chatId}`),
      agentFolders: () => ["nouva", "nero"].map((agentId) => ({ agentId, own: own(agentId) })),
      ...({ usage: nothing, roomMessages: nothing, spill: nothing, uploads: nothing, audit: nothing, approvals: nothing, logs: nothing, drafts: nothing, jobs: { sweepLogs: () => 0 }, cron: { sweepRuns: () => 0 } } as never as Pick<Parameters<typeof startRetentionSweep>[0], "usage" | "roomMessages" | "spill" | "uploads" | "audit" | "approvals" | "logs" | "drafts" | "jobs" | "cron">),
    });
    clearInterval(timer);
  };
  const deleteByHand = (where: SessionKey) =>
    endConversation(
      { sessions, turns, chatEvents, approvals: { expireAll: () => 0 }, authorship: { setHops: () => undefined }, modelOverrides: { clear: () => undefined, clearEffort: () => undefined }, stopTurns: () => 0, rebase: () => undefined, platformOf: () => "telegram" } as never as ConversationEndDeps,
      where,
      "delete",
    );
  return { rina, mira, forgotten, pins, talked, left, sweep, deleteByHand, pinRows: () => db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM conversation_pins").get()!.n };
}

const WHOLE = { said: 1, turns: 2, steps: 2, notices: 1, listed: 1, file: 1, copy: 1 };
const GONE = { said: 0, turns: 0, steps: 0, notices: 0, listed: 0, file: 0, copy: 0 };

/** Once the sweep has removed these copies: after the rest, each as its agent. */
const copiesGone = (...ones: { copy: string }[]) => eventually(() => ones.every((one) => !existsSync(one.copy)));

describe("the daily sweep and a pinned conversation", () => {
  test("one nobody has written in for its days is kept whole while it is pinned; the ones beside it go whole", async () => {
    const h = await house();
    const pinned = await h.talked({ ...NOUVA, chatId: "814" }, 40);
    const plain = await h.talked({ ...NOUVA, chatId: "233" }, 40);
    // The same person with another agent: the same chat id, on that agent's own connection.
    const withNero = await h.talked({ agentId: "nero", gatewayId: "telegram:nero", chatId: "814" }, 40);
    // A thread of the pinned chat, whose id goes on from its.
    const thread = await h.talked({ ...NOUVA, chatId: "814:7" }, 40);
    const recent = await h.talked({ ...NOUVA, chatId: "300" }, 10);
    h.pins.add(h.rina, "nouva", pinned.id);
    h.sweep();
    await copiesGone(plain, withNero, thread);
    expect([plain, withNero, thread].map(h.left)).toEqual([GONE, GONE, GONE]);
    expect([pinned, recent].map(h.left)).toEqual([WHOLE, WHOLE]);
    expect(h.pins.of(h.rina, "nouva")).toEqual([pinned.id]);
  });

  test("a removed conversation's coding-CLI session is let go with it, and a kept one's is not", async () => {
    const h = await house();
    const pinned = await h.talked({ ...NOUVA, chatId: "814" }, 40);
    await h.talked({ ...NOUVA, chatId: "233" }, 40);
    await h.talked({ ...NOUVA, chatId: "300" }, 10);
    h.pins.add(h.rina, "nouva", pinned.id);
    h.sweep();
    expect(h.forgotten).toEqual(["nouva telegram:nouva 233"]);
    // Boot hands the sweep the CLIs' own `forgetSession`, the one `/new` goes to.
    expect(readFileSync(join(import.meta.dir, "../../src/boot/timers.ts"), "utf8")).toContain("input.externalAgents?.forgetSession(agentId, gatewayId, chatId)");
  });

  test("one another account alone pinned is kept too; unpinned by the last of them, it goes by its own age", async () => {
    const h = await house();
    const old = await h.talked({ ...NOUVA, chatId: "814" }, 40);
    const recent = await h.talked({ ...NOUVA, chatId: "300" }, 10);
    for (const one of [old, recent]) for (const account of [h.rina, h.mira]) h.pins.add(account, "nouva", one.id);
    for (const one of [old, recent]) h.pins.remove(h.rina, one.id);
    h.sweep();
    expect([old, recent].map(h.left)).toEqual([WHOLE, WHOLE]);
    for (const one of [old, recent]) h.pins.remove(h.mira, one.id);
    h.sweep();
    await copiesGone(old);
    expect([old, recent].map(h.left)).toEqual([GONE, WHOLE]);
  });

  test("one deleted by hand goes at once, pinned or not, its pins with it, and nothing keeps its files past their days", async () => {
    const h = await house();
    const pinned = await h.talked({ ...NOUVA, chatId: "814" }, 40);
    for (const account of [h.rina, h.mira]) h.pins.add(account, "nouva", pinned.id);
    await h.deleteByHand(pinned.where);
    expect(h.left(pinned)).toMatchObject({ said: 0, turns: 0, steps: 0, notices: 0 });
    expect(h.pinRows()).toBe(0);
    h.sweep();
    await copiesGone(pinned);
    expect(h.left(pinned)).toEqual(GONE);
  });

  test("one still written in keeps its first turns while it is pinned, which an unpinned one loses at their days", async () => {
    const h = await house();
    const [pinned, plain] = [await h.talked({ ...NOUVA, chatId: "814" }, 40), await h.talked({ ...NOUVA, chatId: "233" }, 40)];
    const again = [await h.talked(pinned.where, 1), await h.talked(plain.where, 1)];
    h.pins.add(h.rina, "nouva", pinned.id);
    h.sweep();
    await copiesGone(plain);
    expect(h.left(plain)).toMatchObject({ said: 1, turns: 0, steps: 0, notices: 1, file: 0 });
    expect(h.left(pinned)).toMatchObject({ said: 1, turns: 2, steps: 2, notices: 2, file: 1, copy: 1 });
    for (const one of again) expect(h.left(one)).toMatchObject({ said: 1, turns: 2, steps: 2, file: 1, copy: 1 });
  });
});
