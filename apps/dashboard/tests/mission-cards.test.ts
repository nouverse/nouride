/**
 * What a mission told its chat, on the dashboard: the card's data read off the event it came with, and which of a
 * chat's cards still say how their mission stands. One mission leaves several in a chat, and each kept its colour: a
 * question answered an hour ago still stood there in amber.
 */

import { describe, expect, test } from "bun:test";
import type { ChatEvent, MissionCard, RunningJob } from "@nouride/wire";
import { cardsInForce, missionCardOf } from "@/commons/components/chat/mission-cards";

const CARD: MissionCard = { mark: "done", title: "Backup check", state: "Done", words: "Every database restores." };
const event = (over: Partial<ChatEvent> = {}): ChatEvent => ({ id: "e1", gatewayId: "web:dashboard", chatId: "c1", kind: "note", audience: "ui", text: "Done.", at: 1, agentId: "nix", details: { mission: "msn_1", card: CARD }, ...over });

describe("the card an event carries", () => {
  test("its mission and its card, whole", () => {
    expect(missionCardOf(event())).toEqual({ missionId: "msn_1", card: CARD });
  });

  test("with nothing to say under it, it says nothing", () => {
    const { words: _, ...bare } = CARD;
    expect(missionCardOf(event({ details: { mission: "msn_1", card: bare } }))).toEqual({ missionId: "msn_1", card: bare });
  });

  test("an event with no card is no card: another's, and a notice from before there were cards", () => {
    expect(missionCardOf(event({ details: undefined as never }))).toBeNull();
    expect(missionCardOf(event({ details: { members: ["nix"] } }))).toBeNull();
    expect(missionCardOf(event({ details: { mission: "msn_1" } }))).toBeNull();
    expect(missionCardOf(event({ details: { card: CARD } }))).toBeNull();
  });

  test("a card of a kind this page does not know is left to its words", () => {
    expect(missionCardOf(event({ details: { mission: "msn_1", card: { ...CARD, mark: "newer" } } }))).toBeNull();
    expect(missionCardOf(event({ details: { mission: "msn_1", card: { mark: "done", state: "Done" } } }))).toBeNull();
    expect(missionCardOf(event({ details: { mission: "msn_1", card: { mark: "done", title: "Backup check" } } }))).toBeNull();
  });
});

describe("the cards that still hold", () => {
  const told = (id: string, at: number, mark: MissionCard["mark"], mission = "msn_1") => event({ id, at, details: { mission, card: { mark, title: "Backup check", state: "" } } });
  const row = (id: string, state: string, asks?: true): RunningJob => ({ id, kind: "mission", command: "Backup check", mission: { state, ...(asks ? { asks } : {}) } }) as never;
  const held = (events: ChatEvent[], jobs?: RunningJob[]) => [...cardsInForce(events, jobs)];

  test("a mission's newest alone, each mission its own", () => {
    expect(held([told("a", 1, "draft"), told("b", 2, "working"), told("c", 3, "done"), told("d", 2, "failed", "msn_2")], [])).toEqual(["c", "d"]);
  });

  test("the newest by when it was said, whatever order they came in; of two of one moment, the later one", () => {
    expect(held([told("b", 5, "done"), told("a", 1, "draft")], [])).toEqual(["b"]);
    expect(held([told("a", 5, "working"), told("b", 5, "done")], [])).toEqual(["b"]);
  });

  test("one that asks its person for something holds while the mission still waits for it", () => {
    const asked = [told("a", 1, "needs_you")];
    expect(held(asked, [row("msn_1", "needs you")])).toEqual(["a"]);
    // It works on meanwhile, with its question open.
    expect(held(asked, [row("msn_1", "working", true)])).toEqual(["a"]);
    // Answered on its page: no newer card came, and this one asks for nothing any more.
    expect(held(asked, [row("msn_1", "working")])).toEqual([]);
    expect(held(asked, [row("msn_2", "needs you")])).toEqual([]);
    expect(held(asked, [])).toEqual([]);
  });

  test("and before the page has read how the missions stand, it is taken at its word", () => {
    expect(held([told("a", 1, "needs_you")], undefined)).toEqual(["a"]);
  });

  test("one that ended says so for good: its row has left the conversation by then", () => {
    expect(held([told("a", 1, "done"), told("b", 1, "stopped", "msn_2")], [])).toEqual(["a", "b"]);
  });
});
