/**
 * A message for a room that was deleted (`POST /chat/send`), from a page that still had it open.
 *
 * A chat id that is no room's was a new private chat's: the message began one with the orchestrator under the room's id,
 * which was answered, and which the page it came from, a room's, never drew.
 */

import { expect, test } from "bun:test";
import { dashboardChats, LOCAL } from "./dashboard-chat.ts";

const dashboard = dashboardChats();

test("a message into a room that was deleted is refused, and begins no chat with anybody", async () => {
  const h = await dashboard();
  h.room("r1", ["nouva", "nero"]);
  h.rooms.delete(LOCAL, "r1");
  const refused = await h.send({ chatId: "r1", text: "when does the boat leave?" });
  await h.bench.pipeline.idle();
  expect(refused as unknown).toEqual({ status: 404, body: { error: "no such room", plain: "That room is not there any more." } });
  expect([h.turns("r1"), h.bench.requests.length, h.bench.sessions.find("r1")]).toEqual([[], 0, null]);
});

test("a chat with one agent begins under the id its client gives it, and goes on by it with no agent named", async () => {
  const h = await dashboard();
  expect((await h.say({ chatId: "web-7", agent: "nero", text: "when does the boat leave?" })).agentId).toBe("nero");
  expect((await h.say({ chatId: "web-7", text: "and comes back?" })).agentId).toBe("nero");
  expect(h.turns("web-7").map((turn) => turn.prompt)).toEqual(["when does the boat leave?", "and comes back?"]);
});
