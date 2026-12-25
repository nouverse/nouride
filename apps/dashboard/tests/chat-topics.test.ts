/**
 * A room's topics as the chat list has them, and the words a topic or an answer starts from (`modules/chat/lib/topics.ts`):
 * a topic is in its room's row and moves it, one whose room is not listed is still a row, and nothing suggested or
 * quoted carries a message's marks into another.
 */

import { describe, expect, test } from "bun:test";
import type { ChatListRoom } from "@nouride/wire";
import { foldTopics, preview, quoted, quotedShort, suggestName, tagsFor } from "@/modules/chat/lib/topics";

const room = (chatId: string, at: number, more: Partial<ChatListRoom> = {}): ChatListRoom => ({ chatId, title: chatId, members: ["nouva"], at, working: false, ...more });

describe("the list", () => {
  test("topics go under their room, which moves and speaks with the newest of them", () => {
    const last = { from: "agent" as const, name: "nix", text: "done" };
    const { rooms, topicsOf } = foldTopics([room("team", 10), room("other", 20), room("permits", 30, { topic: { of: "team" }, last, working: true }), room("old", 5, { topic: { of: "team" } })]);
    expect(rooms.map(({ chatId, at, working }) => [chatId, at, working])).toEqual([["team", 30, true], ["other", 20, false]]);
    expect(rooms[0]?.last).toEqual({ ...last, text: "# permits: done" });
    expect(topicsOf("team").map(({ chatId }) => chatId)).toEqual(["permits", "old"]);
    expect(topicsOf("other")).toEqual([]);
  });

  test("a topic whose room is not listed is a row of its own", () => {
    expect(foldTopics([room("orphan", 3, { topic: { of: "gone" } })]).rooms.map(({ chatId }) => chatId)).toEqual(["orphan"]);
  });

  test("the done ones come after the open ones, however new", () => {
    const { topicsOf } = foldTopics([room("team", 1), room("done", 90, { topic: { of: "team", doneAt: 90 } }), room("open", 2, { topic: { of: "team" } })]);
    expect(topicsOf("team").map(({ chatId }) => chatId)).toEqual(["open", "done"]);
  });

  test("the tags offered are the usual ones and those in use, each once", () => {
    const { topicsOf } = foldTopics([room("team", 1), room("a", 2, { topic: { of: "team", tag: "Ads" } }), room("b", 3, { topic: { of: "team", tag: "Ops" } })]);
    expect(tagsFor(topicsOf("team"))).toEqual(["Research", "Finance", "Hiring", "Ops", "Ads"]);
  });
});

describe("the words", () => {
  test("a name is suggested from the message's own first line, without its tags of agents, cut at a word", () => {
    expect(suggestName("@nouva @nix Look into the port permits\nfor the new berth")).toBe("Look into the port permits");
    expect(suggestName("> an old quote\n\n**Plan** the launch")).toBe("Plan the launch");
    const long = suggestName("word ".repeat(40));
    expect([long.length <= 60, long.endsWith("word")]).toEqual([true, true]);
  });

  test("a message is shown on one line without its Markdown", () => {
    expect(preview("## Result\n\n1. **Permit** [form](https://example.com)\n\n| A | B |\n| --- | --- |\n| 3 | `x_y` |\n\n> done - yes")).toBe("Result 1. Permit form A B 3 x_y done - yes");
  });

  test("a quote says whose words they are on every line; an answer's is short, since the agent has the rest", () => {
    expect(quoted("Mira", "one\ntwo")).toBe("> **Mira:** one\n> two\n\n");
    expect(quotedShort("Nix", "**done**, all of it")).toBe("> **Nix:** done, all of it\n\n");
    const long = quotedShort("Nix", "word ".repeat(200));
    expect([long.length < 260, long.endsWith("…\n\n")]).toEqual([true, true]);
  });
});
