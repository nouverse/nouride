/**
 * A mission's page (0.8.0): named by its goal's first sentence, in a size a long goal fits — the whole goal under it,
 * three lines of it until opened. A paragraph of a goal was the page's title, a wall of large type. And (0.8.7) one that
 * waits on anything but an accept can be accepted as it is from here, asked first. In a file of its own over the shared
 * harness (`mount-harness.ts`).
 */

import { expect, test } from "bun:test";
import { answer, buttons, dropdown, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const GOAL =
  "Automated Nouride test. Deliver the text \"e2e 0.8.0: mission always test\" to web:dashboard:web-1 with the send tool, exactly once. " +
  "If that call is parked for approval, end your turn and wait for the answer; this mission is done only once the message has been delivered. " +
  "Then call mission done with a one-line report.";

/** Lay the goal out as a window narrower than it would: taller than its three lines, or not. happy-dom lays out nothing. */
function laidOut(cut: boolean): () => void {
  const proto = Object.getPrototypeOf(document.createElement("div")) as object;
  const before = { scroll: Object.getOwnPropertyDescriptor(proto, "scrollHeight"), client: Object.getOwnPropertyDescriptor(proto, "clientHeight") };
  Object.defineProperty(proto, "scrollHeight", { configurable: true, get: () => (cut ? 120 : 60) });
  Object.defineProperty(proto, "clientHeight", { configurable: true, get: () => 60 });
  return () => {
    for (const [key, was] of [["scrollHeight", before.scroll], ["clientHeight", before.client]] as const) {
      if (was) Object.defineProperty(proto, key, was);
      else delete (proto as Record<string, unknown>)[key];
    }
  };
}

test("its title is its name, the whole goal under it, folded until opened", async () => {
  const restore = laidOut(true);
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, title: "The delivery test", goal: GOAL } } } });
  let title = "";
  let folded = false;
  let opened = false;
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("h1") !== null, 2_000, "the page");
    title = host.querySelector("h1")?.textContent ?? "";
    const goal = () => [...host.querySelectorAll<HTMLElement>("[data-clamped]")].find((words) => words.textContent === GOAL);
    folded = goal()?.dataset.clamped === "held" && goal()!.className.includes("line-clamp-3");
    [...host.querySelectorAll("button")].find((b) => b.textContent === "Show the whole goal")!.click();
    await eventually(() => [...host.querySelectorAll("button")].some((b) => b.textContent === "Show less"), 2_000, "opened");
    opened = goal()?.dataset.clamped === "open" && !goal()!.className.includes("line-clamp-3");
  });
  restore();
  expect(title).toBe("The delivery test");
  expect(folded).toBe(true);
  expect(opened).toBe(true);
});

test("a goal its three lines show whole offers nothing to open", async () => {
  const restore = laidOut(false);
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, goal: GOAL } } } });
  const html = await renderPage("/missions/msn_1");
  restore();
  expect(html).toContain("Then call mission done with a one-line report.");
  expect(html).not.toContain("Show the whole goal");
});

test("a short goal is its own name, said once", async () => {
  const html = await renderPage("/missions/msn_1");
  const goal = ((WIRE["/missions/msn_1"] as { mission: { goal: string } }).mission.goal);
  expect(html.split(goal).length - 1).toBe(1);
  expect(html).not.toContain("Show the whole goal");
});

test("one drafted for a connected app names it under the title, beside the agent that wrote it", async () => {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  const line = async (over: Record<string, unknown>) => {
    answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, ...over } } } });
    let text = "";
    await renderPage("/missions/msn_1", async (host) => {
      await eventually(() => host.querySelector("h1") !== null, 2_000, "the page");
      text = [...host.querySelectorAll("span.font-mono")].map((one) => one.textContent ?? "").find((one) => one.startsWith("msn_1")) ?? "";
    });
    return text;
  };
  expect(await line({ byAgent: "nouva", byApp: "Claude Code" })).toMatch(/^msn_1 · by \S+ · from Claude Code · /);
  expect(await line({ byAgent: null, byApp: "Claude Code" })).toStartWith("msn_1 · from Claude Code · ");
  expect(await line({ byAgent: null, byApp: null })).not.toContain("from");
});

test("one waiting on its question is accepted as it is: asked first — cancelled, nothing is sent; confirmed, the accept — nothing typed", async () => {
  // On the live box a person typed `/mission accept … --outside` into the answer box, where it reached the agent as words.
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  const question = "Close it as done outside? A) yes B) no";
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, status: "waiting", seen: "needs_you", waitKind: "input", reason: question, answers: [{ question, at: 1 }] } } } });
  let sent: { path: string; body: unknown }[] = [];
  let beforeConfirm = -1;
  let afterCancel = -1;
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Accept as it is"), 2_000, "accept as it is");
    const record = recordPosts();
    // What the open confirmation offers: one answered keeps its words while it closes.
    const asked = () => [...host.querySelectorAll("dialog[open] button")].map((button) => button.textContent?.trim() ?? "");
    // Cancelled: nothing is sent.
    press(host, "Accept as it is");
    await eventually(() => asked().includes("Accept it"), 2_000, "the confirmation");
    press(host, "Cancel");
    await eventually(() => !asked().includes("Accept it"), 2_000, "the confirmation closed");
    afterCancel = record.posts.length;
    press(host, "Accept as it is");
    await eventually(() => asked().includes("Accept it"), 2_000, "the confirmation again");
    beforeConfirm = record.posts.length;
    press(host, "Accept it");
    await eventually(() => record.posts.length > 0, 2_000, "the accept");
    record.restore();
    sent = record.posts;
  });
  expect(afterCancel).toBe(0);
  expect(beforeConfirm).toBe(0);
  expect(sent).toEqual([{ path: "/missions/msn_1/accept", body: {} }]);
});

// A mission at work could only be stopped for good. Paused, it is held where it is and Resume goes on.
test("one at work offers Pause, sent at once with nothing asked first: Resume takes it back", async () => {
  let offered: string[] = [];
  let sent: { path: string; body: unknown }[] = [];
  let asked = 0;
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Pause"), 2_000, "Pause");
    offered = buttons(host).filter((label) => ["Pause", "Resume", "Stop", "Accept as it is", "Continue"].includes(label));
    const record = recordPosts();
    press(host, "Pause");
    await eventually(() => record.posts.length > 0, 2_000, "the pause");
    asked = host.querySelectorAll("dialog[open]").length;
    record.restore();
    sent = record.posts;
  });
  expect(offered).toEqual(["Pause", "Stop"]);
  expect(asked).toBe(0);
  expect(sent).toEqual([{ path: "/missions/msn_1/pause", body: {} }]);
});

test("a paused one says so under its own word, with who paused it, and offers Resume and Stop alone", async () => {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, status: "waiting", seen: "needs_you", waitKind: "paused", reason: "paused by Gading", pausedBy: "Gading" } } } });
  let offered: string[] = [];
  let said = "";
  let sent: { path: string; body: unknown }[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Resume"), 2_000, "Resume");
    offered = buttons(host).filter((label) => ["Pause", "Resume", "Stop", "Accept as it is", "Continue", "Answer"].includes(label));
    said = host.querySelector('[data-stands="waits"]')?.textContent ?? "";
    const record = recordPosts();
    press(host, "Resume");
    await eventually(() => record.posts.length > 0, 2_000, "the resume");
    record.restore();
    sent = record.posts;
  });
  expect(offered).toEqual(["Resume", "Stop"]);
  // Its own words, and not "Needs you": nothing is asked of the reader until they want it to go on.
  expect(said).toMatch(/^Paused by Gading · .+Its work is kept, the clock is stopped\. Resume goes on from /);
  expect(sent).toEqual([{ path: "/missions/msn_1/continue", body: {} }]);
});

test("one held up for its model says so under its own word, with when it tries again, and is not Needs you on the board", async () => {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  const listed = WIRE["/missions"] as { missions: Record<string, unknown>[] };
  const held = { status: "waiting", seen: "needs_you", waitKind: "retry", reason: "usage limit reached", retryAt: Date.now() + 43 * 60_000 + 20_000 };
  answer({
    "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, ...held } } },
    "/missions": { status: 200, body: { ...listed, missions: [{ ...listed.missions[0]!, ...held }, ...listed.missions.slice(1)] } },
  });
  const page = { said: "", badge: "", offered: [] as string[] };
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Continue"), 2_000, "Continue");
    page.said = host.querySelector('[data-stands="waits"]')?.textContent ?? "";
    page.offered = buttons(host).filter((label) => ["Pause", "Resume", "Stop", "Accept as it is", "Continue", "Answer"].includes(label));
  });
  expect(page.said).toBe("Held upIts model could not answer: usage limit reached. It tries again by itself in 43 min, then an hour apart at most, for about a day. Continue tries now.");
  expect(page.said).not.toContain("Needs you");
  expect(page.offered).toEqual(["Continue", "Accept as it is", "Stop"]);

  const card = { column: "", badge: "", tone: "", line: "" };
  await renderPage("/missions", async (host) => {
    const one = () => host.querySelector<HTMLElement>('[data-mission="msn_1"]');
    await eventually(() => one() !== null, 3_000, "its card");
    card.column = one()!.getAttribute("data-column") ?? "";
    card.badge = one()!.querySelector("[data-badge]")?.textContent?.trim() ?? "";
    card.tone = one()!.querySelector("[data-badge]")?.className ?? "";
    card.line = one()!.querySelector("[data-line]")?.textContent?.trim() ?? "";
  });
  expect(card.column).toBe("working");
  expect(card.badge).toBe("Held up");
  expect(card.tone).toContain("text-warning");
  expect(card.line).toContain("It tries again by itself in 43 min");
});

test("on the board a paused one stands in Needs you under a Paused tag, with Resume on its card", async () => {
  const listed = WIRE["/missions"] as { missions: Record<string, unknown>[] };
  const paused = { ...listed.missions[0]!, status: "waiting", seen: "needs_you", waitKind: "paused", reason: "paused by agent nouva", pausedBy: "agent nouva" };
  answer({ "/missions": { status: 200, body: { ...listed, missions: [paused, ...listed.missions.slice(1)] } } });
  const seen = { column: "", badge: "", line: "", buttons: [] as string[] };
  let sent: { path: string; body: unknown }[] = [];
  await renderPage("/missions", async (host) => {
    const card = () => host.querySelector<HTMLElement>('[data-mission="msn_1"]');
    await eventually(() => card() !== null, 3_000, "its card");
    seen.column = card()!.getAttribute("data-column") ?? "";
    seen.badge = card()!.querySelector("[data-badge]")?.textContent?.trim() ?? "";
    seen.line = card()!.querySelector("[data-line]")?.textContent?.trim() ?? "";
    seen.buttons = [...card()!.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
    const record = recordPosts();
    ([...card()!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Resume") as HTMLElement).click();
    await eventually(() => record.posts.length > 0, 2_000, "the resume");
    record.restore();
    sent = record.posts;
  });
  expect(seen).toEqual({ column: "needs", badge: "Paused", line: "Pausedby agent nouva. Its work so far is kept. Resume lets it go on.", buttons: ["Resume"] });
  expect(sent).toEqual([{ path: "/missions/msn_1/continue", body: {} }]);
});

/** The mission's conversation: its turns as `useConversation` reads them, from the fixture's own shape — with any other answers the test gives. */
function missionTurns(turns: Record<string, unknown>[], also: Parameters<typeof answer>[0] = {}): void {
  const shown = WIRE["/sessions/ses_1/turns"] as Record<string, unknown>;
  answer({ ...also, "/sessions/ses_msn_1/turns": { status: 200, body: { ...shown, session: { ...(shown.session as object), id: "ses_msn_1", gatewayId: "web:mission", chatId: "msn_1" }, turns } } });
}

const why = (line: string) => `MISSION msn_1 — turn 1\nGoal: fix it\nWhy this turn: ${line}\nChecklist: none yet.`;
const at = (minute: number) => 1_760_000_000_000 + minute * 60_000;
const missionTurn = (n: number, over: Record<string, unknown>) => ({ id: `turn_${n}`, agentId: "nouva", chatId: "msn_1", sessionId: "ses_msn_1", status: "done", prompt: why("continue with the next step."), reply: "", toolCalls: 0, startedAt: at(n), endedAt: at(n) + 1000, durationMs: 1000, steps: [], ...over });

test("its turns are a timeline (0.8.8): a point each, why in words, the same failure in a row once", async () => {
  // msn_2fa88b on the live box: three turns that failed alike were three blocks, and a turn woken by nox's answer read
  // "[System event — not a message from a person. Nobody is waiting on a reply.]".
  const limit = "Claude Code did not start: You've hit your session limit";
  missionTurns([
    missionTurn(1, { status: "failed", error: limit, prompt: why("the mission starts. Write the checklist with `notes` (`steps`) first, then begin.") }),
    missionTurn(2, { status: "failed", error: limit }),
    missionTurn(3, { status: "failed", error: limit }),
    missionTurn(40, { prompt: why("[System event — not a message from a person. Nobody is waiting on a reply.]\n@nouva\nThe answer from nox has arrived, to what you asked at 05:05"), reply: "Nox approved the diff." }),
  ]);
  let points = 0;
  let text = "";
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("ul.timeline > li") !== null, 2_000, "the timeline");
    points = host.querySelectorAll("ul.timeline > li").length;
    text = host.querySelector("ul.timeline")?.textContent ?? "";
  });
  expect(points).toBe(2);
  expect(text).toContain("Turn 4");
  expect(text).toContain("nox answered");
  expect(text).not.toContain("[System event");
  expect(text).toContain("Turns 1–3");
  expect(text).toContain("failed 3 times");
  expect(text.split(limit).length - 1).toBe(1);
  // The wait before it, where it was long: 37 minutes after the third ended.
  expect(text).toContain("after the turn before");
});

test("each reason says what it means on hovering it — \"the next step\" with an arrow down left the owner asking", async () => {
  missionTurns([missionTurn(1, {}), missionTurn(2, {})]);
  let tips: string[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("ul.timeline > li") !== null, 2_000, "the timeline");
    tips = [...host.querySelectorAll("ul.timeline .tooltip")].map((tip) => tip.getAttribute("data-tip") ?? "");
  });
  expect(tips).toContain("The turn before ended with work left, so the mission went on with its checklist.");
});

test("a turn after a refused result says who refused it, by the reviewer or by a check, and shows nothing its agent was told to do", async () => {
  missionTurns([
    missionTurn(1, { prompt: why('a check failed. What it said is on this page. Fix it, then call `mission` done again. Only where the check itself is wrong, propose another with action "replace_check".') }),
    missionTurn(2, { prompt: why("the reviewer sent it back. What it found is on this page. Do what is missing, then call `mission` done again.") }),
  ]);
  const seen: string[] = [];
  let text = "";
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("ul.timeline > li") !== null, 2_000, "the timeline");
    for (const tip of host.querySelectorAll("ul.timeline .tooltip")) seen.push(`${tip.querySelector(".truncate")?.textContent}: ${tip.getAttribute("data-tip")}`);
    text = host.querySelector("ul.timeline")?.textContent ?? "";
  });
  expect(seen).toEqual([
    "the reviewer sent it back: It said it was done, but the reviewer did not agree yet, so it went on.",
    "a check failed: It said it was done, but not every check passed, so it went on.",
  ]);
  expect(text).not.toMatch(/done again|on this page|replace_check/);
});

test("its result is across the page, above its turns; no question asked is no Questions card", async () => {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  missionTurns([missionTurn(1, {})], { "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, report: "All three fixes are merged.", answers: [] } } } });
  let order: string[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("ul.timeline") !== null, 2_000, "the timeline");
    order = [...host.querySelectorAll("section h2, section h3")].map((heading) => heading.textContent ?? "");
  });
  expect(order.indexOf("Result")).toBeGreaterThanOrEqual(0);
  expect(order.indexOf("Result")).toBeLessThan(order.indexOf("Turns"));
  expect(order).not.toContain("Questions");
});

test("a tell answered in the chat's words and the page's: the toast says the page's, never the chat's command (0.8.23)", async () => {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, status: "running", seen: "working", told: [] } } } });
  let toast = "";
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Tell"), 2_000, "the tell box");
    const record = recordPosts({
      "/missions/msn_1/tell": {
        status: 200,
        body: {
          mission: { ...shown.mission, told: [] },
          said: "Kept for its next turn. It is waiting at its limit: /mission continue msn_1 lets it go on.",
          plain: "Kept for its next turn. It is waiting at its limit: Continue lets it go on.",
        },
      },
    });
    type(host.querySelector<HTMLTextAreaElement>('textarea[placeholder^="e.g. use the second tab"]')!, "and the totals");
    await enabled(host, "Tell");
    press(host, "Tell");
    await eventually(() => document.body.textContent?.includes("Continue lets it go on") === true, 2_000, "the toast");
    toast = document.body.textContent ?? "";
    record.restore();
  });
  expect(toast).toContain("Kept for its next turn. It is waiting at its limit: Continue lets it go on.");
  expect(toast).not.toContain("/mission continue");
});

test("a reviewer's brief naming a long path breaks it, rather than running out of its card", async () => {
  // msn_2edee7 on the live box: "Check the RFC's claims against the code …" ran 140 px past "Done when" (2026-10-31).
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  const review = "Read the revised RFC against the brief at /srv/nouride/.nouride/workspace/private/nix/briefs/v0811-rfc-revision-owner-answers.md.";
  missionTurns([missionTurn(1, {})], { "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, reviewOn: true, review } } } });
  let line: Element | undefined;
  await renderPage("/missions/msn_1?tab=details", async (host) => {
    await eventually(() => doneWhen(host) !== undefined, 2_000, "what decides it is done");
    doneWhen(host)!.click();
    await eventually(() => (line = [...host.querySelectorAll("p")].find((p) => p.textContent?.startsWith("Reviewer · "))) !== undefined, 2_000, "the reviewer's line");
  });
  expect(line?.textContent).toBe(`Reviewer · ${review}`);
  expect(line?.className).toContain("[overflow-wrap:anywhere]");
});

test("a mission under review says the reviewer is looking, which pass, and for how long — not only that its checks run", async () => {
  // msn_b97876 on the live box (0.8.10): ten minutes of "Running its checks", and nothing said whether it was stuck.
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  missionTurns([missionTurn(1, {})], { "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, status: "checking", seen: "working" }, reviewing: { pass: 2, of: 3, since: Date.now() - 65_000 } } } });
  let text = "";
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => (text = host.textContent ?? "").includes("The reviewer is looking"), 2_000, "the reviewer's line");
  });
  expect(text).toContain("The reviewer is looking: pass 2 of 3");
  expect(text).toMatch(/Now · review · 1m/);
  expect(text).not.toContain("Running its checks");
});

test("a command somebody said yes to is what its turn at work says it does, not that it waits for the yes", async () => {
  const call = { at: at(5), callId: "c1", name: "exec", ms: 0 };
  const steps = [{ ...call, seq: 1, kind: "tool", text: "exec bun run deploy" }, { ...call, seq: 2, kind: "waiting", text: "waiting for approval: exec" }];
  missionTurns([missionTurn(1, {})], {
    "/approvals": { status: 200, body: { pending: [] } },
    "/sessions/ses_msn_1/live": { status: 200, body: { jobs: [], turn: { ...missionTurn(5, { status: "running", endedAt: null, durationMs: null, steps }), cursor: 2 } } },
  });
  let line = "";
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => (line = host.querySelector("ul.timeline button[aria-controls]")?.textContent ?? "").includes("exec bun run deploy"), 3_000, "the command");
  });
  expect(line).not.toContain("waiting for approval");
});

test("its actions keep one row beside its title where the page is wide enough: Stop wrapped under Accept beside a long title", async () => {
  // The actions shrank to what the title left, and Stop fell to a row of its own. By the page's own width, since it
  // stands in a panel beside a chat too. happy-dom lays out nothing, so the classes that keep the row are asserted.
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  missionTurns([missionTurn(1, {})], { "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, status: "waiting", waitKind: "accept", seen: "needs_you", startedAt: 1 } } } });
  let row: HTMLElement | null = null;
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => (row = [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Stop")?.parentElement ?? null) !== null, 2_000, "the actions");
  });
  const actions = row as HTMLElement | null;
  // Its own buttons — the confirm dialog it holds has one of its own.
  expect([...(actions?.querySelectorAll(":scope > button") ?? [])].map((button) => button.textContent?.trim())).toEqual(["Ask Nouva about this mission", "Tell Nouva", "Accept", "Continue", "Stop"]);
  expect(actions?.className).toContain("@4xl/mission:shrink-0");
  expect(actions?.className).toContain("@4xl/mission:flex-nowrap");
});

test("from the top: whose it is, then the three parts of its page; Progress has how far it is, what it does now, its checklist and its turns, Details its brief, its folder and what decides it is done", async () => {
  missionTurns([missionTurn(1, {})], { "/missions/msn_1": detailOf({}, { brief: "The brief it works from.", briefPath: "/w/private/nova/missions/msn_1/BRIEF.md" }) });
  const seen = { order: [] as string[], tabs: [] as string[], progress: [] as string[], details: [] as string[], away: true };
  const titled = (root: Element) => [...root.querySelectorAll("h2, h3")].map((head) => head.textContent ?? "");
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("ul.timeline") !== null, 2_000, "the page");
    const at = { head: "main header", tabs: '[role="tablist"]', part: '[role="tabpanel"]:not([hidden])', meters: '#mission-progress [aria-label="Progress and limits"]', now: "#mission-progress [data-now]", list: "#mission-progress [data-checklist]" };
    const found = Object.entries(at).map(([name, one]) => ({ name, at: host.querySelector(one)! }));
    seen.order = [...found].sort((one, other) => ((one.at.compareDocumentPosition(other.at) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 ? -1 : 1)).map((one) => one.name);
    seen.tabs = [...host.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent ?? "");
    seen.progress = titled(host.querySelector("#mission-progress")!);
    seen.away = host.querySelector("[data-details]") === null;
  });
  await renderPage("/missions/msn_1?tab=details", async (host) => {
    await eventually(() => host.querySelector("[data-details]") !== null, 2_000, "Details");
    const details = host.querySelector("[data-details]")!;
    seen.details = [...details.querySelectorAll('[aria-label="Progress and limits"], h2, h3')].map((one) => one.getAttribute("aria-label") ?? one.textContent ?? "");
  });
  expect(seen.order).toEqual(["head", "tabs", "part", "meters", "now", "list"]);
  expect(seen.tabs).toEqual(["Progress", "Follow-up", "Details"]);
  expect(seen.progress).toEqual(["Checklist", "Turns"]);
  expect(seen.details).toEqual(["Brief", "Folder", "Done when"]);
  expect(seen.away).toBe(true);
});

/** The page's answer for msn_1 with the mission changed — a state the fixture's install does not hold. */
function detailOf(mission: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  return { status: 200, body: { ...shown, mission: { ...shown.mission, ...mission }, ...extra } };
}

test("a draft (0.8.11): its brief shown, and changed before it starts — only what changed is sent", async () => {
  answer({ "/missions/msn_1": detailOf({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null, checks: ["test -s RFC.md"], reviewOn: true }, { brief: "## What to read\nThe owner's answers, first." }) });
  let sent: { path: string; body: unknown }[] = [];
  let shown = "";
  let toast = "";
  let there: boolean[] = [];
  let limits = { hours: "", turns: "", tokens: "" };
  let before: unknown[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
    // Nothing of a draft has run: no meters, no tabs, no box to tell it something, and no "Needs you".
    // As yes or no, not the elements themselves: a failure that prints a whole page's nodes never ends.
    there = ['[aria-label="Progress and limits"]', '[role="tablist"]', "[data-tell]", '[data-stands="waits"]'].map((what) => host.querySelector(what) !== null);
    // The brief and what decides it is done are open: they are read before the start.
    await eventually(() => host.textContent?.includes("The owner's answers, first.") === true, 2_000, "the brief, open");
    shown = host.textContent ?? "";
    // What will be asked of it and what it is held to, both before the form is opened.
    before = [shown.includes("1 check passes, then a reviewer signs it off."), host.querySelector("[data-done-when]")?.textContent?.includes("test -s RFC.md"), [...host.querySelectorAll("[data-limits] > div")].map((one) => `${one.querySelector("dd")?.textContent} ${one.querySelector("dt")?.textContent}`)];
    press(host, "Change the draft");
    await eventually(() => buttons(host).includes("Save the draft"), 2_000, "the form");
    const checks = [...host.querySelectorAll("textarea")].find((area) => area.value === "test -s RFC.md") as HTMLTextAreaElement;
    type(checks, "test -s RFC.md\nbun run check-paths");
    // Its own limits, the three of them: tokens typed in millions, as the Limits card takes them.
    const limit = (label: string) => [...host.querySelectorAll("label")].find((one) => one.querySelector("span")?.textContent === label)!.querySelector("input") as HTMLInputElement;
    limits = { hours: limit("Hours").value, turns: limit("Turns").value, tokens: limit("Tokens").value };
    type(limit("Tokens"), "400");
    type(limit("Hours"), "24");
    await enabled(host, "Save the draft");
    const record = recordPosts({
      "/missions/msn_1/edit": {
        status: 200,
        body: { mission: {}, changed: ["checks (2)", "folder /srv/work/rfc"], briefFailed: "EACCES: permission denied, open '/srv/work/rfc/BRIEF.md'", plain: "Saved, but its brief could not be written, so it has none for now. Whoever runs the server can see why." },
      },
    });
    press(host, "Save the draft");
    await eventually(() => record.posts.length > 0, 2_000, "the change");
    await eventually(() => document.body.textContent?.includes("its brief could not be written") === true, 2_000, "the toast");
    toast = document.body.textContent ?? "";
    // Saved, the form is closed and the box offers it again.
    await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the button, back");
    record.restore();
    sent = record.posts;
  });
  expect(shown).toContain("Nothing has run yet. Read it, change what you want, then start it.");
  expect(before).toEqual([true, true, ["8h of work", "50 turns", "50M tokens"]]);
  expect(there).toEqual([false, false, false, false]);
  expect(shown).toContain("drafted");
  // Its badge says Draft, as its card on the board does: a draft is no call on the reader.
  expect(shown).toContain("Draft");
  expect(shown).not.toContain("Needs you");
  expect(shown).not.toContain("started");
  expect(shown).toContain("What to read");
  expect(shown).toContain("The owner's answers, first.");
  // The form opens on the draft's own limits, and sends the ones changed: tokens as tokens, turns left alone.
  const kept = (WIRE["/missions/msn_1"] as { mission: { limits: { hours: number; turns: number; tokens: number } } }).mission.limits;
  expect(limits).toEqual({ hours: String(kept.hours), turns: String(kept.turns), tokens: String(kept.tokens / 1_000_000) });
  expect(shown).not.toContain("Where this mission stops to ask you");
  expect(sent).toEqual([{ path: "/missions/msn_1/edit", body: { checks: ["test -s RFC.md", "bun run check-paths"], limits: { hours: 24, tokens: 400_000_000 } } }]);
  // The page's words (0.8.23): neither the chat's list, a path in it, nor the server's error.
  expect(toast).toContain("Saved, but its brief could not be written, so it has none for now.");
  expect(toast).not.toContain("/srv/work/rfc");
});

test("a draft's limit that is no number is said, and nothing of the form is sent until it is one", async () => {
  answer({ "/missions/msn_1": detailOf({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null }) });
  const said: [typed: string, told: boolean, shut: boolean][] = [];
  let sent: { path: string; body: unknown }[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
    press(host, "Change the draft");
    await eventually(() => buttons(host).includes("Save the draft"), 2_000, "the form");
    const field = (label: string) => [...host.querySelectorAll("label")].find((one) => one.querySelector("span")?.textContent === label)!.querySelector("input") as HTMLInputElement;
    const save = () => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Save the draft")!;
    type(field("Name"), "Renamed");
    for (const typed of ["1,5", "50M", "", "1.5"]) {
      type(field("Tokens"), typed);
      await eventually(() => field("Tokens").value === typed, 2_000, `"${typed}" typed`);
      said.push([typed, host.textContent?.includes("A limit is a number") === true, save().disabled]);
    }
    const record = recordPosts({ "/missions/msn_1/edit": { status: 200, body: { mission: {}, changed: ["name", "limits"], plain: "Saved. The chat it began in is told what changed." } } });
    press(host, "Save the draft");
    await eventually(() => record.posts.length > 0, 2_000, "the change");
    record.restore();
    sent = record.posts;
  });
  expect(said).toEqual([["1,5", true, true], ["50M", true, true], ["", true, true], ["1.5", false, false]]);
  expect(sent).toEqual([{ path: "/missions/msn_1/edit", body: { title: "Renamed", limits: { tokens: 1_500_000 } } }]);
});

test("a draft that would wait its turn says so before it is started, and behind what; one that would not says nothing of it", async () => {
  const draft = { status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null };
  const said: (string | null)[] = [];
  for (const extra of [{ behind: 'Nouva works on one mission at a time and is on "Tidy the notes"' }, {}]) {
    answer({ "/missions/msn_1": detailOf(draft, extra) });
    await renderPage("/missions/msn_1", async (host) => {
      await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
      said.push(host.querySelector("[data-behind]")?.textContent ?? null);
    });
  }
  expect(said).toEqual(['Started now, it waits its turn: Nouva works on one mission at a time and is on "Tidy the notes". It then starts by itself.', null]);
});

test("a mission at work has no draft form, and its brief is still shown — folded until opened, its file there all along", async () => {
  answer({ "/missions/msn_1": detailOf({}, { brief: "The brief it works from.", briefPath: "/w/private/nova/missions/msn_1/BRIEF.md" }) });
  let folded = "";
  let page = "";
  await renderPage("/missions/msn_1?tab=details", async (host) => {
    await eventually(() => buttons(host).includes("Read it whole"), 2_000, "the brief's card");
    folded = host.textContent ?? "";
    openBrief(host);
    await eventually(() => host.textContent?.includes("The brief it works from.") === true, 2_000, "the brief, opened");
    page = host.textContent ?? "";
  });
  expect(folded).toContain("Kept in its folder: each turn starts from it, beside the goal.");
  expect(folded).not.toContain("The brief it works from.");
  expect(page).not.toContain("Change the draft");
});

test("a mission's page: four meters against its limits, the checklist with each step's note, how it is judged done — and only Stop while it works", async () => {
  const seen: { html?: string; buttons?: string[]; checklist?: string; meters?: (string | null)[] } = {};
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-checklist]") !== null, 2_000, "the checklist");
    seen.checklist = host.querySelector("[data-checklist]")!.textContent ?? "";
    seen.meters = [...host.querySelectorAll('[aria-label="Progress and limits"] > div')].map((meter) => meter.textContent);
  });
  expect(seen.meters).toEqual(["Checklist1 of 3", expect.stringMatching(/^Turns0 of 50/), "Hours0m of 8h", "Tokens0 of 50M"]);
  expect(seen.checklist).toContain("du in sizes.txt — build/ is 41 GB");
  await renderPage("/missions/msn_1?tab=details", async (host) => {
    await eventually(() => doneWhen(host) !== undefined, 2_000, "Details");
    // How it is judged done is folded to its one line until opened.
    doneWhen(host)!.click();
    await eventually(() => host.querySelector("[data-done-when]") !== null, 2_000, "what decides it is done, opened");
    seen.html = host.innerHTML;
    seen.buttons = buttons(host);
  });
  for (const words of ["test -s report.md", "/srv/nouride/workspace/shared/report"]) {
    expect(seen.html).toContain(words);
  }
  expect(seen.buttons).toContain("Stop");
  expect(seen.buttons!.some((label) => /^(Continue|Accept|Answer)/.test(label))).toBe(false);
});

test("its turns are folded to the newest five, with the older ones a press away", async () => {
  missionTurns(Array.from({ length: 8 }, (_, at) => missionTurn(at + 1, {})));
  const seen = { folded: [] as string[], button: "", opened: 0, less: "", again: 0, short: "" };
  const titles = (host: HTMLElement) => [...host.querySelectorAll("[data-turns] li")].map((one) => /Turn \d+/.exec(one.textContent ?? "")?.[0] ?? "");
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-turns] li") !== null, 2_000, "the turns");
    seen.folded = titles(host);
    seen.button = [...host.querySelectorAll("[data-turns] > button")].map((one) => one.textContent ?? "").join();
    press(host.querySelector<HTMLElement>("[data-turns]")!, "Show 3 older turns");
    await eventually(() => titles(host).length === 8, 2_000, "all eight");
    seen.opened = titles(host).length;
    seen.less = [...host.querySelectorAll("[data-turns] > button")].map((one) => one.textContent ?? "").join();
    press(host.querySelector<HTMLElement>("[data-turns]")!, "Show less");
    await eventually(() => titles(host).length === 5, 2_000, "folded again");
    seen.again = titles(host).length;
  });
  expect(seen.folded).toEqual(["Turn 8", "Turn 7", "Turn 6", "Turn 5", "Turn 4"]);
  expect(seen.button).toBe("Show 3 older turns");
  expect([seen.opened, seen.less, seen.again]).toEqual([8, "Show less", 5]);
  // Five turns are whole: nothing to press.
  missionTurns(Array.from({ length: 5 }, (_, at) => missionTurn(at + 1, {})));
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-turns] li") !== null, 2_000, "the turns");
    seen.short = `${titles(host).length} ${host.querySelectorAll("[data-turns] > button").length} ${host.querySelector<HTMLElement>("[data-turns]")!.dataset.turns}`;
  });
  expect(seen.short).toBe("5 0 whole");
});

test("a turn's long reply is cut to three lines, and the press for the rest starts at the reply's own edge", async () => {
  missionTurns([missionTurn(1, { reply: Array.from({ length: 6 }, (_, at) => `line ${at + 1}`).join("\n\n") })]);
  const seen = { classes: "", clamped: false, open: false };
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-turns] li") !== null, 2_000, "the turn");
    const rest = () => [...host.querySelectorAll<HTMLButtonElement>("[data-turns] li button[aria-expanded]")].find((one) => /^(All of it|Less)$/.test(one.textContent ?? ""));
    seen.classes = rest()?.className ?? "";
    seen.clamped = host.querySelector("[data-turns] li .line-clamp-3") !== null;
    rest()!.click();
    await eventually(() => rest()?.textContent === "Less", 2_000, "the whole reply");
    seen.open = host.querySelector("[data-turns] li .line-clamp-3") === null;
  });
  // Its padding is 6px: without the pull back its arrow sat 6px inside the reply's first letter.
  expect(seen.classes.split(" ")).toEqual(expect.arrayContaining(["px-1.5", "-ml-1.5"]));
  expect([seen.clamped, seen.open]).toEqual([true, true]);
});

test("its checklist is folded to the five steps around the one at work, with all of them a press away", async () => {
  const steps = Array.from({ length: 12 }, (_, at) => ({ text: `step ${at + 1}`, state: at < 7 ? "done" : at === 7 ? "active" : "pending" }));
  missionTurns([missionTurn(1, {})]);
  answer({ "/missions/msn_1": detailOf({}, { plan: { steps } }) });
  const seen = { folded: [] as string[], button: "", opened: 0, again: 0 };
  const texts = (host: HTMLElement) => [...host.querySelectorAll("[data-checklist] li")].map((one) => (one.textContent ?? "").replace(/^.*?: /, "").replace(/^\d+\./, "").trim());
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-checklist]") !== null, 2_000, "the checklist");
    seen.folded = texts(host);
    seen.button = [...host.querySelectorAll("[data-checklist] button")].map((one) => one.textContent ?? "").join();
    press(host.querySelector<HTMLElement>("[data-checklist]")!, "Show all 12 steps");
    await eventually(() => texts(host).length === 12, 2_000, "all twelve");
    seen.opened = texts(host).length;
    press(host.querySelector<HTMLElement>("[data-checklist]")!, "Show less");
    await eventually(() => texts(host).length === 5, 2_000, "folded again");
    seen.again = texts(host).length;
  });
  expect(seen.folded).toEqual(["step 6", "step 7", "step 8", "step 9", "step 10"]);
  expect(seen.button).toBe("Show all 12 steps");
  expect([seen.opened, seen.again]).toEqual([12, 5]);
});

test("a picture its report names among its own result files is drawn in place; any other name is its words, and one on the web still waits for a press", async () => {
  const folder = "/srv/nouride/workspace/shared/report";
  answer({
    "/missions/msn_1": detailOf({
      status: "done",
      seen: "done",
      workdir: folder,
      report: "# What changed\n\n![How a message travels](flow.png)\n\n![The old layout](charts/before%20it.png)\n\n![Not handed back](elsewhere.png)\n\n![From the web](https://example.com/pic.png)",
      files: [
        { path: `${folder}/notes.md`, send: true },
        { path: `${folder}/flow.png`, send: false },
        { path: `${folder}/charts/before it.png`, send: false },
        { path: `${folder}/drawing.svg`, send: false },
        { path: `${folder}/own.png`, send: false },
      ],
    }),
  });
  const seen = { own: [] as (string | null)[][], words: false, web: [] as unknown[], listed: [] as string[], opened: [] as boolean[], sent: [] as boolean[], pictured: [] as (string | null)[][] };
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("img[data-own-picture]") !== null, 2_000, "the report's picture");
    seen.own = [...host.querySelectorAll<HTMLImageElement>("img[data-own-picture]")].map((img) => [img.getAttribute("src"), img.getAttribute("alt")]);
    // A name the result does not hold is no picture: its words, and nothing asked of anywhere.
    seen.words = (host.textContent ?? "").includes("Not handed back") && [...host.querySelectorAll("img")].every((img) => !(img.getAttribute("src") ?? "").includes("elsewhere"));
    seen.web = [buttons(host).filter((label) => label.includes("Show picture")).length, [...host.querySelectorAll("img")].some((img) => (img.getAttribute("src") ?? "").startsWith("https://example.com"))];
    // Every file it handed back that the report does not draw, under it: words opened on the preview page, an SVG only
    // downloaded, and the one its chat was sent marked so.
    const rows = [...host.querySelectorAll("[data-files] [data-file]")];
    seen.listed = rows.map((row) => row.getAttribute("data-file") ?? "");
    seen.opened = rows.map((row) => row.querySelector("a[data-view]") !== null);
    seen.sent = rows.map((row) => row.querySelector("[data-sent]") !== null);
    // A picture the report does not name is drawn under it, in the album: asked to keep its picture on the page, a
    // mission handed it back unnamed, and the page showed a file's name where the person looked for the picture.
    const album = () => [...host.querySelectorAll("[data-files] [data-album] img")];
    await eventually(() => album().length > 0, 2_000, "the turn of the album's picture");
    seen.pictured = album().map((img) => [img.getAttribute("src"), img.getAttribute("alt")]);
  });
  expect(seen.listed).toEqual(["notes.md", "drawing.svg"]);
  expect(seen.opened).toEqual([true, false]);
  expect(seen.sent).toEqual([true, false]);
  expect(seen.pictured).toEqual([["/api/control/missions/msn_1/files/4", "own.png"]]);
  // By its place among the files, the second and the third: the daemon serves nothing by a path.
  expect(seen.own).toEqual([
    ["/api/control/missions/msn_1/files/1", "How a message travels"],
    ["/api/control/missions/msn_1/files/2", "The old layout"],
  ]);
  expect(seen.words).toBe(true);
  expect(seen.web).toEqual([1, false]);
});

/** The Done when card's header, which opens and closes it. */
function doneWhen(host: HTMLElement): HTMLButtonElement | undefined {
  return [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((button) => button.textContent?.startsWith("Done when"));
}

test("what decides it is done is one line until opened, and open by itself once a check has failed", async () => {
  // Ten commands open at the top of the page pushed the result down it (live).
  const checks = Array.from({ length: 10 }, (_, at) => `test -s part-${at}.md`);
  const page = "/missions/msn_1?tab=details";
  answer({ "/missions/msn_1": detailOf({ checks, reviewOn: true, lastCheck: null }, { brief: "The brief it works from." }) });
  const seen = { folded: [] as unknown[], opened: [] as unknown[], failed: [] as unknown[] };
  const state = (host: HTMLElement) => [doneWhen(host)?.getAttribute("aria-expanded"), host.querySelector("[data-done-when]") !== null, host.textContent?.includes("test -s part-9.md") === true];
  await renderPage(page, async (host) => {
    await eventually(() => doneWhen(host) !== undefined, 2_000, "the card");
    seen.folded = [...state(host), doneWhen(host)!.textContent?.includes("10 checks pass, then a reviewer signs it off.") === true];
    doneWhen(host)!.click();
    await eventually(() => host.querySelector("[data-done-when]") !== null, 2_000, "opened");
    seen.opened = state(host);
  });
  answer({ "/missions/msn_1": detailOf({ checks, lastCheck: "part-3.md is empty" }) });
  await renderPage(page, async (host) => {
    await eventually(() => doneWhen(host) !== undefined, 2_000, "the card");
    seen.failed = [...state(host), host.textContent?.includes("part-3.md is empty") === true];
  });
  expect(seen.folded).toEqual(["false", false, false, true]);
  expect(seen.opened).toEqual(["true", true, true]);
  expect(seen.failed).toEqual(["true", true, true, true]);
});

test("a result its reviewer refused says the reviewer's words, as words: a mission with no checks read \"Last check failed\"", async () => {
  // Live: sent back for a phrase said twice, under "LAST CHECK FAILED" and in the letters a terminal prints.
  answer({ "/missions/msn_1": detailOf({ checks: [], reviewOn: true, lastCheck: "Reviewer: It says the same thing twice." }) });
  const seen: unknown[] = [];
  await renderPage("/missions/msn_1?tab=details", async (host) => {
    await eventually(() => host.querySelector("[data-refused-last]") !== null, 2_000, "what refused it");
    const card = host.querySelector("[data-refused-last]")!;
    seen.push(card.getAttribute("data-refused-last"), [...card.children].map((one) => `${one.tagName} ${one.textContent}`), host.textContent?.includes("Last check failed"));
  });
  expect(seen).toEqual(["reviewer", ["P Why the reviewer sent it back", "P It says the same thing twice."], false]);
});

/** The Brief card's header, which opens and closes it. */
function openBrief(host: HTMLElement): void {
  const header = [...host.querySelectorAll("button[aria-expanded]")].find((button) => button.textContent?.startsWith("Brief"));
  if (!header) throw new Error("no Brief card to open");
  (header as HTMLButtonElement).click();
}

test("a draft is deleted from its page at once: asked first with what goes, one request, then the list; it is not stopped on the way", async () => {
  answer({ "/missions/msn_1": detailOf({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null }) });
  const deletes: string[] = [];
  const posts = recordPosts();
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (init?.method !== "DELETE") return (spy as typeof fetch)(input as RequestInfo, init);
    const url = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost");
    deletes.push(url.pathname.replace(/^\/api\/control/, "") + url.search);
    return Promise.resolve(new Response(JSON.stringify({ ok: true, mission: "msn_1", turns: 0 }), { status: 200, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  const seen = { actions: [] as string[], asked: "", landed: "" };
  try {
    await renderPage("/missions/msn_1", async (host, { location }) => {
      await eventually(() => buttons(host).includes("Start it"), 2_000, "the draft's page");
      seen.actions = buttons(host).filter((label) => ["Start it", "Drop it", "Stop", "Delete"].includes(label));
      press(host, "Delete");
      await eventually(() => buttons(host).includes("Delete it"), 2_000, "the ask");
      seen.asked = host.textContent ?? "";
      press(host, "Delete it");
      await eventually(() => location() === "/missions", 2_000, "back on the list");
      seen.landed = location();
    });
  } finally {
    globalThis.fetch = spy;
    posts.restore();
  }
  expect(seen.actions).toEqual(["Start it", "Delete"]);
  expect(seen.asked).toContain("Nothing has run. Its brief and the folder Nouride made for it go with it, and it does not come back.");
  expect(deletes).toEqual(["/missions/msn_1"]);
  expect(posts.posts.filter((post) => post.path.endsWith("/stop"))).toEqual([]);
  expect(seen.landed).toBe("/missions");
});

test("an ended one is deleted from its page (0.8.13): asked first, asked again over work nobody committed, then the list", async () => {
  // Test missions lingered on the live box: a mission went only with its conversation, from the chat list.
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, status: "stopped", seen: "ended", endedAt: 1_760_000_000_000 } } } });
  const replies = [
    { status: 409, body: { error: "Mission msn_1's folder holds work nobody committed: /w/nouva/msn_1/worktree. Commit it there first.", note: "With force (`--force`, or Delete anyway on its page) that work is lost." } },
    { status: 200, body: { ok: true, mission: "msn_1", turns: 2 } },
  ];
  const deletes: string[] = [];
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (init?.method !== "DELETE") return (spy as typeof fetch)(input as RequestInfo, init);
    const url = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost");
    deletes.push(url.pathname.replace(/^\/api\/control/, "") + url.search);
    const reply = replies.shift()!;
    return Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  let secondAsk = "";
  let landed = "";
  try {
    await renderPage("/missions/msn_1", async (host, { location }) => {
      await eventually(() => buttons(host).includes("Delete"), 2_000, "Delete");
      press(host, "Delete");
      await eventually(() => buttons(host).includes("Delete it"), 2_000, "the first ask");
      press(host, "Delete it");
      await eventually(() => buttons(host).includes("Delete anyway"), 2_000, "the second ask");
      secondAsk = host.textContent ?? "";
      press(host, "Delete anyway");
      await eventually(() => location() === "/missions", 2_000, "back on the list");
      landed = location();
    });
  } finally {
    globalThis.fetch = spy;
  }
  expect(deletes).toEqual(["/missions/msn_1", "/missions/msn_1?force=1"]);
  expect(secondAsk).toContain("holds work nobody committed: /w/nouva/msn_1/worktree");
  expect(landed).toBe("/missions");
});

test("asked again over that work in the page's words where the server gives them (0.8.20): no git words, no flag", async () => {
  // "…holds work nobody committed: … Commit it there first." and "`--force`" reached the dialog as the CLI says them.
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, status: "stopped", seen: "ended", endedAt: 1_760_000_000_000 } } } });
  const plain = "Its folder holds changes that were not kept in its history: 1 file. Deleted anyway, those changes are lost.";
  const replies = [
    {
      status: 409,
      body: {
        error: "Mission msn_1's folder holds work nobody committed: /w/nouva/msn_1/worktree. Commit it there first.",
        note: "With force (`--force`, or Delete anyway on its page) that work is lost.",
        plain,
      },
    },
    { status: 200, body: { ok: true, mission: "msn_1", turns: 2 } },
  ];
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (init?.method !== "DELETE") return (spy as typeof fetch)(input as RequestInfo, init);
    const reply = replies.shift()!;
    return Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  let secondAsk = "";
  try {
    await renderPage("/missions/msn_1", async (host, { location }) => {
      await eventually(() => buttons(host).includes("Delete"), 2_000, "Delete");
      press(host, "Delete");
      await eventually(() => buttons(host).includes("Delete it"), 2_000, "the first ask");
      press(host, "Delete it");
      await eventually(() => buttons(host).includes("Delete anyway"), 2_000, "the second ask");
      secondAsk = host.querySelector("dialog[open]")?.textContent ?? host.textContent ?? "";
      press(host, "Delete anyway");
      await eventually(() => location() === "/missions", 2_000, "back on the list");
    });
  } finally {
    globalThis.fetch = spy;
  }
  expect(secondAsk).toContain(plain);
  expect(secondAsk).not.toMatch(/committed|Commit it|--force|Deleted anyway, it is lost/);
});

test("one still working has no Delete — Stop comes first", async () => {
  let shownButtons: string[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Stop"), 2_000, "Stop");
    shownButtons = buttons(host);
  });
  expect(shownButtons).not.toContain("Delete");
});

test("a draft's name is changed in its form: only the name is sent, and no more than a name holds can be typed", async () => {
  answer({ "/missions/msn_1": detailOf({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null, title: "The RFC", checks: [], reviewOn: true }) });
  let sent: { path: string; body: unknown }[] = [];
  let most = "";
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
    press(host, "Change the draft");
    await eventually(() => buttons(host).includes("Save the draft"), 2_000, "the form");
    const name = [...host.querySelectorAll("input")].find((input) => input.value === "The RFC") as HTMLInputElement;
    most = name.getAttribute("maxlength") ?? "";
    type(name, "  The RFC, revised  ");
    await enabled(host, "Save the draft");
    const record = recordPosts({ "/missions/msn_1/edit": { status: 200, body: { mission: {}, changed: ["title"], plain: "Saved. The chat it began in is told what changed." } } });
    press(host, "Save the draft");
    await eventually(() => record.posts.length > 0, 2_000, "the change");
    record.restore();
    sent = record.posts;
  });
  expect(most).toBe("60");
  expect(sent).toEqual([{ path: "/missions/msn_1/edit", body: { title: "The RFC, revised" } }]);
});

test("it says the model it works on under its goal, and nothing where the server says none", async () => {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  /** The line as the page drew it: its words, or null where it drew none. */
  const read = async (): Promise<string | null> => {
    const seen: { line: string | null } = { line: "unread" };
    await renderPage("/missions/msn_1", async (host) => {
      await eventually(() => host.querySelector("h1") !== null, 2_000, "the page");
      seen.line = host.querySelector("[data-works-on]")?.textContent ?? null;
    });
    return seen.line;
  };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: { ...shown.mission, worksOn: { model: "strong-model", stronger: true } } } } });
  expect(await read()).toBe(`Works on strong-model, Nouva's stronger model. A stronger model costs more.`);

  answer({ "/missions/msn_1": { status: 200, body: shown } });
  expect(await read()).toBeNull();
});

// Told to start after another (`after`): the one it follows a tap away, and, that one not done, a start of its own.
test("one whose first failed says so, offers Start it anyway and Stop alone, and links the one it was to follow", async () => {
  const gate = { id: "msn_2gate000000", title: "The gate", status: "failed" };
  answer({ "/missions/msn_1": detailOf({ status: "waiting", seen: "needs_you", waitKind: "after", startedAt: null, reason: "The gate, which it was to start after, failed", after: gate }) });
  const page = { offered: [] as string[], said: "", line: "", link: "", sent: [] as { path: string; body: unknown }[] };
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Start it anyway"), 2_000, "Start it anyway");
    page.offered = buttons(host).filter((label) => ["Pause", "Resume", "Stop", "Accept as it is", "Continue", "Start it anyway", "Answer"].includes(label));
    page.said = host.querySelector('[data-stands="waits"]')?.textContent ?? "";
    page.line = host.querySelector("[data-after]")?.textContent ?? "";
    page.link = host.querySelector("[data-after] a")?.getAttribute("href") ?? "";
    const record = recordPosts();
    press(host, "Start it anyway");
    await eventually(() => record.posts.length > 0, 2_000, "the start");
    record.restore();
    page.sent = record.posts;
  });
  expect(page.offered).toEqual(["Start it anyway", "Stop"]);
  expect(page.said).toBe("Needs youIt has not started: The gate, which it was to start after, failed. Work that needed that one may be wrong without it. Start it anyway, or Stop to drop it.");
  expect(page.line).toBe("Was to start after The gate, which failed. Open it");
  expect(page.link).toEndWith("/missions/msn_2gate000000");
  expect(page.sent).toEqual([{ path: "/missions/msn_1/continue", body: {} }]);
});

test("a draft's Starts after offers the reader's open missions, and sends only the one picked", async () => {
  const listed = WIRE["/missions"] as { missions: Record<string, unknown>[] };
  const open = { ...listed.missions[0]!, id: "msn_2gate000000", title: "The gate", status: "running", seen: "working" };
  const ended = { ...listed.missions[0]!, id: "msn_3old0000000", title: "Old work", status: "done", seen: "done" };
  answer({
    "/missions/msn_1": detailOf({ status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null }),
    "/missions": { status: 200, body: { ...listed, missions: [open, ended, { ...listed.missions[0]!, id: "msn_1" }] } },
  });
  let offered: string[] = [];
  let sent: { path: string; body: unknown }[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
    press(host, "Change the draft");
    const after = dropdown(host, "Starts after");
    await eventually(() => host.querySelector("[data-after-choice]") !== null && after.button() !== undefined, 2_000, "the choice");
    offered = await after.open();
    await after.pick("The gate · msn_2gate0");
    await enabled(host, "Save the draft");
    const record = recordPosts({ "/missions/msn_1/edit": { status: 200, body: { mission: {}, changed: ["it starts after The gate"] } } });
    press(host, "Save the draft");
    await eventually(() => record.posts.length > 0, 2_000, "the change");
    record.restore();
    sent = record.posts;
  });
  // Not itself, and not one that ended.
  expect(offered).toEqual(["None", "The gate · msn_2gate0"]);
  expect(sent).toEqual([{ path: "/missions/msn_1/edit", body: { after: "msn_2gate000000" } }]);
});

test("a file whose name may hold credentials is named and never opened; once its folder is removed, they are names, since that day", async () => {
  const folder = "/srv/nouride/workspace/shared/report";
  const files = [{ path: `${folder}/.env`, send: true, held: true }, { path: `${folder}/out.csv`, send: false }, { path: `${folder}/shot.png`, send: false }];
  answer({ "/missions/msn_1": detailOf({ status: "done", seen: "done", workdir: folder, report: "Done.", files, endedAt: Date.now() - 60_000 }) });
  const open = { links: -1, held: "", gone: true, album: "" };
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-files]") !== null, 2_000, "the files");
    const held = host.querySelector('[data-file=".env"]')!;
    open.links = held.querySelectorAll("a").length;
    open.held = held.textContent ?? "";
    open.gone = (host.querySelector("[data-files]")?.textContent ?? "").includes("was removed on");
    open.album = [...host.querySelectorAll("[data-files] [data-album] button")].map((tile) => tile.getAttribute("aria-label")).join();
  });
  expect(open).toEqual({ links: 0, held: ".envits name says it may hold credentials, so it is not opened here", gone: false, album: "shot.png" });

  answer({ "/missions/msn_1": detailOf({ status: "done", seen: "done", workdir: folder, report: "Done.", files, endedAt: Date.now() - 8 * 24 * 60 * 60_000 }) });
  const after = { links: -1, said: "", pictures: -1, tiles: -1, named: [] as string[] };
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-files]") !== null, 2_000, "the files");
    after.links = host.querySelectorAll("[data-files] a").length;
    after.said = host.querySelector("[data-files] p")?.textContent ?? "";
    // A picture whose file is gone is a name too, in no album: nothing is asked for that is no longer there.
    after.pictures = host.querySelectorAll("[data-files] img").length;
    after.tiles = host.querySelectorAll("[data-files] [data-album], [data-files] button").length;
    after.named = [...host.querySelectorAll("[data-files] [data-file]")].map((row) => row.getAttribute("data-file") ?? "");
  });
  expect(after.links).toBe(0);
  expect(after.pictures).toBe(0);
  expect(after.tiles).toBe(0);
  expect(after.named).toEqual([".env", "out.csv", "shot.png"]);
  expect(after.said).toStartWith("Its folder was removed on ");
});

test("the pictures it handed back are one album under its report, a tile opening the gallery where it is; one held back, or one the browser cannot draw, is a name", async () => {
  // Eleven screenshots, each drawn whole under the report, were a page to scroll past (live).
  const folder = "/srv/nouride/workspace/shared/report";
  const shots = Array.from({ length: 11 }, (_, at) => ({ path: `${folder}/shots/shot-${String(at + 1).padStart(2, "0")}.png`, send: false }));
  const files = [{ path: `${folder}/flow.png`, send: false }, { path: `${folder}/notes.md`, send: true }, ...shots, { path: `${folder}/token.png`, send: false, held: true }];
  answer({ "/missions/msn_1": detailOf({ status: "done", seen: "done", workdir: folder, report: "Done.\n\n![How it went](flow.png)", files, endedAt: Date.now() - 60_000 }) });
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const shownName = () => dialog()?.getAttribute("aria-label") ?? null;
  const seen = { count: "", tiles: [] as (string | null)[], more: "", row: false, loose: -1, named: [] as string[], third: [] as unknown[], last: [] as unknown[], broken: [] as unknown[] };
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("[data-files] [data-album]") !== null, 2_000, "the album");
    const album = () => host.querySelector<HTMLElement>("[data-files] [data-album]")!;
    const tiles = () => [...album().querySelectorAll<HTMLButtonElement>("button")];
    seen.count = album().dataset.album ?? "";
    seen.tiles = tiles().map((tile) => tile.getAttribute("aria-label"));
    seen.more = album().querySelector("[data-album-more]")?.textContent ?? "";
    // One row on a page, the tiles a quarter of it each: a message's square of four stood as tall as the report.
    seen.row = album().className.includes("grid-cols-4");
    // Nothing is drawn under the report but the album's four tiles: not the one the report draws, not the one held back.
    seen.loose = [...host.querySelectorAll("[data-files] img")].filter((img) => img.closest("[data-album]") === null).length;
    seen.named = [...host.querySelectorAll("[data-files] [data-file]")].map((row) => `${row.getAttribute("data-file")}:${row.querySelectorAll("a").length}`);

    tiles()[2]!.click();
    await eventually(() => shownName() === "shots/shot-03.png", 2_000, "the gallery on the third");
    seen.third = [dialog()!.querySelector("[aria-live]")?.textContent, dialog()!.querySelector("img")?.getAttribute("src"), dialog()!.querySelector("a[data-view]") !== null, dialog()!.querySelector("a[download]")?.getAttribute("download")];
    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await eventually(() => dialog() === null || dialog()!.closest("[data-leaving]") !== null, 2_000, "closed");
    await eventually(() => dialog() === null, 2_000, "gone");

    // The tile that says how many more opens on itself, and the ones not drawn are gone through from there.
    tiles()[3]!.click();
    await eventually(() => shownName() === "shots/shot-04.png", 2_000, "the gallery on the fourth");
    dialog()!.querySelector<HTMLButtonElement>('[aria-label="The next picture"]')!.click();
    await eventually(() => shownName() === "shots/shot-05.png", 2_000, "the fifth");
    seen.last = [dialog()!.querySelector("[aria-live]")?.textContent, dialog()!.querySelector("img")?.getAttribute("src")];
    dialog()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
    await eventually(() => dialog() === null, 2_000, "gone again");

    // A file the browser cannot draw leaves the album for the names, still to open and to download.
    album().querySelector("img[alt='shots/shot-02.png']")!.dispatchEvent(new Event("error"));
    await eventually(() => album().dataset.album === "10", 2_000, "one fewer");
    seen.broken = [tiles()[1]!.getAttribute("aria-label"), host.querySelector('[data-file="shots/shot-02.png"]')?.querySelectorAll("a").length];
  });
  expect(seen.count).toBe("11");
  expect(seen.tiles).toEqual(["shots/shot-01.png", "shots/shot-02.png", "shots/shot-03.png", "shots/shot-04.png, and 7 more"]);
  expect(seen.more).toBe("+7");
  expect(seen.row).toBe(true);
  expect(seen.loose).toBe(0);
  // The words open and download; the held picture is a name with nothing to press.
  expect(seen.named).toEqual(["notes.md:2", "token.png:0"]);
  // By its place among every file it handed back, not among the album's: the third shot is the fifth file.
  expect(seen.third).toEqual(["3 / 11", "/api/control/missions/msn_1/files/4", true, "shots/shot-03.png"]);
  expect(seen.last).toEqual(["5 / 11", "/api/control/missions/msn_1/files/6"]);
  expect(seen.broken).toEqual(["shots/shot-03.png", 2]);
});
