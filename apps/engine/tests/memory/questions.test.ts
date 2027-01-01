/**
 * What waits for a person about what is remembered, on one list (`modules/memory/questions.ts`): two facts that
 * disagree, a change the pass proposed, a plan nobody has spoken of for long. What each answer does, that any of them
 * can be taken back, and the same list and answers through the routes and `nouride memory`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { Hono } from "hono";
import { readTextFileIfExists, writeTextFile } from "@nouride/runtime";
import { memoryCommand } from "../../../cli/src/commands/memory.ts";
import type { Question } from "@/modules/memory/questions.ts";
import { registerMemoryProposalRoutes } from "@/modules/web/control/routes/memory-proposals.ts";
import { GADING_DM, at, household, scripted, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => {
  h = await household();
});
afterEach(() => h.close());

const EARLY = "2026-09-01-0900-nouva";
const LATE = "2026-09-20-0900-nouva";
const BORN = "Was born on 3 March 1990.";
const OTHER = "Was born on 13 March 1990.";
const PIANO = "Wants to learn the piano.";
const line = (text: string, source = EARLY, readers = "{gading}", mark = "") => `- ${text}${mark} ([[${source}]]) ${readers}`;
const DOUBT = " (in doubt 7f2a)";
const PAIR = ["## Life", line(OTHER, LATE, "{gading}", DOUBT), line(BORN, EARLY, "{gading}", DOUBT)];

async function kept(...lines: string[]): Promise<void> {
  await writeTextFile(h.vault.person("gading"), `---\ntype: person\nname: Gading\n---\n\n${lines.join("\n")}\n`);
  await h.memory.sync();
}
const profile = async () => ((await readTextFileIfExists(h.vault.person("gading"))) ?? "").split("\n").filter((one) => /^(## |- )/.test(one));
/** The only thing waiting. */
async function only(): Promise<Question> {
  const waiting = await h.memory.proposals();
  expect(waiting).toHaveLength(1);
  return waiting[0]!;
}

describe("two facts that disagree", () => {
  test("are one question, the one learned first before the other, wherever they stand in the file", async () => {
    await kept(...PAIR);
    expect(await only()).toEqual({
      id: expect.stringMatching(/^[a-z0-9]{12}$/),
      subject: "gading",
      why: "doubt",
      facts: [
        { text: BORN, section: "Life", day: "2026-09-01", episode: EARLY },
        { text: OTHER, section: "Life", day: "2026-09-20", episode: LATE },
      ],
    });
  });

  test("the one that is true stays without its mark, the other goes, and the change is recorded as a person's", async () => {
    for (const [which, stays, goes, source, toldIn] of [["first", BORN, OTHER, EARLY, LATE], ["second", OTHER, BORN, LATE, EARLY]] as const) {
      await kept(...PAIR);
      expect(await h.memory.keep((await only()).id, which)).toMatchObject({ status: "applied", subject: "gading" });
      expect(await profile()).toEqual(["## Life", line(stays, source)]);
      expect(h.memory.changes({ limit: 1 })).toMatchObject([{ change: "removed", text: goes, cause: "approval", source: toldIn }]);
      expect(await h.memory.proposals()).toEqual([]);
    }
  });

  test("the record of what was removed goes with the conversation that taught it, with no earlier version left to find it by", async () => {
    await kept(...PAIR);
    await h.memory.keep((await only()).id, "second");
    rmSync(h.vault.history, { recursive: true });
    await h.memory.deleteEpisode(EARLY);
    expect(h.memory.changes({ limit: 5 })).toEqual([]);
  });

  test("both true: both stay, unmarked, and it is not asked again", async () => {
    await kept(...PAIR);
    expect(await h.memory.keep((await only()).id, "both")).toMatchObject({ status: "applied" });
    expect(await profile()).toEqual(["## Life", line(OTHER, LATE), line(BORN)]);
    expect(await h.memory.proposals()).toEqual([]);
  });

  test("one in doubt with two others is two questions, and settling one leaves the other", async () => {
    const third = "Was born on 23 March 1990.";
    await kept("## Life", line(BORN, EARLY, "{gading}", " (in doubt 7f2a, 11aa)"), line(OTHER, LATE, "{gading}", DOUBT), line(third, LATE, "{gading}", " (in doubt 11aa)"));
    const asked = (await h.memory.proposals()) as Extract<Question, { why: "doubt" }>[];
    expect(asked.map((one) => one.facts.map((fact) => fact.text))).toEqual([[BORN, OTHER], [BORN, third]]);
    await h.memory.keep(asked[0]!.id, "both");
    expect(await profile()).toEqual(["## Life", line(BORN, EARLY, "{gading}", " (in doubt 11aa)"), line(OTHER, LATE), line(third, LATE, "{gading}", " (in doubt 11aa)")]);
    expect((await only()).id).toBe(asked[1]!.id);
  });

  test("two that other people read are no question, though a hand gave them the same mark", async () => {
    await kept("## Life", line(BORN, EARLY, "{gading}", DOUBT), line(OTHER, LATE, "{gading, sam, in whatsapp:main:1203@g.us}", DOUBT));
    expect(await h.memory.proposals()).toEqual([]);
  });

  test("changed since it was read, or answered with a word that is none of its own, it is refused and nothing moves", async () => {
    await kept(...PAIR);
    const { id } = await only();
    for (const answer of ["approve", "deny"] as const) expect(await h.memory[answer](id)).toMatchObject({ status: "refused" });
    expect(await profile()).toEqual(PAIR);
    await kept("## Life", line("Was born on 13 March 1991.", LATE, "{gading}", DOUBT), line(BORN, EARLY, "{gading}", DOUBT));
    expect(await h.memory.keep(id, "first")).toMatchObject({ status: "refused" });
    expect(await profile()).toHaveLength(3);
  });
});

describe("a new fact that waits and disagrees with a kept one", () => {
  const waiting = async () => {
    h.config.memory.facts = "ask";
    await kept("## Life", line(BORN));
    h.dm(GADING_DM, "nouva", "Aku lahir 13 Maret", "Oke.", at(10));
    const answers = scripted([
      { when: "The conversation the new facts came from", answer: { pairs: [{ n: 1, is: "unclear" }] } },
      { when: "13 Maret", answer: { summary: "His birthday.", facts: [{ person: "gading", op: "add", section: "Life", text: OTHER }] } },
    ]);
    await h.memory.pass(answers.ask);
    return await only();
  };
  const told = "2026-09-25-1000-nouva";

  test("is let go, takes the kept one's place, or stands beside it", async () => {
    for (const [which, status, after] of [
      ["first", "denied", [line(BORN)]],
      ["second", "applied", [line(OTHER, told)]],
      ["both", "applied", [line(BORN), line(OTHER, told)]],
    ] as const) {
      const asked = await waiting();
      expect(asked).toMatchObject({ why: "doubt", facts: [{ text: BORN }, { text: OTHER, waiting: "review", day: "2026-09-25", episode: told }] });
      expect(await h.memory.keep(asked.id, which)).toMatchObject({ status, subject: "gading" });
      expect([which, await profile()]).toEqual([which, ["## Life", ...after]]);
      expect(await h.memory.proposals()).toEqual([]);
      h.close();
      h = await household();
    }
  });

  test("once the kept one is gone, is an ordinary change again", async () => {
    const { id } = await waiting();
    await kept("## Life", line("Grew up in Medan."));
    expect(await only()).toMatchObject({ id, why: "review", operation: { op: "add", text: OTHER } });
    expect(await h.memory.keep(id, "both")).toMatchObject({ status: "refused" });
    expect(await h.memory.approve(id)).toMatchObject({ status: "applied" });
  });
});

describe("an old plan", () => {
  /** The day the plan is ninety days old. */
  const DAY = Date.UTC(2026, 10, 30, 2);

  test("waits from its ninetieth day with nobody speaking of it, and only a plan with no end of its own", async () => {
    await kept(
      "## Plans",
      line(PIANO),
      line("Goes to Bali (until 2027-05-01)."),
      line("Visits his mother (on --09-28)."),
      line("Buys a bicycle (on 2026-10-15)."),
      line("Paints the hall. (still true on 2026-10-02)"),
      "- Builds a shed.",
      "## Work",
      line("Works at Acme."),
    );
    h.clock.now = DAY - 86_400_000;
    expect(await h.memory.proposals()).toEqual([]);
    h.clock.now = DAY;
    expect(await only()).toEqual({ id: expect.any(String), subject: "gading", why: "plan", fact: { text: PIANO, section: "Plans", day: "2026-09-01", episode: EARLY } });
    // A season after the day it was found still true, or the day it was dated.
    h.clock.now = Date.UTC(2027, 0, 13, 2);
    expect((await h.memory.proposals()).map((one) => one.why === "plan" && one.fact.text)).toEqual([PIANO, "Buys a bicycle (on 2026-10-15).", "Paints the hall."]);
  });

  test("still true: marked with today and not asked about for another season; its words and its past are as they were", async () => {
    await kept("## Plans", line(PIANO));
    h.clock.now = DAY;
    expect(await h.memory.deny((await only()).id)).toMatchObject({ status: "applied", changes: [] });
    expect(await profile()).toEqual(["## Plans", `- ${PIANO} (still true on 2026-11-30) ([[${EARLY}]]) {gading}`]);
    expect(await h.memory.proposals()).toEqual([]);
    h.clock.now = DAY + 90 * 86_400_000;
    expect(await only()).toMatchObject({ why: "plan", fact: { text: PIANO, day: "2026-11-30" } });
  });

  test("removed only when a person says so", async () => {
    await kept("## Plans", line(PIANO));
    h.clock.now = DAY + 400 * 86_400_000;
    await h.memory.pass(scripted([]).ask);
    expect(await profile()).toContain(line(PIANO));
    const { id } = await only();
    expect(await h.memory.keep(id, "both")).toMatchObject({ status: "refused" });
    expect(await h.memory.approve(id)).toMatchObject({ status: "applied", changes: [{ change: "removed", text: PIANO }] });
    expect(await profile()).not.toContain(line(PIANO));
  });
});

test("what would change an answer stands first, then the proposed changes, then the old plans", async () => {
  await kept(...PAIR, "## Plans", line(PIANO));
  h.config.memory.facts = "ask";
  h.dm(GADING_DM, "nouva", "Aku suka teh", "Oke.", at(10));
  await h.memory.pass(scripted([{ when: "teh", answer: { summary: "Tea.", facts: [{ person: "gading", op: "add", section: "Food", text: "Likes tea." }] } }]).ask);
  h.clock.now = Date.UTC(2026, 11, 20, 2);
  expect((await h.memory.proposals()).map((one) => one.why)).toEqual(["doubt", "review", "plan"]);
});

describe("an answer taken back", () => {
  test("each kind of answer: what it changed is as it was, and the question waits again under the same id", async () => {
    const before = [...PAIR, "## Plans", line(PIANO)];
    for (const [why, answer] of [["doubt", "first"], ["doubt", "second"], ["doubt", "both"], ["plan", "approve"], ["plan", "deny"]] as const) {
      await kept(...before);
      h.clock.now = Date.UTC(2026, 11, 20, 2);
      const asked = await h.memory.proposals();
      const { id } = asked.find((one) => one.why === why)!;
      expect(await (answer === "approve" || answer === "deny" ? h.memory[answer](id) : h.memory.keep(id, answer))).toMatchObject({ status: "applied" });
      expect(await h.memory.proposals()).toHaveLength(1);
      expect(await h.memory.undecide(id)).toEqual({ subject: "gading" });
      expect([why, answer, await profile()]).toEqual([why, answer, before]);
      expect(await h.memory.proposals()).toEqual(asked);
      // Once: a second press has nothing left to take back.
      expect(await h.memory.undecide(id)).toMatchObject({ refused: expect.any(String) });
    }
  });

  test("a proposed change, applied or dismissed, waits again as it did", async () => {
    h.config.memory.facts = "ask";
    await kept("## Life", line(BORN));
    h.dm(GADING_DM, "nouva", "Aku suka teh", "Oke.", at(10));
    await h.memory.pass(scripted([{ when: "teh", answer: { summary: "Tea.", facts: [{ person: "gading", op: "add", section: "Food", text: "Likes tea." }] } }]).ask);
    const asked = await only();
    for (const answer of ["approve", "deny"] as const) {
      await h.memory[answer](asked.id);
      expect(await h.memory.proposals()).toEqual([]);
      expect(await h.memory.undecide(asked.id)).toEqual({ subject: "gading" });
      expect(await profile()).toEqual(["## Life", line(BORN)]);
      expect(await only()).toEqual(asked);
      expect(await h.memory.undecide(asked.id)).toMatchObject({ refused: expect.any(String) });
    }
  });

  // Each is a file, and a folder gives its files in an order of its own: on some disks the one written last comes first.
  test("a proposed change stands where it stood among those that came with it", async () => {
    h.config.memory.facts = "ask";
    h.dm(GADING_DM, "nouva", "Aku suka teh", "Oke.", at(10));
    const told = (...texts: string[]) => texts.map((text) => ({ person: "gading", op: "add", section: "Life", text }));
    const answer = { summary: "Tea.", facts: told("Likes tea.", "Plays chess on Fridays.", "Owns a red bicycle."), shared: told("The bins go out on Monday.", "The router stands in the hall.") };
    await h.memory.pass(scripted([{ when: "teh", answer }]).ask);
    const asked = await h.memory.proposals();
    const ids = asked.map((one) => one.id);
    expect(ids).toEqual([...new Set(ids)].sort());
    expect(ids).toHaveLength(5);
    for (const id of ids) {
      await h.memory.deny(id);
      await h.memory.undecide(id);
      expect(await h.memory.proposals()).toEqual(asked);
    }
  });

  test("not once something else has changed there, nor ten minutes later, nor after a conversation was deleted", async () => {
    await kept(...PAIR);
    const { id } = await only();
    const settled = async () => {
      await kept(...PAIR);
      expect(await h.memory.keep(id, "first")).toMatchObject({ status: "applied" });
    };

    await settled();
    await h.memory.noteAboutSpeaker({ agentId: "nouva", ...GADING_DM }, { op: "add", section: "Food", text: "Likes tea." });
    const since = await profile();
    expect(await h.memory.undecide(id)).toMatchObject({ refused: expect.any(String) });
    expect(await profile()).toEqual(since);

    await settled();
    h.clock.now += 11 * 60_000;
    expect(await h.memory.undecide(id)).toMatchObject({ refused: expect.any(String) });

    h.dm(GADING_DM, "nouva", "Halo", "Halo.", at(10));
    await h.memory.pass(scripted([]).ask);
    await settled();
    await h.memory.deleteEpisode("2026-09-25-1000-nouva");
    expect(await h.memory.undecide(id)).toMatchObject({ refused: expect.any(String) });
    expect(await profile()).toEqual(["## Life", line(BORN)]);

    // Nor after somebody was forgotten: what they said may be in the words it would bring back.
    await settled();
    await h.memory.forget("sam", "anonymize");
    expect(await h.memory.undecide(id)).toMatchObject({ refused: expect.any(String) });
  });

  test("nor what an app's session had brought, once that session is saved again; any other answer still can", async () => {
    await kept(...PAIR);
    const save = (said: string) => h.memory.saveConversation({ person: "gading", agentId: "nouva", label: "zed", session: "today", turns: [{ role: "user", text: said }, { role: "assistant", text: "Noted." }] });
    await save("I like tea.");
    await h.memory.pass(scripted([{ when: "tea", answer: { summary: "Tea.", facts: [{ person: "gading", op: "add", section: "Food", text: "Likes tea." }] } }]).ask);
    const [pair, tea] = (await h.memory.proposals()) as [Question, Question];
    expect([pair.why, tea.why]).toEqual(["doubt", "app"]);
    await h.memory.deny(tea.id);
    await h.memory.keep(pair.id, "first");

    expect(await save("I like coffee.")).toMatchObject({ replaced: 1 });
    expect(await h.memory.undecide(tea.id)).toMatchObject({ refused: expect.any(String) });
    expect(await h.memory.proposals()).toEqual([]);
    expect(await h.memory.undecide(pair.id)).toEqual({ subject: "gading" });
    expect((await h.memory.proposals()).map((one) => one.id)).toEqual([pair.id]);
  });
});

/** The routes as somebody with `role` calls them, with what the audit log was given. */
function app(role: "viewer" | "operator") {
  const audited: Record<string, unknown>[] = [];
  const hono = new Hono<{ Variables: { principal: unknown } }>();
  hono.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "tester", role });
    await next();
  });
  registerMemoryProposalRoutes(hono as never, { memory: h.memory, audit: { record: (row: Record<string, unknown>) => void audited.push(row) } } as never);
  const post = (path: string, body: unknown = {}) => hono.request(path, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
  return { hono, audited, post };
}

describe("over the routes", () => {
  test("which one to keep and the way back are an operator's, answered and recorded", async () => {
    await kept(...PAIR);
    const { id } = await only();
    for (const verb of ["keep", "undo"]) expect((await app("viewer").post(`/memory/proposals/${id}/${verb}`, { which: "first" })).status).toBe(403);
    expect(await profile()).toEqual(PAIR);

    const { post, audited } = app("operator");
    const settled = await post(`/memory/proposals/${id}/keep`, { which: "second" });
    expect([settled.status, await settled.json()]).toEqual([200, { id, status: "applied", subject: "gading" }]);
    expect(await profile()).toEqual(["## Life", line(OTHER, LATE)]);
    const undone = await post(`/memory/proposals/${id}/undo`);
    expect([undone.status, await undone.json()]).toEqual([200, { id, subject: "gading" }]);
    expect(await profile()).toEqual(PAIR);
    expect(audited).toEqual([
      { action: "memory_proposal_applied", actor: "tester", details: { id, subject: "gading", answer: "second" } },
      { action: "memory_undone", actor: "tester", details: { id, subject: "gading" } },
    ]);
  });

  test("an answer that is none, and one that comes too late, say so in the page's own words", async () => {
    await kept(...PAIR);
    const { id } = await only();
    const { post, audited } = app("operator");
    for (const body of [{}, { which: "third" }, { which: ["first"] }]) {
      const refused = await post(`/memory/proposals/${id}/keep`, body);
      expect([refused.status, await refused.json()]).toEqual([400, { error: "which is one of first, second, both", plain: "Choose which of the two is true, or both." }]);
    }
    await post(`/memory/proposals/${id}/keep`, { which: "both" });
    const late = await post(`/memory/proposals/${id}/keep`, { which: "first" });
    expect([late.status, await late.json()]).toMatchObject([409, { plain: "Nothing changed: it was settled already, or its fact changed since. Reload the list." }]);
    const undone = await post(`/memory/proposals/000000000000/undo`);
    expect([undone.status, await undone.json()]).toMatchObject([409, { plain: expect.stringContaining("Nothing was undone") }]);
    expect(audited).toHaveLength(1);
  });
});

describe("nouride memory", () => {
  /** What a command prints, with no colours, talking to the routes above. */
  async function run(...args: string[]): Promise<string> {
    const { hono, post } = app("operator");
    const said: string[] = [];
    const answered = async (response: Response) => {
      const body = await response.json();
      if (!response.ok) throw new Error((body as { error: string }).error);
      return body;
    };
    const client = { get: async (path: string) => answered(await hono.request(path)), post: async (path: string, body?: unknown) => answered(await post(path, body)) } as never;
    const original = console.log;
    console.log = (...parts: unknown[]) => void said.push(parts.join(" "));
    try {
      await memoryCommand(client, args);
    } finally {
      console.log = original;
    }
    return said.join("\n").replace(/\u001b\[[0-9;]*m/g, "");
  }

  test("lists each kind with what is asked of it, and settles one by the number it is listed with", async () => {
    await kept(...PAIR, "## Plans", line(PIANO));
    h.config.memory.facts = "ask";
    h.dm(GADING_DM, "nouva", "Aku suka teh", "Oke.", at(10));
    await h.memory.pass(scripted([{ when: "teh", answer: { summary: "Tea.", facts: [{ person: "gading", op: "add", section: "Food", text: "Likes tea." }] } }]).ask);
    h.clock.now = Date.UTC(2026, 11, 20, 2);
    const [doubt, change, plan] = (await h.memory.proposals()).map((one) => one.id);
    expect(await run("proposals")).toBe(
      [
        `${doubt} gading (these two disagree)\n    1. ${BORN} (2026-09-01)\n    2. ${OTHER} (2026-09-20)`,
        `${change} gading (review)\n    add "Likes tea."`,
        `${plan} gading (an old plan: approve removes it, deny keeps it)\n    ${PIANO} (last mentioned 2026-09-01)`,
        "nouride memory approve <id> | deny <id> | keep <id> 1|2|both",
      ].join("\n"),
    );
    expect(await run("keep", doubt!, "2")).toBe(`✓ ${doubt} 2 kept, the other one is gone`);
    expect(await run("deny", plan!)).toBe(`✓ ${plan} kept: it still holds`);
    expect(await run("approve", change!)).toBe(`✓ ${change} applied`);
    expect(await profile()).toEqual(["## Life", line(OTHER, LATE), "## Plans", `- ${PIANO} (still true on 2026-12-20) ([[${EARLY}]]) {gading}`, "## Food", line("Likes tea.", "2026-09-25-1000-nouva")]);
    expect(await run("proposals")).toBe("nothing waiting");
  });
});
