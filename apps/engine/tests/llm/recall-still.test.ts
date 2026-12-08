/**
 * A conversation's list of conversations not summarized yet, held still while its cache is warm
 * (`modules/llm/recall-still.ts`).
 *
 * The list is in the recall, which a provider caches with the whole conversation behind it, and it moved whenever
 * any chat the agent may see began to talk: 26 of the 29 turns that lost a warm cache in a week of a live install
 * lost it to that. It is read again only when the conversation's cache is gone anyway.
 */

import { describe, expect, test } from "bun:test";
import { WaitingStill } from "@/modules/llm/recall-still.ts";
import type { Recall } from "@/modules/memory/index.ts";

const MINUTE = 60_000;
const LIFETIME = 5 * MINUTE;
const T0 = Date.UTC(2026, 10, 25, 10, 0);

const one = (id: string, preview: string): Recall["waiting"][number] => ({ id, day: "2026-11-25", time: "17:20", agents: ["nouva"], preview, theirs: false });
const GROUP = one("live-41", "nouva, which provider for the client pods?");
const SCHOOL = one("live-57", "what time is the school pickup?");
const recallWith = (waiting: Recall["waiting"], more: Partial<Recall> = {}): Recall => ({ profiles: [], shared: [], upcoming: [], followUps: [], recent: [], waiting, ...more });
const FACTS: Partial<Recall> = { profiles: [{ name: "Gading", facts: [{ section: "Things", text: "Has a new bicycle." }] }] };

describe("the list of conversations not summarized yet, in one conversation's prompt", () => {
  test("is read as the memory has it on a conversation's first request, and held as that while the conversation is asked again within its cache's lifetime", () => {
    const still = new WaitingStill();
    expect(still.held("s1", recallWith([GROUP]), undefined, T0, LIFETIME)?.waiting).toEqual([GROUP]);
    // Another chat began to talk a minute later: the list this conversation's prompt carries does not move.
    expect(still.held("s1", recallWith([SCHOOL, GROUP]), T0, T0 + MINUTE, LIFETIME)?.waiting).toEqual([GROUP]);
    expect(still.held("s1", recallWith([SCHOOL, GROUP]), T0 + MINUTE, T0 + 4 * MINUTE, LIFETIME)?.waiting).toEqual([GROUP]);
  });

  test("is read again once nothing was asked of the conversation for as long as its endpoint keeps a cache: that cache is gone anyway", () => {
    const still = new WaitingStill();
    still.held("s1", recallWith([GROUP]), undefined, T0, LIFETIME);
    expect(still.held("s1", recallWith([SCHOOL, GROUP]), T0, T0 + LIFETIME, LIFETIME)?.waiting).toEqual([SCHOOL, GROUP]);
    // And held as that from there.
    expect(still.held("s1", recallWith([GROUP]), T0 + LIFETIME, T0 + LIFETIME + MINUTE, LIFETIME)?.waiting).toEqual([SCHOOL, GROUP]);
  });

  test("is read afresh for a conversation that has nothing before it: a new one, or one begun again", () => {
    const still = new WaitingStill();
    still.held("s1", recallWith([GROUP]), undefined, T0, LIFETIME);
    expect(still.held("s1", recallWith([SCHOOL]), undefined, T0 + MINUTE, LIFETIME)?.waiting).toEqual([SCHOOL]);
    expect(still.held("s2", recallWith([SCHOOL, GROUP]), T0, T0 + MINUTE, LIFETIME)?.waiting).toEqual([SCHOOL, GROUP]);
  });

  test("nothing else of the recall is held: a fact written about a person is in the next request", () => {
    const still = new WaitingStill();
    still.held("s1", recallWith([GROUP]), undefined, T0, LIFETIME);
    const next = still.held("s1", recallWith([SCHOOL, GROUP], FACTS), T0, T0 + MINUTE, LIFETIME);
    expect(next?.profiles).toEqual(FACTS.profiles!);
    expect(next?.waiting).toEqual([GROUP]);
  });

  test("an empty list is held too: a prompt that had no recall a moment ago does not gain one for a conversation begun elsewhere", () => {
    const still = new WaitingStill();
    expect(still.held("s1", undefined, undefined, T0, LIFETIME)).toBeUndefined();
    expect(still.held("s1", recallWith([GROUP]), T0, T0 + MINUTE, LIFETIME)).toBeUndefined();
    // With something else to say it is a recall, its list still as it was: empty.
    expect(still.held("s1", recallWith([GROUP], FACTS), T0 + MINUTE, T0 + 2 * MINUTE, LIFETIME)).toEqual(recallWith([], FACTS));
    // Cold again, the conversation begun elsewhere is named.
    expect(still.held("s1", recallWith([GROUP]), T0 + 2 * MINUTE, T0 + 2 * MINUTE + LIFETIME, LIFETIME)?.waiting).toEqual([GROUP]);
  });
});
