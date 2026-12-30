/**
 * A room's topics as the chat list has them, and the words a topic starts from (`modules/chat/lib/topics.ts`):
 * a topic is in its room's row and moves it, one whose room is not listed is still a row, and nothing suggested or
 * quoted carries a message's marks into another.
 */

import { describe, expect, test } from "bun:test";
import type { ChatListRoom } from "@nouride/wire";
import { foldTopics, quoted, suggestName, tagsFor } from "@/modules/chat/lib/topics";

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
    // An underscore is a mark around a word, and part of a name inside one.
    expect(suggestName("_Maybe_ look at `build_pro.ts` (__today__), _then Q3_plan.pdf_")).toBe("Maybe look at build_pro.ts (today), then Q3_plan.pdf");
    expect(suggestName("@nix Clean `src/**/*.test.ts` out, C# too")).toBe("Clean src/**/*.test.ts out, C# too");
    const long = suggestName("word ".repeat(40));
    expect([long.length <= 60, long.endsWith("word")]).toEqual([true, true]);
  });

  test("a line with no word to cut at is cut at the limit, never inside a character", () => {
    expect(suggestName("请".repeat(80))).toBe("请".repeat(60));
    expect(suggestName(`https://example.com/${"a".repeat(80)}`)).toBe(`https://example.com/${"a".repeat(40)}`);
    // The 60th unit is half of a face: the whole of it is left out.
    expect(suggestName(`a${"🙂".repeat(40)}`)).toBe(`a${"🙂".repeat(29)}`);
  });

  test("a quote says whose words they are, on every line", () => {
    expect(quoted("Mira", "one\ntwo")).toBe("> **Mira:** one\n> two\n\n");
  });
});
