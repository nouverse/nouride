/**
 * A mission that has not ended keeps its conversation past `[retention] session_days`, however long it is paused or
 * waits: it goes on from what was said in it. Over the daily sweep itself and the real stores.
 */

import { expect, test } from "bun:test";
import { removePath } from "@nouride/runtime";
import { childSessionId, sessionIdFor, type GlobalConfig } from "@nouride/shared";
import { startRetentionSweep } from "@/boot/maintenance.ts";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { ChatAttachmentIndex } from "@/modules/attachments/chat-attachments.store.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { ConversationPinStore } from "@/modules/sessions/conversation-pins.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { tempDir, turnStore } from "../helpers.ts";
import { missionsHarness } from "./harness.ts";

test("a paused mission's conversation is kept past its days, and goes once the mission has ended", async () => {
  const h = await missionsHarness();
  const mission = await h.start();
  h.missions.pause(mission.id, "8142");
  expect(h.store.get(mission.id)).toMatchObject({ status: "waiting" });

  const dir = tempDir("kept-while-open");
  const sessions = new SessionStore(h.db);
  const turns = turnStore(h.db);
  const where = { agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id };
  const at = Date.now() - 31 * 86_400_000;
  const asked = turns.begin({ sessionId: sessionIdFor(where), ...where, prompt: "go on" });
  const helper = turns.begin({ sessionId: childSessionId(sessionIdFor(where), "sub"), ...where, prompt: "add it up", cause: { via: "delegate", parent: asked } });
  h.db.prepare("UPDATE turn_records SET started_at = ?").run(at);
  sessions.save(where, [{ role: "user", content: "work", timestamp: at }], 1);
  h.db.prepare("UPDATE sessions SET updated_at = ?").run(at);

  const nothing = { sweep: () => 0 };
  const sweep = () => {
    const timer = startRetentionSweep({
      config: { ...DEFAULT_CONFIG, daemon: { ...DEFAULT_CONFIG.daemon, dataDir: dir, workspaceDir: dir } } as GlobalConfig,
      sessions, turns, chatEvents: new ChatEventStore(h.db), attachmentIndex: new ChatAttachmentIndex(h.db), conversationPins: new ConversationPinStore(h.db),
      attachments: new AttachmentStore({ rootDir: dir, maxBytes: 10_000 }), missions: h.store,
      ...({ usage: nothing, roomMessages: nothing, spill: nothing, uploads: nothing, audit: nothing, approvals: nothing, logs: nothing, drafts: nothing, jobs: { sweepLogs: () => 0 }, cron: { sweepRuns: () => 0 } } as never as Pick<Parameters<typeof startRetentionSweep>[0], "usage" | "roomMessages" | "spill" | "uploads" | "audit" | "approvals" | "logs" | "drafts" | "jobs" | "cron">),
    });
    clearInterval(timer);
  };
  const left = () => ({ said: sessions.load(where).messages.length, turns: [asked, helper].filter((turn) => turns.get(turn) !== null).length });

  sweep();
  expect(left()).toEqual({ said: 1, turns: 2 });
  h.missions.stop(mission.id, "8142");
  expect(h.store.get(mission.id)).toMatchObject({ status: "stopped" });
  sweep();
  expect(left()).toEqual({ said: 0, turns: 0 });
  removePath(dir);
});
