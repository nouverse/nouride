/**
 * Who answers a message in a room that tags nobody (`web/control/untagged.ts`): said with the room itself, with its row
 * in the chat list and on the Groups page, each the same. The room's own is what a page has that was opened by a link:
 * a room somebody else made is in no list of the reader's.
 */

import { describe, expect, test } from "bun:test";
import type { ChatListPayload, GroupRecord, OpenRoom, UntaggedAnswer } from "@nouride/wire";
import { dashboardChats } from "./dashboard-chat.ts";

const dashboard = dashboardChats();

const answer = ({ mention, untagged }: UntaggedAnswer): UntaggedAnswer => ({ ...(mention ? { mention } : {}), ...(untagged ? { untagged } : {}) });

async function launch() {
  const h = await dashboard();
  h.room("r1", ["nouva", "nero"]);
  const read = async <T>(path: string) => (await (await h.get(path)).json()) as T;
  return {
    ...h,
    row: async () => (await read<ChatListPayload>("/chat-list")).rooms.find((room) => room.chatId === "r1"),
    opened: async () => answer((await read<{ room: OpenRoom }>("/rooms/r1")).room),
    grouped: async () => answer((await read<{ groups: GroupRecord[] }>("/groups")).groups.find((group) => group.chatId === "r1")!),
    choose: (choice: { requireMention: boolean; answerer?: string } | null) => void h.bench.pipeline.setRoomMention("web", "r1", choice, "rudi"),
  };
}

describe("who answers in a room with no tag", () => {
  test.each([
    ["nothing chosen there", null, { untagged: "nouva" }],
    ["an agent chosen", { requireMention: false, answerer: "nero" }, { mention: { requireTag: false, answerer: "nero" }, untagged: "nero" }],
    ["a tag needed", { requireMention: true }, { mention: { requireTag: true } }],
  ])("%s: the room, its row in the list and the Groups page say the same", async (_, choice, says) => {
    const h = await launch();
    h.choose(choice);
    expect(await h.opened()).toEqual(says);
    expect(answer((await h.row())!)).toEqual(says);
    expect(await h.grouped()).toEqual(says);
  });

  test("an admin who opens a room somebody else made is told, with no row for it in their list", async () => {
    const h = await launch();
    h.as("rudi");
    expect(await h.row()).toBeUndefined();
    expect(await h.opened()).toEqual({ untagged: "nouva" });
  });
});
