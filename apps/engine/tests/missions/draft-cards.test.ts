/**
 * Which messages in a chat are a draft's (`draft-cards.store.ts`), on a real database: a daemon started again finds
 * them, and nothing is left of a mission that is gone.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { DraftCard } from "@/modules/missions/draft-cards.store.ts";
import { DraftCardStore } from "@/modules/missions/draft-cards.store.ts";
import { missionsHarness } from "./harness.ts";

const card = (messageId: string, over: Partial<DraftCard> = {}): DraftCard => ({ gatewayId: "telegram:nova", chatId: "8142", messageId, buttons: true, whole: true, ...over });

let h: Awaited<ReturnType<typeof missionsHarness>>;
beforeEach(async () => {
  h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
});
afterEach(() => h.db.close());

/** A daemon started again reads them by a store of its own. */
const read = (missionId: string) => new DraftCardStore(h.db).of(missionId);
const rows = () => h.db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM mission_cards").get()!.n;

describe("the messages of a draft", () => {
  test("are read back in the order they were sent, each with what is under it, and are its own alone", async () => {
    const cards = new DraftCardStore(h.db);
    const [first, second] = [await h.start("one idea", { proposed: true }), await h.start("another", { proposed: true })];
    cards.add(first.id, card("9", { buttons: false }));
    cards.add(second.id, card("5"));
    cards.add(first.id, card("10", { whole: false }));
    // By when each was sent, and not by its id: "10" is the newer one.
    cards.add(first.id, card("2", { gatewayId: "discord:nova", chatId: "77" }));
    expect(read(first.id)).toEqual([card("9", { buttons: false }), card("10", { whole: false }), card("2", { gatewayId: "discord:nova", chatId: "77" })]);
    cards.forget(first.id);
    expect(read(first.id)).toEqual([]);
    expect(read(second.id)).toEqual([card("5")]);
  });

  test("one that asks something is kept with what it asks, and taken out alone", async () => {
    const cards = new DraftCardStore(h.db);
    const [mission, other] = [await h.start("one idea"), await h.start("another")];
    const [limit, question] = [card("9", { asks: "wait:limit" }), card("10", { asks: "question:abc" })];
    for (const one of [limit, question]) cards.add(mission.id, one);
    cards.add(other.id, limit);
    cards.add(mission.id, card("9", { chatId: "77", asks: "wait:limit" }));
    cards.drop(mission.id, limit);
    expect(read(mission.id)).toEqual([question, card("9", { chatId: "77", asks: "wait:limit" })]);
    expect(read(other.id)).toEqual([limit]);
  });

  test("go with the mission, and one that comes after it is gone is not kept", async () => {
    const cards = new DraftCardStore(h.db);
    const mission = await h.start("one idea", { proposed: true });
    cards.add(mission.id, card("9"));
    // Saved again as it is, which every change of a mission does: its messages stay.
    h.store.save(h.store.get(mission.id)!);
    expect(read(mission.id)).toEqual([card("9")]);
    h.store.remove(mission.id);
    expect(rows()).toBe(0);
    cards.add(mission.id, card("10"));
    expect(rows()).toBe(0);
  });
});
