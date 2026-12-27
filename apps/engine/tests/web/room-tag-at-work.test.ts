/**
 * Who can add to what an agent is doing in a room, as the room's live read says it (`readsYours`): the page offers that
 * agent to tag while it works. Over the real pipeline, so what the read says is held to what then becomes of a message:
 * read into the turn, or refused with "still working".
 */

import { describe, expect, test } from "bun:test";
import type { LiveTurn } from "@nouride/wire";
import { STEER_CAP } from "@/modules/pipeline/steering.ts";
import { eventually } from "../helpers.ts";
import { dashboardChats, LOCAL } from "./dashboard-chat.ts";

const dashboard = dashboardChats();

/** A room where Nouva is at work on what Mira asked, until the test is over. */
async function atWork(check: (h: Awaited<ReturnType<typeof dashboard>> & { reads: () => Promise<unknown>; said: (kind: string) => string[] }) => Promise<void>) {
  // Its first request is never answered. What it had not read when the test ends is a turn of its own, which is.
  const h = await dashboard({ answers: [{ hang: true }, { text: "Noted." }] });
  h.room("room-1", ["nouva", "nero"]);
  await h.send({ chatId: "room-1", text: "@nouva book the ferry" });
  await eventually(() => h.bench.turns.runningForChat(LOCAL, "room-1").length === 1, 4_000, "Nouva at work");
  const live = async () => ((await (await h.get("/rooms/room-1/live")).json()) as { turns: LiveTurn[] }).turns;
  try {
    await check({
      ...h,
      reads: async () => (await live()).map((turn) => [turn.agentId, turn.readsYours]),
      said: (kind) => h.turns("room-1").flatMap((turn) => turn.steps.filter((step) => step.kind === kind).map((step) => step.text)),
    });
  } finally {
    h.bench.pipeline.cancelTurnsInChat(LOCAL, "room-1");
    await h.bench.pipeline.idle();
  }
}

describe("an agent at work in a room", () => {
  test("reads what the one who asked sends it now, and the live read says so to them alone", async () => {
    await atWork(async (h) => {
      expect(await h.reads()).toEqual([["nouva", true]]);
      await h.send({ chatId: "room-1", text: "@nouva for two" });
      await eventually(() => h.said("steer").includes("for two"), 2_000, "read into the turn");

      h.as("rudi");
      expect(await h.reads()).toEqual([["nouva", undefined]]);
      await h.send({ chatId: "room-1", text: "@nouva are you free?" });
      const refused = () => h.chatEvents.forChat(LOCAL, "room-1").filter((event) => event.kind === "dropped").map((event) => event.details?.reason);
      await eventually(() => refused().length > 0, 2_000, "refused");
      expect([refused(), h.said("steer")]).toEqual([["agent_busy"], ["for two"]]);
    });
  });

  test("not once it has read all one turn reads", async () => {
    await atWork(async (h) => {
      for (let sent = 1; sent < STEER_CAP; sent += 1) await h.send({ chatId: "room-1", text: `@nouva and ${sent}` });
      await eventually(() => h.said("steer").length === STEER_CAP - 1, 2_000, "all but one read");
      expect(await h.reads()).toEqual([["nouva", true]]);
      await h.send({ chatId: "room-1", text: "@nouva and the last" });
      await eventually(() => h.said("steer").length === STEER_CAP, 2_000, "all it reads");
      expect(await h.reads()).toEqual([["nouva", undefined]]);
    });
  });

  test("nor where nothing is read into a turn at work", async () => {
    await atWork(async (h) => {
      h.bench.config.queue.steer = false;
      expect(await h.reads()).toEqual([["nouva", undefined]]);
    });
  });
});
