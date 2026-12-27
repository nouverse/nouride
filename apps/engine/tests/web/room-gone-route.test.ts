/**
 * A message for a room that was deleted (`POST /chat/send`), from a page that still had it open.
 *
 * A chat id that is no room's was a new private chat's: the message began one with the orchestrator under the room's id,
 * which was answered, and which the page it came from, a room's, never drew.
 */

import { expect, test } from "bun:test";
import { eventually } from "../helpers.ts";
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

/** Every table of the daemon's that holds a word of this chat, by its id. */
const holding = (h: Awaited<ReturnType<typeof dashboard>>, chatId: string) =>
  h.bench.db.prepare<{ name: string }>("SELECT m.name FROM sqlite_master m WHERE m.type = 'table' AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) WHERE name = 'chat_id')").all()
    .filter(({ name }) => h.bench.db.prepare<{ n: number }>(`SELECT COUNT(*) AS n FROM "${name}" WHERE chat_id = ?`).get(chatId)!.n > 0).map(({ name }) => name).sort();

test("a room deleted while an agent works in it leaves nobody's conversation there, one's that was taken out of it before included", async () => {
  const h = await dashboard({ answers: [{ text: "At ten." }, { hang: true }] });
  h.room("r1", ["nouva", "nero"]);
  await h.say({ chatId: "r1", text: "@nero when does the boat leave?" });
  expect(h.bench.sessions.agents({ gateway: LOCAL, chatId: "r1" })).toEqual(["nero"]);
  expect(h.bench.sessions.agents({ gateway: LOCAL, chatId: "r2" })).toEqual([]);
  h.rooms.remove(LOCAL, "r1", "nero");
  await h.send({ chatId: "r1", text: "@nouva and when does it come back?" });
  await eventually(() => h.bench.turns.runningForChat(LOCAL, "r1").length === 1, 4_000, "at work");
  const gone = await h.remove("/rooms/r1");
  await h.bench.pipeline.idle();
  expect(gone.status).toBe(200);
  // The inbox alone knows of it, and owes it nothing: a handled message is remembered two days, to tell a second copy.
  expect(holding(h, "r1")).toEqual(["inbox"]);
  expect(h.bench.db.prepare("SELECT DISTINCT status FROM inbox WHERE chat_id = 'r1'").all()).toEqual([{ status: "done" }]);
});

test("a room deleted while the agent just taken out of it is at work on its first words there leaves none of them", async () => {
  const h = await dashboard({ answers: [{ hang: true }] });
  h.room("r1", ["nouva", "nero"]);
  await h.send({ chatId: "r1", text: "@nero when does the boat leave?" });
  await eventually(() => h.bench.turns.runningForChat(LOCAL, "r1").length === 1, 4_000, "at work");
  h.rooms.remove(LOCAL, "r1", "nero");
  await h.remove("/rooms/r1");
  await h.bench.pipeline.idle();
  expect(holding(h, "r1")).toEqual(["inbox"]);
});

test("what waits in line for a room that is deleted is answered by nobody", async () => {
  const h = await dashboard({ answers: [{ hang: true }, { text: "Soto." }], queue: { max_concurrent_turns: 1 } });
  h.room("r1", ["nouva", "nero"]);
  await h.send({ chatId: "r1", text: "@nouva when does the boat leave?" });
  await eventually(() => h.bench.turns.runningForChat(LOCAL, "r1").length === 1, 4_000, "at work");
  await h.send({ chatId: "r1", text: "@nero what is for lunch?" });
  await h.remove("/rooms/r1");
  await h.bench.pipeline.idle();
  expect([h.turns("r1"), h.bench.requests.length]).toEqual([[], 1]);
  expect(holding(h, "r1")).toEqual(["inbox"]);
  expect(h.bench.db.prepare("SELECT DISTINCT status FROM inbox WHERE chat_id = 'r1'").all()).toEqual([{ status: "done" }]);
});

test("a chat with one agent begins under the id its client gives it, and goes on by it with no agent named", async () => {
  const h = await dashboard();
  expect((await h.say({ chatId: "web-7", agent: "nero", text: "when does the boat leave?" })).agentId).toBe("nero");
  expect((await h.say({ chatId: "web-7", text: "and comes back?" })).agentId).toBe("nero");
  expect(h.turns("web-7").map((turn) => turn.prompt)).toEqual(["when does the boat leave?", "and comes back?"]);
});
