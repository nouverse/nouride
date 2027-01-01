/**
 * An automation as its page holds it, and what a save sends (`modules/automations/lib/draft.ts`). One made before
 * lists is drawn as a single step and saved as the one thing it is; it becomes a list when a second step is added or
 * its step takes something only a list holds. A change sends what changed and nothing else.
 */

import { describe, expect, test } from "bun:test";
import type { AutomationChange, AutomationSummary } from "@nouride/wire";
import {
  READS_OUTPUT, blankDraft, carried, changed, createBody, deliveryOf, differing, draftAfter, draftOf, draftProblems, listedSteps, openValue, patchBody, payloadOf, reportingTo, reportsTo, savesAsList, sessionOf, settled, stepsOf, turnsIntoList, withMark, type Draft,
} from "@/modules/automations/lib/draft";
import type { Step } from "@/modules/automations/lib/steps";

const TZ = "Asia/Jakarta";
const automation = (over: Partial<AutomationSummary>): AutomationSummary => ({
  id: "cron_1", agentId: "nouva", name: "Morning brief", enabled: true, trigger: { kind: "every", everyMs: 600_000 }, payload: { kind: "agentTurn", message: "Sum up the mail." },
  delivery: { mode: "announce" }, target: { gatewayId: "telegram:nouva", chatId: "8142" }, session: "fresh", createdBy: "gading", createdAt: 1, runCount: 0, failCount: 0, failStreak: 0,
  describes: "every 10m", start: "scheduled", ...over,
});
const loaded = (over: Partial<AutomationSummary> = {}): Draft => draftOf(automation(over), TZ);
const say = (id: string, text = "hello"): Step => ({ id, kind: "systemEvent", text });

describe("an automation as a draft", () => {
  test("one thing is drawn as the single step it is, each kind with what it holds", () => {
    expect(stepsOf({ kind: "agentTurn", message: "Sum up.", model: "big" })).toEqual([{ id: "s1", kind: "agentTurn", message: "Sum up.", model: "big" }]);
    expect(stepsOf({ kind: "systemEvent", text: "Hi" })).toEqual([{ id: "s1", kind: "systemEvent", text: "Hi" }]);
    // A script it keeps is drawn with it and saved with it: dropped on the way, the job would run its program on nothing.
    const script = { text: "echo hi", about: "Greets", by: "agent:nova" };
    expect(stepsOf({ kind: "command", argv: ["sh"], script, then: "deliver" })).toEqual([{ id: "s1", kind: "command", argv: ["sh"], script }]);
    expect(payloadOf({ steps: [{ id: "s1", kind: "command", argv: ["sh"], script }], then: "deliver", list: false })).toEqual({ kind: "command", argv: ["sh"], script, then: "deliver" });
    expect(stepsOf({ kind: "command", argv: ["sh", "-lc", "ls"], cwd: "/srv", timeoutMs: 5000, then: "agentTurn" })).toEqual([{ id: "s1", kind: "command", argv: ["sh", "-lc", "ls"], cwd: "/srv", timeoutMs: 5000 }]);
    expect(stepsOf({ kind: "mission", goal: "Do it", checks: ["true"], review: false })).toEqual([{ id: "s1", kind: "mission", goal: "Do it", checks: ["true"], review: false }]);
    // One saved with neither a check nor the reviewer has the reviewer at each run: its form says so, and saves it so.
    expect(stepsOf({ kind: "mission", goal: "Do it", review: false })).toEqual([{ id: "s1", kind: "mission", goal: "Do it" }]);
    expect(stepsOf({ kind: "steps", steps: [say("a"), { id: "m", kind: "mission", goal: "Do it", checks: [], review: false }] })).toEqual([say("a"), { id: "m", kind: "mission", goal: "Do it", checks: [] }]);
    // A mission the run drafts: read as one, saved as one, and a no is nothing written.
    expect(stepsOf({ kind: "mission", goal: "Do it", draft: true })).toEqual([{ id: "s1", kind: "mission", goal: "Do it", draft: true }]);
    expect(payloadOf({ steps: [{ id: "s1", kind: "mission", goal: "Do it", draft: true }], then: "deliver", list: false })).toEqual({ kind: "mission", goal: "Do it", draft: true });
    expect(payloadOf({ steps: [{ id: "s1", kind: "mission", goal: "Do it" }], then: "deliver", list: false })).toEqual({ kind: "mission", goal: "Do it" });
    expect(stepsOf({ kind: "steps", steps: [say("a"), say("b")] })).toEqual([say("a"), say("b")]);
  });

  test("a loaded one keeps how it starts, where it reports, and whether it was a list", () => {
    const draft = loaded({ payload: { kind: "command", argv: ["sh", "-lc", "ls"], then: "agentTurn" }, session: "chat", delivery: { mode: "none" } });
    expect(draft).toMatchObject({ name: "Morning brief", agentId: "nouva", start: "scheduled", gatewayId: "telegram:nouva", chatId: "8142", session: "chat", then: "agentTurn", list: false, delivery: { mode: "none" } });
    expect(draft.trigger).toMatchObject({ mode: "interval", everyCount: "10", everyUnit: "m" });
    expect(loaded({ payload: { kind: "steps", steps: [say("a")] } }).list).toBe(true);
    expect(blankDraft("nouva", "telegram:nouva", TZ)).toMatchObject({ name: "", agentId: "nouva", start: "scheduled", chatId: "", steps: [], session: "fresh", delivery: { mode: "announce" }, list: false });
  });
});

describe("one thing, or a list", () => {
  test("one step with nothing only a list holds is saved as the one thing it is", () => {
    const draft = loaded();
    expect(savesAsList(draft)).toBe(false);
    expect(payloadOf(draft)).toEqual({ kind: "agentTurn", message: "Sum up the mail." });
    expect(payloadOf({ steps: [{ id: "s1", kind: "command", argv: ["sh", "-lc", "ls"], timeoutMs: 9000 }], then: "agentTurn", list: false })).toEqual({ kind: "command", argv: ["sh", "-lc", "ls"], timeoutMs: 9000, then: "agentTurn" });
    expect(payloadOf({ steps: [say("s1", " Hi ")], then: "deliver", list: false })).toEqual({ kind: "systemEvent", text: "Hi" });
    expect(payloadOf({ steps: [{ id: "s1", kind: "mission", goal: " Do ", checks: ["true"] }], then: "deliver", list: false })).toEqual({ kind: "mission", goal: "Do", checks: ["true"] });
  });

  test("a second step, a name, an agent of its own, a path of its own or a wait for a person makes it a list", () => {
    const one = (step: Step) => savesAsList({ steps: [step], list: false });
    expect(savesAsList({ steps: [say("a"), say("b")], list: false })).toBe(true);
    expect(one({ ...say("a"), name: "Tell" })).toBe(true);
    expect(one({ id: "a", kind: "agentTurn", message: "x", agentId: "nix" })).toBe(true);
    expect(one({ ...say("a"), then: "end" })).toBe(true);
    expect(one({ id: "a", kind: "approval", ask: "Go?" })).toBe(true);
    // A name of spaces is no name.
    expect(one({ ...say("a"), name: "  " })).toBe(false);
    // The mark to go on only when what it says changes is a step's, which one thing has no place for.
    expect(one({ id: "a", kind: "command", argv: ["sh", "-lc", "df -h"], onlyChanged: true })).toBe(true);
    expect(one({ id: "a", kind: "command", argv: ["sh", "-lc", "df -h"] })).toBe(false);
    // One loaded as a list stays one, however short; and no steps is a list too, which a save refuses.
    expect(savesAsList({ steps: [say("a")], list: true })).toBe(true);
    expect(payloadOf({ steps: [say("a")], then: "deliver", list: true })).toEqual({ kind: "steps", steps: [say("a")] });
  });

  test("a command that woke its agent becomes the command and a step for the agent, written out in the draft", () => {
    const draft = loaded({ payload: { kind: "command", argv: ["sh", "-lc", "ls"], then: "agentTurn" } });
    const named: Draft = { ...draft, steps: [{ ...draft.steps[0]!, name: "List" }] };
    expect(listedSteps(named)).toEqual([{ id: "s1", kind: "command", argv: ["sh", "-lc", "ls"], name: "List" }, { id: "s2", kind: "agentTurn", message: READS_OUTPUT }]);
    const after = settled(named);
    expect(after.then).toBe("deliver");
    expect(after.steps).toHaveLength(2);
    expect(payloadOf(after)).toEqual({ kind: "steps", steps: after.steps });
    // A step added after the command, or before it: the agent's step stands right after the command either way.
    const ids = (steps: Step[]) => settled({ ...draft, steps }).steps.map((step) => `${step.id}:${step.kind}`);
    expect(ids([draft.steps[0]!, say("s2")])).toEqual(["s1:command", "s3:agentTurn", "s2:systemEvent"]);
    expect(ids([say("s2"), draft.steps[0]!])).toEqual(["s2:systemEvent", "s1:command", "s3:agentTurn"]);
    // While it is one thing, and for a command that only sent its output, nothing is added.
    expect(settled(draft)).toBe(draft);
    expect(listedSteps({ ...named, then: "deliver" })).toHaveLength(1);
    expect(turnsIntoList(draft, after)).toEqual(["Its command handed what it printed to the agent. That is a step of its own now, after the command."]);
  });

  test("one on its chat's history starts each run clean as a list, said before the save; a list that stays a list says nothing", () => {
    const was = loaded({ session: "chat" });
    const now: Draft = { ...was, steps: [...was.steps, say("s2")] };
    expect(sessionOf(was)).toBe("chat");
    expect(sessionOf(now)).toBe("fresh");
    expect(sessionOf({ ...now, session: "isolated" })).toBe("isolated");
    expect(turnsIntoList(was, now)).toEqual(["It read its chat's history. With more than one step, each run starts clean instead."]);
    expect(patchBody(was, now).session).toBe("fresh");
    expect(turnsIntoList(now, { ...now, steps: [...now.steps, say("s3")] })).toEqual([]);
    expect(turnsIntoList(was, was)).toEqual([]);
    expect(turnsIntoList(null, now)).toEqual([]);
  });

  test("a mission tells its chat when it is done or needs someone, whatever was picked", () => {
    const quiet = { steps: [say("a"), { id: "b", kind: "mission", goal: "x" } as Step], delivery: { mode: "none" as const } };
    expect(deliveryOf(quiet)).toEqual({ mode: "announce" });
    expect(deliveryOf({ steps: [say("a")], delivery: { mode: "none" } })).toEqual({ mode: "none" });
  });
});

describe("what a save sends", () => {
  test("a change sends only what changed", () => {
    const was = loaded();
    expect(patchBody(was, was)).toEqual({});
    expect(changed(was, was)).toBe(false);
    expect(patchBody(was, { ...was, name: " Evening brief " })).toEqual({ name: "Evening brief" });
    expect(patchBody(was, { ...was, steps: [{ id: "s1", kind: "agentTurn", message: "Sum up the news." }] })).toEqual({ payload: { kind: "agentTurn", message: "Sum up the news." } });
    expect(patchBody(was, { ...was, chatId: "-100" })).toEqual({ target: { gatewayId: "telegram:nouva", chatId: "-100" } });
    expect(patchBody(was, { ...was, delivery: { mode: "none" } })).toEqual({ delivery: { mode: "none" } });
    expect(patchBody(was, { ...was, session: "isolated" })).toEqual({ session: "isolated" });
    expect(changed(was, { ...was, name: "x" })).toBe(true);
  });

  test("the chat picked is the one its results go to from then on, also for one told to report elsewhere than the chat it runs for", () => {
    const was = loaded({ delivery: { mode: "announce", gatewayId: "telegram:nouva", chatId: "group-old" } });
    expect(reportsTo(was)).toEqual({ gatewayId: "telegram:nouva", chatId: "group-old" });
    const now = { ...was, ...reportingTo(was, { chatId: "group-new " }) };
    expect(reportsTo(now)).toEqual({ gatewayId: "telegram:nouva", chatId: "group-new" });
    expect(patchBody(was, now)).toEqual({ delivery: { mode: "announce", gatewayId: "telegram:nouva", chatId: "group-new" } });
    expect(patchBody(was, { ...was, ...reportingTo(was, { gatewayId: "discord:main" }) })).toEqual({ delivery: { mode: "announce", gatewayId: "discord:main", chatId: "group-old" } });
    // Emptied, it reports nowhere: asked for before the save.
    expect(draftProblems({ ...was, ...reportingTo(was, { chatId: "" }) }).problems).toEqual([{ part: "who", message: "Pick the chat it reports to." }]);
    // One that reports to the chat it runs for has that one changed.
    const plain = loaded();
    expect(patchBody(plain, { ...plain, ...reportingTo(plain, { chatId: "-100" }) })).toEqual({ target: { gatewayId: "telegram:nouva", chatId: "-100" } });
  });

  test("a step added sends the whole list, each step as it stands", () => {
    const was = loaded();
    const now: Draft = { ...was, steps: [...was.steps, { id: "s2", kind: "approval", ask: "Send it?" }, say("s3", "Done.")] };
    expect(patchBody(was, now)).toEqual({ payload: { kind: "steps", steps: [{ id: "s1", kind: "agentTurn", message: "Sum up the mail." }, { id: "s2", kind: "approval", ask: "Send it?" }, { id: "s3", kind: "systemEvent", text: "Done." }] } });
  });

  test("the start: a time changed is sent as the server parses it, a start by hand as `manual`, and a webhook's never", () => {
    const was = loaded();
    expect(patchBody(was, { ...was, trigger: { ...was.trigger, everyCount: "30" } })).toEqual({ every: "30m" });
    expect(patchBody(was, { ...was, start: "manual" })).toEqual({ manual: true });
    expect(patchBody({ ...was, start: "manual" }, was)).toEqual({ every: "10m" });
    const hook = loaded({ start: "webhook", trigger: { kind: "webhook" } });
    expect(patchBody(hook, { ...hook, name: "New order" })).toEqual({ name: "New order" });
    // A start at one moment, already past, is not sent again with another change: it would be refused.
    const once = loaded({ trigger: { kind: "at", at: 1_000 } });
    expect(patchBody(once, { ...once, name: "Later" })).toEqual({ name: "Later" });
  });

  test("a report elsewhere than its chat is kept when only the mode changes", () => {
    const was = loaded({ delivery: { mode: "announce", gatewayId: "discord:nix", chatId: "ops" } });
    expect(patchBody(was, { ...was, delivery: { ...was.delivery, mode: "none" } })).toEqual({ delivery: { mode: "none", gatewayId: "discord:nix", chatId: "ops" } });
  });

  test("a mark where it reports is sent with the rest of where it reports, and none of that is lost", () => {
    // As the server answers one that reports elsewhere, to an address the page has no field for.
    const elsewhere = { mode: "webhook", gatewayId: "discord:nix", chatId: "ops", webhookUrl: "https://hooks.example.com/in" } as Draft["delivery"];
    const was = loaded({ delivery: elsewhere });
    expect(patchBody(was, { ...was, delivery: withMark(was.delivery, "once", true) })).toEqual({ delivery: { ...elsewhere, once: true } });
    expect(patchBody(was, { ...was, delivery: withMark(was.delivery, "atOnce", true) })).toEqual({ delivery: { ...elsewhere, atOnce: true } });
    // One mark taken off leaves the other.
    const both = loaded({ delivery: { mode: "announce", once: true, atOnce: true } });
    expect(patchBody(both, { ...both, delivery: withMark(both.delivery, "once", false) })).toEqual({ delivery: { mode: "announce", atOnce: true } });
    expect(patchBody(both, { ...both, delivery: withMark(both.delivery, "atOnce", false) })).toEqual({ delivery: { mode: "announce", once: true } });
    // A mark is there or it is not: never sent as off.
    expect(withMark({ mode: "announce" }, "once", false)).toEqual({ mode: "announce" });
  });

  test("a mark taken off and put back is the automation as it was loaded: nothing to save", () => {
    const was = loaded({ delivery: { mode: "announce", once: true, atOnce: true } });
    const back = withMark(withMark(was.delivery, "once", false), "once", true);
    expect(changed(was, { ...was, delivery: back })).toBe(false);
    expect(changed(was, { ...was, delivery: withMark(was.delivery, "once", false) })).toBe(true);
  });

  test("one that tells nobody is not sent as turning itself off once it has told; the draft keeps the mark for when it tells again", () => {
    const was = loaded({ delivery: { mode: "announce", once: true, atOnce: true } });
    const quiet: Draft = { ...was, delivery: { ...was.delivery, mode: "none" } };
    expect(deliveryOf(quiet)).toEqual({ mode: "none", atOnce: true });
    expect(patchBody(was, quiet)).toEqual({ delivery: { mode: "none", atOnce: true } });
    expect(quiet.delivery.once).toBe(true);
    // Telling switched back on: as it was loaded.
    expect(changed(was, { ...quiet, delivery: { ...quiet.delivery, mode: "announce" } })).toBe(false);
    // A mission tells its chat whatever was picked, so its mark stands.
    expect(deliveryOf({ steps: [{ id: "m", kind: "mission", goal: "x" }], delivery: quiet.delivery })).toEqual({ mode: "announce", once: true, atOnce: true });
    // A new one is made the same way.
    expect((createBody({ ...quiet, start: "manual" }) as { delivery: unknown }).delivery).toEqual({ mode: "none", atOnce: true });
  });

  test("a new one: its agent, name, work, chat and start; a webhook has no start to send; once may stay listed", () => {
    const draft: Draft = { ...blankDraft("nouva", "telegram:nouva", TZ), name: " Shop check ", chatId: " -100 ", steps: [{ id: "s1", kind: "command", argv: ["sh", "-lc", "true"] }, say("s2", "Up.")] };
    const body = { agentId: "nouva", name: "Shop check", payload: { kind: "steps" as const, steps: draft.steps }, target: { gatewayId: "telegram:nouva", chatId: "-100" }, delivery: { mode: "announce" as const } };
    expect(createBody(draft)).toEqual({ ...body, every: "15m" });
    expect(createBody({ ...draft, start: "manual" })).toEqual({ ...body, manual: true });
    expect(createBody({ ...draft, start: "webhook" })).toEqual(body);
    const once: Draft = { ...draft, trigger: { ...draft.trigger, mode: "once", at: "2030-01-01T09:00" }, keepAfterRun: true };
    expect(createBody(once)).toEqual({ ...body, at: "2030-01-01 09:00", tz: TZ, keepAfterRun: true });
    expect(createBody({ ...once, keepAfterRun: false })).toEqual({ ...body, at: "2030-01-01 09:00", tz: TZ });
  });

  test("what a save still lacks, in the order the page shows it: a name, a start, who and where, the steps", () => {
    const blank = blankDraft("", "", TZ);
    expect(draftProblems(blank).problems.map((problem) => `${problem.part}: ${problem.message}`)).toEqual([
      "name: Give it a name.",
      "who: Pick the agent that runs it.",
      "who: Pick the chat it reports to.",
      "steps: Add a step: what should happen when it starts.",
    ]);
    const bad: Draft = { ...loaded(), trigger: { ...loaded().trigger, everyCount: "0" }, steps: [say("s1"), { id: "s2", kind: "agentTurn", message: " " }] };
    expect(draftProblems(bad).problems.map((problem) => `${problem.part}: ${problem.message}`)).toEqual(["start: Say when it starts.", "steps: Step 2: Write what to ask the agent."]);
    expect(draftProblems(loaded()).problems).toEqual([]);
    // A start by hand, or by its address, has no time to lack.
    expect(draftProblems({ ...bad, start: "manual", steps: [say("s1")] }).problems).toEqual([]);
  });
});

describe("the draft as the page says it holds it, for an agent to change", () => {
  test("is what a save would make of it, with how it starts and what it keeps between runs beside it", () => {
    expect(openValue(loaded())).toEqual({
      agentId: "nouva",
      name: "Morning brief",
      payload: { kind: "agentTurn", message: "Sum up the mail." },
      target: { gatewayId: "telegram:nouva", chatId: "8142" },
      delivery: { mode: "announce" },
      every: "10m",
      start: "scheduled",
      session: "fresh",
    });
    // One started by hand, or by its address, has no time: how it starts is the only thing that says so.
    expect(openValue(loaded({ start: "manual", trigger: { kind: "manual" } }))).toMatchObject({ start: "manual", manual: true });
    const hook = openValue(loaded({ start: "webhook", trigger: { kind: "webhook" } }));
    expect(hook.start).toBe("webhook");
    expect("every" in hook || "cron" in hook || "at" in hook || "manual" in hook).toBe(false);
  });

  test("a draft that is half a thought is sent as it stands: no name, no steps, no start yet", () => {
    const blank = openValue(blankDraft("nouva", "telegram:nouva", TZ));
    expect(blank).toMatchObject({ name: "", payload: { kind: "steps", steps: [] }, target: { gatewayId: "telegram:nouva", chatId: "" }, start: "scheduled", session: "fresh" });
  });
});

describe("the draft with an agent's change made", () => {
  const change = (over: Partial<AutomationChange> = {}): AutomationChange => ({
    name: "Morning brief",
    agentId: "nouva",
    payload: { kind: "steps", steps: [say("s1", "Good morning."), { id: "s2", kind: "agentTurn", message: "Sum up the mail." }] } as AutomationChange["payload"],
    target: { gatewayId: "telegram:nouva", chatId: "8142" },
    delivery: { mode: "announce" },
    session: "fresh",
    ...over,
  });

  test("takes what the change says of it, and keeps how it starts where the change left that alone", () => {
    const was = loaded();
    const now = draftAfter(was, change({ name: "Morning brief, with a hello" }), TZ);
    expect(now.name).toBe("Morning brief, with a hello");
    expect(now.steps).toEqual([say("s1", "Good morning."), { id: "s2", kind: "agentTurn", message: "Sum up the mail." }]);
    expect(now.list).toBe(true);
    // The very start the page had, not one read back from somewhere: a moment already past stays as it was typed.
    expect(now.start).toBe(was.start);
    expect(now.trigger).toBe(was.trigger);
    expect(changed(was, now)).toBe(true);
  });

  test("a change that says another start is the draft's start now, in the fields the page shows", () => {
    const now = draftAfter(loaded(), change({ starts: { start: "scheduled", trigger: { kind: "cron", expr: "0 7 * * 1-5", tz: "Asia/Tokyo" } } }), TZ);
    expect(now.start).toBe("scheduled");
    expect(createBody(now)).toMatchObject({ cron: "0 7 * * 1,2,3,4,5", tz: "Asia/Tokyo" });
    expect(draftAfter(loaded(), change({ starts: { start: "manual", trigger: { kind: "manual" } } }), TZ).start).toBe("manual");
  });

  test("a job of one thing stays one thing, a lone command's hand-over to its agent with it", () => {
    const one = draftAfter(loaded(), change({ payload: { kind: "command", argv: ["sh", "-lc", "df -h"], then: "agentTurn" } as AutomationChange["payload"] }), TZ);
    expect(one.list).toBe(false);
    expect(one.then).toBe("agentTurn");
    expect(payloadOf(one)).toEqual({ kind: "command", argv: ["sh", "-lc", "df -h"], then: "agentTurn" });
  });

  test("where it reports and its marks are the change's; when a lasting one ends stays where how long it lasts did not change", () => {
    const lasting = loaded({ delivery: { mode: "announce", lasts: 3_600_000, endsAt: 99 } });
    expect(draftAfter(lasting, change({ delivery: { mode: "announce", lasts: 3_600_000 } }), TZ).delivery).toEqual({ mode: "announce", lasts: 3_600_000, endsAt: 99 });
    // So a change that only touched a step is not also a change to where it reports.
    const untouched = change({ payload: { kind: "agentTurn", message: "Sum up the mail." } as AutomationChange["payload"], delivery: { mode: "announce", lasts: 3_600_000 } });
    expect(patchBody(lasting, draftAfter(lasting, untouched, TZ))).toEqual({});
    expect(draftAfter(lasting, change({ delivery: { mode: "announce", lasts: 7_200_000 } }), TZ).delivery).toEqual({ mode: "announce", lasts: 7_200_000 });
    const moved = draftAfter(loaded(), change({ target: { gatewayId: "whatsapp:nouva", chatId: "1203@g.us" }, delivery: { mode: "announce", once: true }, session: "isolated" }), TZ);
    expect([moved.gatewayId, moved.chatId, moved.delivery, moved.session]).toEqual(["whatsapp:nouva", "1203@g.us", { mode: "announce", once: true }, "isolated"]);
  });

  test("applied and taken back, the draft is the very one it was: nothing is left to save", () => {
    const was = loaded();
    const now = draftAfter(was, change(), TZ);
    expect(changed(was, now)).toBe(true);
    // Undo puts the object back, and a draft that is what was loaded sends nothing.
    expect(changed(was, was)).toBe(false);
  });
});

test("carried onto a newer copy, each part the person changed stays theirs and the rest is the newer one's", () => {
  const from = loaded({ payload: { kind: "steps", steps: [say("s1"), say("s2")] } });
  const draft = { ...from, name: "Mine", steps: from.steps.slice(1) };
  const saved = loaded({ payload: { kind: "steps", steps: [say("s1"), say("s2")] }, name: "Theirs", target: { gatewayId: "telegram:nouva", chatId: "-999" }, trigger: { kind: "manual" }, start: "manual" });
  const out = carried(from, draft, saved);
  expect({ name: out.name, steps: out.steps, chat: out.chatId, start: out.start }).toEqual({ name: "Mine", steps: draft.steps, chat: "-999", start: "manual" });
  expect(Object.keys(patchBody(saved, out)).sort()).toEqual(["name", "payload"]);
  // Nothing moved, nothing made: whoever holds the draft by itself still holds it.
  expect(carried(from, draft, from)).toBe(draft);
});

test("the parts two drafts differ in, as the page calls them; the same marks of a delivery in another order are no difference", () => {
  const one = loaded({ delivery: { mode: "announce", once: true, atOnce: true } });
  const other = { ...one, name: "Other", chatId: "-999", delivery: { atOnce: true as const, once: true as const, mode: "announce" as const } };
  expect(differing(one, other)).toEqual(["its name", "the chat it reports to"]);
  expect(differing(one, { ...one })).toEqual([]);
});
