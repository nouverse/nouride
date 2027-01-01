/**
 * A room of the dashboard's with no agent there to answer: put to sleep in it with `/stop`, or deleted since.
 *
 * `/stop` answers that it stays asleep until `/wake`, and the room then refused `/wake`, every agent in it being asleep.
 * A chat with one agent took both commands all along. And a room whose last agent was deleted stood in the list still,
 * its history kept as the delete promises, and answered that there was no such room when it was opened.
 */

import { expect, test } from "bun:test";
import { forgetAgentRows } from "@/db/agent-rows.ts";
import { dashboardChats, LOCAL } from "./dashboard-chat.ts";

const dashboard = dashboardChats();

for (const command of ["/start", "/wake"]) {
  test(`a room put to sleep with /stop is woken in it with ${command}`, async () => {
    const h = await dashboard();
    h.room("r1", ["nouva"]);
    await h.say({ chatId: "r1", text: "/stop" });
    expect(h.bench.registry.isPaused("nouva")).toBe(true);

    const refused = await h.send({ chatId: "r1", text: "when does the boat leave?" });
    expect(refused as unknown).toEqual({
      status: 409,
      body: { error: "no agent in this room can answer: every member is disabled or paused", plain: "Every agent in this room is asleep or turned off. Wake one on the Agents page, or send /wake here." },
    });

    const woken = await h.send({ chatId: "r1", text: command });
    await h.bench.pipeline.idle();
    expect([woken.status, h.bench.registry.isPaused("nouva")]).toEqual([200, false]);
    await h.say({ chatId: "r1", text: "when does the boat leave?" });
    expect(h.turns("r1").at(-1)?.reply).toBe("Tuesday or Friday.");
  });
}

test("a room whose last agent was deleted opens with what was said in it, and says there is nobody to answer", async () => {
  const h = await dashboard();
  h.room("r1", ["nero"]);
  await h.say({ chatId: "r1", text: "when does the boat leave?" });
  h.bench.registry.remove("nero");
  forgetAgentRows(h.bench.db, "nero");

  const list = (await (await h.get("/chat-list")).json()) as { rooms: { chatId: string; members: string[] }[] };
  expect(list.rooms.map((room) => [room.chatId, room.members])).toEqual([["r1", []]]);
  const read = await h.transcript("/rooms/r1/turns");
  expect(read.turns.map((turn) => [turn.prompt, turn.reply])).toEqual([["when does the boat leave?", "Tuesday or Friday."]]);
  expect((await h.get("/rooms/r1/live")).status).toBe(200);
  const refused = await h.send({ chatId: "r1", text: "and when does it come back?" });
  expect([refused.status, refused.body.plain]).toEqual([409, "No agent is left in this room. Add one in the room's settings first."]);
  expect(h.rooms.has(LOCAL, "r1")).toBe(true);
});
