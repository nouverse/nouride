/**
 * A room of the dashboard's with no agent there to answer: put to sleep in it with `/stop`.
 *
 * `/stop` answers that it stays asleep until `/wake`, and the room then refused `/wake`, every agent in it being asleep.
 * A chat with one agent took both commands all along.
 */

import { expect, test } from "bun:test";
import { dashboardChats } from "./dashboard-chat.ts";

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
