/** Memory's Proposals tab: what waits for a yes, each with why it was not kept at once, and the way back from an answer. */

import { describe, expect, test } from "bun:test";
import type { Disagreement, OldPlan, Proposal, ProposedChange } from "@nouride/wire";
import { answer, buttons, press, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const PAGE = "/memories?tab=proposals";
const change = (id: string, why: ProposedChange["why"], text: string, subject = "raka"): ProposedChange => ({ id, why, subject, episode: "2026-12-28-0900-nova", createdAt: 1, operation: { op: "add", section: "Home", text } });
const DOUBT: Disagreement = {
  id: "d1",
  subject: "raka",
  why: "doubt",
  facts: [
    { text: "Was born on 3 March 1990.", section: "Life", day: "2026-09-01", episode: "2026-09-01-0900-nova" },
    { text: "Was born on 13 March 1990.", section: "Life", day: "2026-12-28", episode: "2026-12-28-0900-nova" },
  ],
};
const PLAN: OldPlan = { id: "o1", subject: "raka", why: "plan", fact: { text: "Wants to learn the piano.", section: "Plans", day: "2026-08-01", episode: "2026-08-01-0900-nova" } };

const waiting = (...proposals: Proposal[]) => answer({ "/memory/proposals": { status: 200, body: { proposals } } });
/** Each thing that waits, as the list's own rows. */
const rows = (host: HTMLElement) => [...host.querySelectorAll("li")].filter((row) => row.querySelector(".badge")) as HTMLElement[];
const day = (year: number, month: number, date: number) => new Date(year, month - 1, date).toLocaleDateString();
/** A yearly day as the page tells it. */
const told = (month: number, date: number) => `(every year on ${new Date(2024, month - 1, date).toLocaleDateString(undefined, { month: "long", day: "numeric" })})`;
const body = (host: HTMLElement) => host.ownerDocument.body as HTMLElement;

test("each says why it waits, and one an app wrote says that", async () => {
  waiting(change("p1", "app", "The door code is 0000."), change("p2", "review", "Likes tea."), change("p3", "shared", "The porch light turns off at 22:00.", "shared"));
  await renderPage(PAGE, async (host) => {
    await eventually(() => host.textContent!.includes("The door code is 0000."), 3_000, "what waits");
    expect(rows(host).map((row) => [row.querySelector("p")!.textContent, row.querySelector(".badge")!.textContent])).toEqual([
      ["+ The door code is 0000. · Home", "Written by a connected app"],
      ["+ Likes tea. · Home", "You approve every change"],
      ["+ The porch light turns off at 22:00. · Home", "Shared knowledge: every agent reads it, in every chat"],
    ]);
  });
});

test("a day that comes back every year is told in words, wherever a fact is shown", async () => {
  const birthday = (id: string, facts: string[]): Disagreement => ({ ...DOUBT, id, facts: facts.map((text, i) => ({ ...DOUBT.facts[i]!, text })) as Disagreement["facts"] });
  waiting(
    change("p1", "app", "Birthday (on --03-12)."),
    { ...change("p2", "review", ""), current: "Name day (on --05-01).", operation: { op: "update", n: 1, text: "Name day (on --05-02)." } } as ProposedChange,
    { ...change("p3", "review", ""), current: "Leap day (on --02-29).", operation: { op: "remove", n: 2 } } as ProposedChange,
    birthday("d1", ["Born (on --03-03).", "Born (on --03-13)."]),
    { ...PLAN, fact: { ...PLAN.fact, text: "Wants a party (on --07-04)." } },
  );
  await renderPage(PAGE, async (host) => {
    await eventually(() => rows(host).length === 5, 3_000, "what waits");
    const said = host.textContent!;
    for (const [month, date] of [[3, 12], [5, 1], [5, 2], [2, 29], [3, 3], [3, 13], [7, 4]] as const) expect(said).toContain(told(month, date));
    expect(said).not.toContain("--");
  });
});

test("on a phone its words have the row's whole width, with the two answers under them", async () => {
  waiting(change("p1", "app", "The door code is 0000."));
  await renderPage(PAGE, async (host) => {
    await eventually(() => host.textContent!.includes("The door code is 0000."), 3_000, "what waits");
    const row = rows(host)[0]!.firstElementChild!;
    // A column on a phone, side by side from there up.
    expect([...row.classList]).toEqual(expect.arrayContaining(["flex-col", "sm:flex-row"]));
    expect(buttons(row.lastElementChild as HTMLElement)).toEqual(["Apply", "Dismiss"]);
  });
});

test("with nothing waiting, it says what would", async () => {
  waiting();
  await renderPage(PAGE, async (host) => {
    await eventually(() => host.textContent!.includes("Nothing waiting"), 3_000, "the empty tab");
    for (const kind of ["two facts that disagree", "a plan nobody has mentioned for months", "what a connected app wrote"]) expect(host.textContent).toContain(kind);
  });
});

describe("two facts that disagree", () => {
  test("stand beside each other with the day of each, and are answered by which is true", async () => {
    const seen = { text: "", buttons: [] as string[], sent: [] as unknown[] };
    for (const [n, sent] of [[0, { which: "first" }], [1, { which: "second" }]] as const) {
      waiting(DOUBT);
      const record = recordPosts({ "/memory/proposals/d1/keep": { status: 200, body: { id: "d1", status: "applied", subject: "raka" } } });
      await renderPage(PAGE, async (host) => {
        await eventually(() => rows(host).length === 1, 3_000, "the question");
        seen.text = rows(host)[0]!.textContent!;
        seen.buttons = buttons(rows(host)[0]!);
        ([...rows(host)[0]!.querySelectorAll("button")].filter((button) => button.textContent!.trim() === "Keep this one")[n] as HTMLElement).click();
        await eventually(() => body(host).textContent!.includes("Kept, and the other one is gone"), 2_000, "what was done");
      });
      record.restore();
      seen.sent.push(...record.posts);
      expect(seen.sent.at(-1)).toEqual({ path: "/memory/proposals/d1/keep", body: sent });
    }
    expect(seen.text).toStartWith("These two disagree. Which one is true?");
    expect(seen.text).toContain(`Was born on 3 March 1990.from a conversation on ${day(2026, 9, 1)}`);
    expect(seen.text).toContain(`Was born on 13 March 1990.from a conversation on ${day(2026, 12, 28)}`);
    expect(seen.text).toContain("Two facts that disagree");
    expect(seen.buttons.filter((label) => !label.startsWith("from a"))).toEqual(["Keep this one", "Keep this one", "Both are true"]);
  });

  test("both may be true, and the answer can be taken back from the note that says it was done", async () => {
    waiting(DOUBT);
    const { posts, restore } = recordPosts({ "/memory/proposals/d1/keep": { status: 200, body: { id: "d1", status: "applied", subject: "raka" } }, "/memory/proposals/d1/undo": { status: 200, body: { id: "d1", subject: "raka" } } });
    await renderPage(PAGE, async (host) => {
      await eventually(() => rows(host).length === 1, 3_000, "the question");
      press(host, "Both are true");
      await eventually(() => body(host).textContent!.includes("Both kept"), 2_000, "what was done");
      press(body(host), "Undo");
      await eventually(() => body(host).textContent!.includes("Undone"), 2_000, "taken back");
    });
    restore();
    expect(posts).toEqual([{ path: "/memory/proposals/d1/keep", body: { which: "both" } }, { path: "/memory/proposals/d1/undo", body: {} }]);
  });

  test("a new one that is not kept yet says so, and whether an app wrote it", async () => {
    const [kept, told] = DOUBT.facts;
    waiting({ ...DOUBT, facts: [{ text: kept.text, section: "Life" }, { ...told, waiting: "app" }] }, { ...DOUBT, id: "d2", facts: [kept, { ...told, waiting: "shared" }] });
    await renderPage(PAGE, async (host) => {
      await eventually(() => rows(host).length === 2, 3_000, "the questions");
      expect(rows(host)[0]!.textContent).toContain("Was born on 3 March 1990.written by hand");
      expect(rows(host)[0]!.textContent).toContain(`new, written by a connected app on ${day(2026, 12, 28)}`);
      expect(rows(host)[1]!.textContent).toContain(`new, from a conversation on ${day(2026, 12, 28)}`);
    });
  });
});

test("an old plan says when it was last mentioned; Still true keeps it, Remove takes it out", async () => {
  for (const [label, verb, status, said] of [["Still true", "deny", "applied", "Kept as still true"], ["Remove", "approve", "applied", "Removed"]] as const) {
    waiting(PLAN);
    const { posts, restore } = recordPosts({ [`/memory/proposals/o1/${verb}`]: { status: 200, body: { id: "o1", status, subject: "raka" } } });
    await renderPage(PAGE, async (host) => {
      await eventually(() => rows(host).length === 1, 3_000, "the plan");
      expect(rows(host)[0]!.textContent).toContain(`last mentioned on ${day(2026, 8, 1)}`);
      expect(rows(host)[0]!.querySelector(".badge")!.textContent).toBe("An old plan");
      press(host, label);
      await eventually(() => body(host).textContent!.includes(said), 2_000, "what was done");
    });
    restore();
    expect(posts).toEqual([{ path: `/memory/proposals/o1/${verb}`, body: {} }]);
  }
});

test("an answer that is refused says so in plain words, and the list is read again", async () => {
  const plain = "Nothing changed: it was settled already, or its fact changed since. Reload the list.";
  waiting(DOUBT);
  const { restore } = recordPosts({ "/memory/proposals/d1/keep": { status: 409, body: { error: "what it asked about has changed since", plain } } });
  await renderPage(PAGE, async (host) => {
    await eventually(() => rows(host).length === 1, 3_000, "the question");
    waiting();
    press(host, "Both are true");
    await eventually(() => body(host).textContent!.includes(plain), 2_000, "the refusal");
    await eventually(() => host.textContent!.includes("Nothing waiting"), 2_000, "the list as it is now");
  });
  restore();
});

test("on the pages of what is kept and what changed, a yearly day is in words too", async () => {
  answer({
    "/memory/documents/shared": { status: 200, body: { path: "shared.md", content: "## Family\n- The house was bought (on --06-05).\n", exists: true, versions: [] } },
    "/memory/changes": { status: 200, body: { changes: [{ at: 1, subject: "raka", change: "updated", text: "Name day (on --05-02).", previous: "Name day (on --05-01).", cause: "pass" }] } },
  });
  await renderPage("/memories?tab=shared", async (host) => {
    await eventually(() => host.textContent!.includes(told(6, 5)), 3_000, "the shared fact");
  });
  await renderPage("/memories?tab=people", async (host) => {
    await eventually(() => host.textContent!.includes(told(5, 2)), 3_000, "the change");
    expect(host.textContent).toContain(told(5, 1));
  });
});
