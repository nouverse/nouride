/**
 * The turns the daemon is about to take up by itself (`pipeline/going-on.ts`), by the messages that take them up. A
 * message may have waited a while: its agent slept and woke, which gives it another id, or a full queue dropped it.
 */

import { describe, expect, test } from "bun:test";
import { GoingOn } from "@/modules/pipeline/going-on.ts";
import { resumptionId, takenUpBy } from "@/modules/pipeline/restart-resume.ts";

const at = (chatId: string, id: string) => ({ id, agentId: "nouva", gatewayId: "telegram:main", chatId });
/** The id the same message has once the agent it waited for woke (`asleep.ts`). */
const woken = (id: string) => `${id}~woke`;

describe("the turn a message takes up", () => {
  test("is read off its id, and off the one it has once its agent woke; no other message takes one up", () => {
    expect([resumptionId("turn_1"), woken(resumptionId("turn_1")), "m1", undefined, null].map(takenUpBy)).toEqual(["turn_1", "turn_1", null, null, null]);
  });
});

describe("the turns about to be taken up", () => {
  test("one stopped is left on the record, and by the message that was to take it up, however long that waited", () => {
    const stopped: string[] = [];
    const going = new GoingOn((turnId) => stopped.push(turnId));
    going.add(at("chat-1", "turn_1"));
    going.add(at("chat-2", "turn_2"));
    expect(going.stop((turn) => turn.chatId === "chat-1")).toBe(1);
    expect(stopped).toEqual(["turn_1"]);
    expect([resumptionId("turn_1"), woken(resumptionId("turn_1"))].map((id) => going.left(id))).toEqual([true, true]);
    expect([resumptionId("turn_2"), woken(resumptionId("turn_2"))].map((id) => going.left(id))).toEqual([false, false]);
    // A message of anybody's own is no taking up, and nothing about it was stopped.
    expect(going.left("m1")).toBe(false);
  });

  test("one whose turn began, or whose message was dropped, is not there to stop any more", () => {
    const stopped: string[] = [];
    const going = new GoingOn((turnId) => stopped.push(turnId));
    for (const id of ["turn_1", "turn_2", "turn_3"]) going.add(at("chat-1", id));
    going.over("turn_1");
    going.dropped(woken(resumptionId("turn_2")));
    going.dropped("m1");
    expect(["turn_1", "turn_2", "turn_3"].map((id) => going.has(id))).toEqual([false, false, true]);
    expect(going.stop(() => true)).toBe(1);
    expect(stopped).toEqual(["turn_3"]);
  });
});
