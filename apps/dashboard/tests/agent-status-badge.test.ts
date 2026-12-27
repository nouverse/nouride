/**
 * The one pill an agent's state is drawn with: which of the five it says for what `/status` says of the agent, the
 * line a pointer's rest reads, and the same dot and word whichever place draws it.
 */

import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AGENT_STATES, agentState, AgentStatusBadge, needsWords, statesOf, STATE_WORDS, StatusDot, StatusPill } from "@/commons/components/agents/agent-status-badge";

const activity = (over: Partial<NonNullable<Parameters<typeof agentState>[0]["activity"]>>) => ({
  activity: "idle" as const,
  working: [],
  jobs: 0,
  waiting: 0,
  unavailable: null,
  ...over,
});

describe("an agent's state", () => {
  test("is one of five, each with its word", () => {
    expect(AGENT_STATES.map((state) => STATE_WORDS[state])).toEqual(["Working", "Waiting for you", "Idle", "Asleep", "Unavailable"]);
  });

  test("says what it is doing, and more of it on a pointer's rest", () => {
    expect(agentState({ state: "running", activity: activity({}) })).toEqual({ state: "idle", title: "Awake, nothing running" });
    expect(agentState({ state: "running", activity: activity({ activity: "waiting", waiting: 1 }) })).toEqual({ state: "waiting", title: "1 approval waiting on a person", detail: "1 approval waiting on a person" });
    expect(agentState({ state: "running", activity: activity({ activity: "working", working: [{ gatewayId: "g", chatId: "1" }], jobs: 2 }) })).toEqual({ state: "working", title: "In 1 chat, 2 background jobs", detail: "In 1 chat, 2 background jobs" });
    expect(agentState({ state: "paused", activity: activity({ activity: "asleep" }) })).toEqual({ state: "asleep", title: "Takes no work from anywhere until someone wakes it" });
  });

  test("one that could not work if asked is unavailable, whatever else it is doing", () => {
    for (const doing of ["idle", "working", "waiting", "asleep"] as const) {
      expect(agentState({ state: "running", activity: activity({ activity: doing, unavailable: "Codex is not signed in" }) })).toEqual({ state: "unavailable", title: "Could not work if asked: Codex is not signed in", detail: "Codex is not signed in" });
    }
  });

  test("missions are said with the chats and the jobs, at work and waiting", () => {
    expect(agentState({ state: "running", activity: activity({ activity: "working", missions: 1 }) })).toMatchObject({ state: "working", title: "On 1 mission" });
    expect(agentState({ state: "running", activity: activity({ activity: "working", jobs: 1 }) })).toMatchObject({ title: "1 background job" });
    expect(agentState({ state: "running", activity: activity({ activity: "waiting", missionsWaiting: 1 }) })).toMatchObject({ state: "waiting", title: "1 mission waiting on a person" });
    expect(agentState({ state: "running", activity: activity({ activity: "waiting", waiting: 2, missionsWaiting: 1 }) })).toMatchObject({ title: "2 approvals, 1 mission waiting on a person" });
  });

  test("what waits for you is said beside the work, the sleep and the fault, and by the pill alone where it is all there is", () => {
    const waits = { waiting: 1, missionsWaiting: 1 };
    const needs = { count: 2, said: "1 approval, 1 mission" };
    expect(agentState({ state: "running", activity: activity({ activity: "working", jobs: 1, ...waits }) })).toEqual({ state: "working", title: "1 background job", detail: "1 background job", needs });
    expect(agentState({ state: "paused", activity: activity({ activity: "asleep", ...waits }) })).toMatchObject({ state: "asleep", needs });
    expect(agentState({ state: "running", activity: activity({ activity: "waiting", unavailable: "No key set", ...waits }) })).toMatchObject({ state: "unavailable", needs });
    expect(agentState({ state: "running", activity: activity({ activity: "waiting", ...waits }) }).needs).toBeUndefined();
    expect([needsWords({ count: 1, said: "" }), needsWords(needs)]).toEqual(["1 needs you", "2 need you"]);
    // Under the pill's tab and under Waiting for you: once each, and once only where the pill says it.
    expect(statesOf({ state: "running", activity: activity({ activity: "working", jobs: 1, ...waits }) })).toEqual(["working", "waiting"]);
    expect(statesOf({ state: "running", activity: activity({ activity: "waiting", ...waits }) })).toEqual(["waiting"]);
    expect(statesOf({ state: "running", activity: activity({}) })).toEqual(["idle"]);
  });

  test("a paused mission is a quiet word after what the agent does, and neither a state nor something that waits", () => {
    expect(agentState({ state: "running", activity: activity({ missionsPaused: 2 }) })).toEqual({ state: "idle", title: "Awake, nothing running · 2 missions paused", detail: "2 missions paused" });
    expect(agentState({ state: "running", activity: activity({ activity: "working", jobs: 1, missionsPaused: 1 }) })).toEqual({ state: "working", title: "1 background job · 1 mission paused", detail: "1 background job · 1 mission paused" });
  });

  test("a row whose activity is not read yet says its pack's state alone", () => {
    expect(agentState({ state: "running" })).toMatchObject({ state: "idle" });
    expect(agentState({ state: "paused" })).toMatchObject({ state: "asleep" });
    expect(agentState({ state: "error" })).toMatchObject({ state: "unavailable" });
  });
});

describe("the pill", () => {
  const drawn = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);

  test("is a dot and the state's word, named by its state, the same for an agent as for a legend", () => {
    for (const state of AGENT_STATES) {
      const html = drawn(createElement(StatusPill, { state, title: "more" }));
      expect(html).toContain(`data-agent-state="${state}"`);
      expect(html).toContain(`title="more"`);
      expect(html).toContain(`>${STATE_WORDS[state]}</span>`);
      // The dot is drawing, not words: the word says the state to whoever cannot see a colour.
      expect(html.match(/aria-hidden="true"/g)).toHaveLength(1);
    }
    const waiting = { state: "running", activity: activity({ activity: "waiting", waiting: 1 }) };
    expect(drawn(createElement(AgentStatusBadge, { agent: waiting }))).toBe(drawn(createElement(StatusPill, { state: "waiting", title: "1 approval waiting on a person" })));
  });

  test("a size down for a small bar, with the same dot, word and colours", () => {
    const [full, compact] = [drawn(createElement(StatusPill, { state: "working" })), drawn(createElement(StatusPill, { state: "working", compact: true }))];
    expect(full).toContain("h-[26px]");
    expect(compact).toContain("h-5");
    for (const html of [full, compact]) expect(html).toContain("bg-secondary/12 text-secondary");
  });

  test("each state has a colour of its own, and Working's is lavender: the peach it had reads as the error's red by night", () => {
    const colours = (html: string) => [...new Set([...html.matchAll(/\b(?:bg|text|ring)-(primary|secondary|accent|info|success|warning|error|neutral|base-content)\b/g)].map((match) => match[1]))];
    const pills = AGENT_STATES.map((state) => colours(drawn(createElement(StatusPill, { state }))));
    expect(pills).toEqual([["secondary"], ["warning"], ["success"], ["base-content"], ["error"]]);
    // The dot alone, as Home's chips draw it, is in the pill's colour: at work, lavender with its ring.
    const dot = drawn(createElement(StatusDot, { agent: { state: "running", activity: activity({ activity: "working", jobs: 1 }) } }));
    expect(dot).toContain('class="size-2 rounded-full bg-secondary ring-[3px] ring-secondary/20"');
    expect(AGENT_STATES.map((state) => colours(drawn(createElement(StatusPill, { state }))).includes("primary"))).toEqual([false, false, false, false, false]);
  });

  test("its dot alone, where a chip has no room for the word, still says the word", () => {
    // A second dot beside it, and its words read aloud, where something waits for you too.
    const both = drawn(createElement(StatusDot, { agent: { state: "running", activity: activity({ activity: "working", jobs: 1, waiting: 1 }) } }));
    expect([both.includes("data-needs-dot"), both.includes(">Working, 1 needs you</span>")]).toEqual([true, true]);
    const html = drawn(createElement(StatusDot, { agent: { state: "running", activity: activity({ unavailable: "No key set" }) } }));
    expect(html).toContain('data-agent-state="unavailable"');
    expect(html).toContain('<span class="sr-only">Unavailable</span>');
    expect(html).not.toContain("data-needs-dot");
    expect(html).toContain('title="Unavailable: Could not work if asked: No key set"');
  });
});
