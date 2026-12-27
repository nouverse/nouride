/**
 * Helpers, mounted: the list with the one that is open beside it, and on a phone each in the other's place. What its
 * words are made of is `jobs-lib.test.ts` and `job-steps.test.ts`; here is what a person presses and what then stands
 * on the page.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ApprovalRequest, BackgroundJob, JobReport, JobStep } from "@nouride/wire";
import { AS_VIEWER, TWO_AGENTS } from "./automation-fixtures.ts";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { boxIn, card, sendIn } from "./floating-chat-harness.ts";
import { answer, buttons, dom, dropdown, press, recordPosts, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const desktop = () => dom.happyDOM.setViewport({ width: 1440, height: 900 });
const phone = () => dom.happyDOM.setViewport({ width: 390, height: 844 });
beforeEach(desktop);
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const ok = (body: unknown) => ({ status: 200, body });
const MINUTE = 60_000;
const NOW = Date.now();
const TELEGRAM = { gatewayId: "telegram:nix", chatId: "555" };

const job = (over: Partial<BackgroundJob> & { id: string }): BackgroundJob => ({
  agentId: "nix",
  ...TELEGRAM,
  command: "bun test",
  kind: "command",
  cwd: "/srv/work",
  status: "succeeded",
  pid: null,
  exitCode: null,
  startedAt: NOW - 30 * MINUTE,
  endedAt: NOW - 10 * MINUTE,
  logBytes: 6_000,
  logUpdatedAt: NOW,
  processAlive: null,
  ...over,
});
const report = (over: Partial<JobReport> = {}): JobReport => ({ agentId: "nix", status: "success", summary: "", files: [], metrics: { toolCalls: 1, steps: 1, ms: 1 }, ...over });

const REVIEW = job({ id: "job_review", kind: "ask", ask: { agent: "nouva", task: "Read the whole change." }, title: "Review of the sign-in change", status: "running", processAlive: true, startedAt: NOW - 6 * MINUTE, endedAt: null, soFar: "The first half reads well." });
const CARD = job({ id: "job_card", kind: "helper", brief: { goal: "Order the card." }, title: "The card at the sign-in", report: report({ status: "requires_human", summary: "The order is ready. Paying is yours to do." }), needsYou: true, look: true, endedAt: NOW - 2 * MINUTE });
const BACKUP = job({ id: "job_backup", agentId: "nouva", gatewayId: "web:dashboard", command: "restic backup /srv", title: "Nightly backup", status: "failed", exitCode: 1, look: true, endedAt: NOW - 5 * MINUTE });
const LINKS = job({ id: "job_links", kind: "helper", brief: { goal: "Check every link.", context: "They are in /srv/docs.", deliverable: "A list." }, title: "Broken links in the docs", report: report({ summary: "3 broken links, all on one page." }), endedAt: NOW - 9 * MINUTE });
const ALL = [REVIEW, CARD, BACKUP, LINKS];

/** What the daemon answers for these: the list, each one's page, and what else the page asks. */
function daemon(jobs: BackgroundJob[], more: Parameters<typeof answer>[0] = {}): void {
  const pages = Object.fromEntries(jobs.map((one) => [`/jobs/${encodeURIComponent(one.id)}`, ok({ job: one, steps: [] })]));
  answer({ ...TWO_AGENTS, "/jobs": ok({ jobs }), ...pages, "/retention": ok({ windows: { log: 3, audit: 30, cronRuns: 30, jobLogs: 14, sessions: 30 } }), "/approvals": ok({ pending: [] }), ...more });
}

const rows = (host: HTMLElement) => [...host.querySelectorAll<HTMLAnchorElement>("a[data-job]")];
const listed = (host: HTMLElement) => rows(host).map((row) => row.dataset.job);
const row = (host: HTMLElement, id: string) => rows(host).find((one) => one.dataset.job === id)!;
/** The rows said to be the open one, to an eye and to a screen reader. */
const marked = (host: HTMLElement) => rows(host).filter((one) => one.hasAttribute("aria-current")).map((one) => one.dataset.job);
const panel = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-job-panel]");
const openOne = (host: HTMLElement) => panel(host)?.dataset.jobPanel;
const words = (of: Element | null | undefined) => (of?.textContent ?? "").replace(/\s+/g, " ").trim();
const tab = (host: HTMLElement, name: string) => [...host.querySelectorAll<HTMLElement>('main [role="tab"]')].find((one) => one.querySelector("span")?.textContent === name)!;
const listDrawn = (host: HTMLElement, n: number) => eventually(() => rows(host).length === n, 3_000, `${n} rows`);
const scrollerOf = (host: HTMLElement) => host.querySelector("main")!.parentElement as HTMLElement;
/** The page moved as a person moves it: to a depth, and saying so. */
function scrollTo(host: HTMLElement, depth: number): void {
  scrollerOf(host).scrollTop = depth;
  scrollerOf(host).dispatchEvent(new dom.Event("scroll") as unknown as Event);
}
const openTechnical = async (host: HTMLElement) => {
  const part = [...panel(host)!.querySelectorAll("details")].find((one) => words(one.querySelector("summary")) === "Technical details")!;
  part.open = true;
  await eventually(() => part.querySelector("dl") !== null, 2_000, "the technical part");
  return part;
};

/** Sizes, which a page with no stylesheet has none of, until what is answered is called: each is then as it was, or gone where there was none. */
function laidOut(sizes: Record<string, PropertyDescriptor>): () => void {
  const proto = (dom.window as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
  const before = Object.keys(sizes).map((key) => [key, Object.getOwnPropertyDescriptor(proto, key)] as const);
  for (const [key, size] of Object.entries(sizes)) Object.defineProperty(proto, key, { configurable: true, ...size });
  return () => {
    for (const [key, was] of before) {
      if (was) Object.defineProperty(proto, key, was);
      else delete (proto as Record<string, unknown>)[key];
    }
  };
}

test("Work's tab bar brings its own selected tab into view: on a phone it otherwise sits past the edge, cut off", async () => {
  daemon(ALL);
  phone();
  const isBar = (el: HTMLElement) => el.classList?.contains("overflow-x-auto") === true;
  const isTab = (el: HTMLElement) => el.getAttribute?.("aria-current") === "page";
  const across = (left: number, width: number) => ({ left, right: left + width, width, top: 0, bottom: 0, height: 0, x: left, y: 0, toJSON: () => "" }) as DOMRect;
  // A narrow bar, four tabs wider than it is, the selected one past its edge, as a phone shows Work's own.
  const giveBack = laidOut({
    clientWidth: { get(this: HTMLElement) { return isBar(this) ? 190 : 0; } },
    scrollWidth: { get(this: HTMLElement) { return isBar(this) ? 560 : 0; } },
    getBoundingClientRect: { value(this: HTMLElement) { return isTab(this) ? across(420, 140) : isBar(this) ? across(0, 190) : across(0, 0); } },
  });
  try {
    await renderPage("/jobs", async (host) => {
      const bar = () => host.querySelector('main a[href="/dashboard/jobs"]')?.parentElement as HTMLElement | undefined;
      await eventually(() => bar() !== undefined, 3_000, "Work's tabs");
      // Centered in the bar: the tab's middle (420 + 70) less half the bar's own width (190 / 2), from nothing scrolled yet.
      await eventually(() => bar()!.scrollLeft === 395, 2_000, "it scrolled there");
    });
  } finally {
    giveBack();
    desktop();
  }
});

test("it is Work's last tab, after Automations and Missions, and the menu marks Work while it is open, the list and one of them alike", async () => {
  daemon(ALL);
  const seen: { tabs: string[]; current: string[] }[] = [];
  for (const path of ["/jobs", "/jobs/job_links"]) {
    await renderPage(path, async (host) => {
      await eventually(() => host.querySelector('main a[href="/dashboard/automations"]') !== null, 2_000, "Work's tabs");
      seen.push({
        // A tab's name, without the count of what waits that the first one carries after it.
        tabs: [...host.querySelectorAll("main a")].filter((a) => /\/dashboard\/(work|automations|missions|jobs|schedule|webhooks)$/.test(a.getAttribute("href") ?? "")).map((a) => a.querySelector("span")?.textContent?.trim() ?? ""),
        // The item's name, without the count of what waits there.
        current: [...host.querySelectorAll('nav[aria-label="Menu"] a[aria-current="page"]')].map((a) => a.querySelector("span")?.textContent?.trim() ?? ""),
      });
    });
  }
  expect(seen).toEqual(["", ""].map(() => ({ tabs: ["Overview", "Automations", "Missions", "Helpers"], current: ["Work"] })));
});

describe("the list", () => {
  test("has what is at work first, then the newest: who handed what to whom, its title, what came of it, and how it stands where that is not simply done", async () => {
    daemon([LINKS, REVIEW, BACKUP, CARD]);
    let seen: string[] = [];
    let parts: string[] = [];
    let faces: (string | undefined)[] = [];
    await renderPage("/jobs", async (host) => {
      await listDrawn(host, 4);
      seen = rows(host).map((one) => [...one.children].filter((part) => part.getAttribute("aria-hidden") !== "true").map(words).join(""));
      parts = [...host.querySelectorAll("main section[aria-label] > h2")].map(words);
      faces = rows(host).map((one) => one.querySelector<HTMLElement>("[data-face]")?.dataset.face);
    });
    expect(seen).toEqual([
      expect.stringMatching(/^Nix asked Nouva6 min agoReview of the sign-in changeThe first half reads well\.Running$/),
      expect.stringMatching(/^Nix started a helper.+The card at the sign-inThe order is ready\. Paying is yours to do\.Needs you$/),
      expect.stringMatching(/^Nouva ran a command.+Nightly backupStopped with an error \(exit code 1\)\.Failed$/),
      expect.stringMatching(/^Nix started a helper.+Broken links in the docs3 broken links, all on one page\.$/),
    ]);
    expect(parts[0]).toBe("Now");
    expect(faces).toEqual(["nouva", "nix", "command", "nix"]);
  });

  test("a tab narrows it, says how many it holds, and is in the address; so does the agent it is asked for", async () => {
    daemon(ALL, { "/jobs?agent=nix": ok({ jobs: [REVIEW, CARD, LINKS] }) });
    await renderPage("/jobs", async (host, app) => {
      await listDrawn(host, 4);
      expect(["All", "Running", "Needs a look"].map((name) => words(tab(host, name)))).toEqual(["All4", "Running1", "Needs a look2"]);
      tab(host, "Needs a look").click();
      await listDrawn(host, 2);
      expect([listed(host), app.search()]).toEqual([["job_card", "job_backup"], { tab: "look" }]);

      const agents = dropdown(host, "Agent");
      await agents.pick("Nix");
      await listDrawn(host, 1);
      expect([listed(host), app.search()]).toEqual([["job_card"], { tab: "look", agent: "nix" }]);
      // Each tab counts the agent's own.
      expect(words(tab(host, "All"))).toBe("All3");
      tab(host, "All").click();
      await listDrawn(host, 3);
      expect(app.search()).toEqual({ agent: "nix" });
    });
  });

  test("a link with a tab and an agent opens on what it counted", async () => {
    daemon(ALL, { "/jobs?agent=nix": ok({ jobs: [REVIEW, CARD, LINKS] }) });
    await renderPage("/jobs?tab=running&agent=nix", async (host) => {
      await listDrawn(host, 1);
      expect([listed(host), openOne(host), tab(host, "Running").getAttribute("aria-selected")]).toEqual([["job_review"], "job_review", "true"]);
    });
  });

  test("a word typed leaves what has it, and says when nothing does", async () => {
    daemon(ALL);
    await renderPage("/jobs", async (host) => {
      await listDrawn(host, 4);
      const search = host.querySelector<HTMLInputElement>('input[aria-label="Search helpers"]')!;
      type(search, "broken");
      await listDrawn(host, 1);
      expect([listed(host), openOne(host)]).toEqual([["job_links"], "job_links"]);
      type(search, "zebra");
      await eventually(() => words(host.querySelector("main")).includes("Nothing here matches."), 2_000, "nothing matches");
      expect(panel(host)).toBeNull();
    });
  });

  test("with nothing in it says why: nothing yet, or nothing under this tab; and how long they are kept is said under one that has some", async () => {
    daemon([]);
    let empty = "";
    await renderPage("/jobs", async (host) => {
      await eventually(() => words(host.querySelector("main")).includes("Nothing has run in the background yet"), 2_000, "the empty page");
      tab(host, "Running").click();
      await eventually(() => words(host.querySelector("main")).includes("Nothing is running."), 2_000, "the empty tab");
      empty = words(host.querySelector("main"));
    });
    expect(empty).not.toContain("Kept for");
    daemon([LINKS]);
    await renderPage("/jobs", async (host) => {
      await eventually(() => words(host.querySelector("main")).includes("Kept for 14 days."), 2_000, "how long they are kept");
    });
  });
});

describe("beside the list, where there is room", () => {
  const ended = (minutesAgo: number) => ({ ...REVIEW, status: "succeeded", processAlive: null, endedAt: NOW - minutesAgo * MINUTE, report: report({ agentId: "nouva", summary: "It is ready to merge." }) });

  test("the newest that ended is open by itself, and stays what is read when another ends after it", async () => {
    daemon(ALL);
    await renderPage("/jobs", async (host, app) => {
      await listDrawn(host, 4);
      await eventually(() => words(panel(host)).includes("Paying is yours to do."), 2_000, "the newest that ended");
      expect([openOne(host), marked(host), app.location()]).toEqual(["job_card", ["job_card"], "/jobs"]);
      daemon([ended(1), CARD, BACKUP, LINKS]);
      await app.queryClient.invalidateQueries({ queryKey: ["jobs"] });
      await eventually(() => words(row(host, "job_review")).includes("It is ready to merge."), 3_000, "the other ended");
      expect([listed(host)[0], openOne(host)]).toEqual(["job_review", "job_card"]);
      // Lit where it moved to, and no other is.
      expect(rows(host).filter((one) => one.querySelector(".animate-lit")).map((one) => one.dataset.job)).toEqual(["job_review"]);
    });
  });

  test("where none has ended the first at work is, and it stays open through its end, down the list with it", async () => {
    daemon([REVIEW]);
    await renderPage("/jobs", async (host, app) => {
      await eventually(() => words(panel(host)).includes("So far"), 3_000, "the one at work");
      expect(openOne(host)).toBe("job_review");
      daemon([ended(3), CARD]);
      await app.queryClient.invalidateQueries({ queryKey: ["jobs"] });
      await eventually(() => listed(host).join() === "job_card,job_review", 3_000, "it moved under what ended after it");
      await eventually(() => words(panel(host)).includes("It is ready to merge."), 2_000, "what came of it");
      expect(openOne(host)).toBe("job_review");
    });
  });

  test("a row takes the open one's place at an address of its own, the list left at its depth; Back leads out of Helpers", async () => {
    daemon(ALL);
    await renderPage("/work", async (host, app) => {
      const link = () => [...host.querySelectorAll<HTMLAnchorElement>("main a")].find((one) => one.getAttribute("href") === "/dashboard/jobs");
      await eventually(() => link() !== undefined, 3_000, "Work's tabs");
      link()!.click();
      await listDrawn(host, 4);
      scrollTo(host, 480);
      for (const id of ["job_backup", "job_links"]) {
        row(host, id).click();
        await eventually(() => openOne(host) === id && app.location() === `/jobs/${id}`, 2_000, id);
        expect([scrollerOf(host).scrollTop, marked(host)]).toEqual([480, [id]]);
        expect(rows(host)).toHaveLength(4);
      }
      app.back();
      await eventually(() => app.location() === "/work", 3_000, "out of Helpers");
    });
  });

  test("one opened by its address keeps the tab and the agent of the list beside it", async () => {
    daemon(ALL);
    await renderPage("/jobs/job_backup?tab=look", async (host, app) => {
      await listDrawn(host, 2);
      expect(openOne(host)).toBe("job_backup");
      row(host, "job_card").click();
      await eventually(() => openOne(host) === "job_card", 2_000, "the other");
      expect([app.location(), app.search()]).toEqual(["/jobs/job_card", { tab: "look" }]);
      // Another tab narrows the list alone: what is read stays, at its own address.
      tab(host, "All").click();
      await listDrawn(host, 4);
      expect([app.location(), app.search(), openOne(host)]).toEqual(["/jobs/job_card", {}, "job_card"]);
    });
  });
});

describe("on a phone", () => {
  test("the list stands alone, a row opens a page of its own, and the way back is the list at the depth it was left", async () => {
    phone();
    daemon(ALL);
    await renderPage("/jobs", async (host, app) => {
      await listDrawn(host, 4);
      expect([panel(host), marked(host)]).toEqual([null, []]);
      const back = async (go: () => void) => {
        scrollTo(host, 300);
        row(host, "job_links").click();
        await eventually(() => openOne(host) === "job_links", 2_000, "its page");
        // It is the page: its name is the heading, it starts at its top, and neither the list nor Work's tabs are over it.
        expect([words(panel(host)!.querySelector("h1")), rows(host).length, scrollerOf(host).scrollTop, host.querySelector("[data-alone]") !== null]).toEqual(["Broken links in the docs", 0, 0, true]);
        go();
        await eventually(() => app.location() === "/jobs" && rows(host).length === 4 && scrollerOf(host).scrollTop === 300, 3_000, "the list where it was left");
      };
      await back(() => press(panel(host)!, "Helpers"));
      await back(() => app.back());
    });
  });

  test("one opened by its address has the way to the list too, with the tab it was linked under", async () => {
    phone();
    daemon(ALL);
    await renderPage("/jobs/job_card?tab=look", async (host, app) => {
      await eventually(() => panel(host) !== null, 2_000, "its page");
      press(panel(host)!, "Helpers");
      await listDrawn(host, 2);
      expect([app.location(), app.search()]).toEqual(["/jobs", { tab: "look" }]);
    });
  });
});

describe("one of them open", () => {
  const steps: JobStep[] = [
    { seq: 1, at: NOW - 20 * MINUTE, kind: "tool", text: "read docs/index.md", callId: "a", name: "read" },
    { seq: 2, at: NOW - 20 * MINUTE + 3_000, kind: "tool_done", text: "read ok", callId: "a", name: "read", outcome: "ok" },
    { seq: 3, at: NOW - 19 * MINUTE, kind: "tool", text: "write report/index.html", callId: "b", name: "write" },
    { seq: 4, at: NOW - 19 * MINUTE + 1_000, kind: "tool_done", text: "write ok", callId: "b", name: "write", outcome: "ok", page: "/artifacts/nix/report/index.html" },
  ];

  test("says what came of it, then what it was given, then how it went; a step opens to its lines and to the page it made", async () => {
    const whole = { ...LINKS, report: report({ summary: "Let me look.\n\n# Links\n\n3 broken links.", conclusion: "# Links\n\n3 broken links.", files: ["report/index.html"] }) };
    daemon(ALL, { "/jobs/job_links": ok({ job: whole, steps }) });
    await renderPage("/jobs/job_links", async (host) => {
      await eventually(() => panel(host)?.querySelector("ol") != null, 2_000, "how it went");
      const open = panel(host)!;
      expect([...open.querySelectorAll("section > h3, details > summary")].map(words).filter((said) => !said.endsWith("s"))).toEqual(["What came of it", "What it was given", "How it went"]);
      expect(words(open.querySelector("[data-answer]"))).toContain("3 broken links.");
      expect(words(open.querySelector("[data-answer]"))).not.toContain("Let me look");
      for (const part of ["Check every link.", "What it was told", "They are in /srv/docs.", "What to hand back", "A list."]) expect(words(open)).toContain(part);
      expect([...open.querySelectorAll("ol summary")].map(words)).toEqual(["Read index.md3s", "Wrote index.html1s"]);
      const made = open.querySelectorAll("ol details")[1]!;
      expect(words(made.querySelector("pre"))).toBe("write report/index.html");
      expect(made.querySelector("a")?.getAttribute("href")).toStartWith("/dashboard/artifacts/nix/report");
    });
  });

  test("what is technical is folded at its foot, and nothing of it is asked for before it is opened: its id, its folder, its files, the whole log", async () => {
    const whole = { ...LINKS, report: report({ summary: "3 broken links.", files: ["report/index.html"] }) };
    daemon(ALL, { "/jobs/job_links": ok({ job: whole, steps, turnId: "turn_links" }), "/jobs/job_links/log": ok({ id: "job_links", job: whole, log: "10:48 read docs/index.md\n10:49 write report/index.html" }), "/turns/turn_links": ok({ turn: { id: "turn_links", agentId: "nix", status: "done", prompt: "Check every link.", reply: "", startedAt: NOW }, calls: [], steps: [] }) });
    await renderPage("/jobs/job_links", async (host) => {
      await eventually(() => panel(host)?.querySelector("ol") != null, 2_000, "how it went");
      const before = panel(host)!.textContent ?? "";
      for (const inside of ["job_links", "/srv/work", "Telegram"]) expect(before).not.toContain(inside);
      const technical = await openTechnical(host);
      expect(words(technical.querySelector("dl"))).toMatch(/^Jobjob_linksReports toTelegram, .+Folder\/srv\/workFiles it wrotereport\/index\.htmlFull logOpen the whole log$/);
      press(technical, "Open the whole log");
      await eventually(() => words(technical).includes("10:49 write report/index.html"), 2_000, "the log");
      // It is longer than what is shown: the rest is a file to keep.
      const file = [...technical.querySelectorAll("a")].find((one) => words(one).startsWith("Download all of it"))!;
      expect([file.getAttribute("href"), file.hasAttribute("download")]).toEqual(["/api/control/jobs/job_links/log?download=1", true]);
    });
  });

  test("a long way to the end opens on its last steps, the ones before them a press away", async () => {
    const many = Array.from({ length: 16 }, (_, n): JobStep[] => {
      const [name, text] = n % 2 === 0 ? ["exec", `exec step ${n}`] : ["read", `read page-${n}.md`];
      return [{ seq: n * 2 + 1, at: NOW - 20 * MINUTE + n * 1_000, kind: "tool", text, callId: `c${n}`, name }, { seq: n * 2 + 2, at: NOW - 20 * MINUTE + n * 1_000 + 500, kind: "tool_done", text: `${name} ok`, callId: `c${n}`, name, outcome: "ok" }];
    }).flat();
    daemon(ALL, { "/jobs/job_links": ok({ job: LINKS, steps: many }) });
    await renderPage("/jobs/job_links", async (host) => {
      const shown = () => panel(host)?.querySelectorAll("ol > li").length ?? 0;
      await eventually(() => shown() > 0, 2_000, "how it went");
      expect([shown(), words(panel(host)!.querySelector("ol > li:last-child summary"))]).toEqual([10, "Read page-15.mdunder 1s"]);
      press(panel(host)!, "Show the 6 steps before these");
      await eventually(() => shown() === 16, 2_000, "all of them");
    });
  });

  test("it is stopped at one press, which the daemon is told and the page says", async () => {
    daemon(ALL);
    let posted: string[] = [];
    await renderPage("/jobs/job_review", async (host) => {
      await eventually(() => buttons(host).includes("Stop it"), 2_000, "the button");
      const record = recordPosts({ "/jobs/job_review/kill": ok({ ok: true, id: "job_review" }) });
      daemon([{ ...REVIEW, status: "killed", processAlive: null, endedAt: NOW, stoppedBy: "you" }, CARD, BACKUP, LINKS]);
      try {
        press(host, "Stop it");
        await eventually(() => words(panel(host)).includes("Stopped by you"), 3_000, "stopped, on its page");
      } finally {
        record.restore();
      }
      posted = record.posts.map((post) => post.path);
      expect(dom.document.body.textContent).toContain("Stopped");
      expect(words(panel(host))).toContain("What it had written so far is kept.");
      expect(buttons(host)).not.toContain("Stop it");
    });
    expect(posted).toEqual(["/jobs/job_review/kill"]);
  });

  test("one that waits for a person is answered: at work, its own question here and no other; ended, by a message to its agent about it", async () => {
    const asks = (id: string, about: string): ApprovalRequest => ({ id, agentId: "nix", gatewayId: TELEGRAM.gatewayId, chatId: TELEGRAM.chatId, tool: "exec", reason: `a background task (${about}: "x") wants to run this`, params: { command: `echo ${id}` }, createdAt: NOW }) as unknown as ApprovalRequest;
    const waiting = { ...REVIEW, needsYou: true, look: true };
    daemon([waiting, CARD], { "/approvals": ok({ pending: [asks("apr_1", "job_review"), asks("apr_2", "job_other")] }) });
    await renderPage("/jobs/job_review", async (host, app) => {
      await eventually(() => words(panel(host)).includes("echo apr_1"), 3_000, "its question");
      expect([words(panel(host)).includes("Waiting for your answer"), words(panel(host)).includes("echo apr_2")]).toEqual([true, false]);
      const record = recordPosts({ "/approvals/apr_1/allow-once": ok({ ok: true, id: "apr_1", decision: "allow-once" }) });
      try {
        [...panel(host)!.querySelectorAll("button")].find((one) => words(one).startsWith("Allow"))!.click();
        await eventually(() => record.posts.length > 0, 2_000, "the answer");
      } finally {
        record.restore();
      }
      expect(record.posts.map((post) => post.path)).toEqual(["/approvals/apr_1/allow-once"]);

      row(host, "job_card").click();
      await eventually(() => buttons(host).includes("Answer Nix"), 2_000, "the other");
      press(host, "Answer Nix");
      await eventually(() => boxIn(card()) !== null, 3_000, "the chat over the page");
      expect(card()!.getAttribute("aria-label")).toBe("Chat with Nix");
      await eventually(() => (boxIn(card()) as HTMLTextAreaElement).value !== "", 2_000, "the message begun");
      expect([(boxIn(card()) as HTMLTextAreaElement).value, app.location()]).toEqual(['About "The card at the sign-in": ', "/jobs/job_card"]);
    });
  });

  test("the answer sent from its page: that it needs one goes from the row and the page at once, not at the next look", async () => {
    daemon([CARD, LINKS], { "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
    await renderPage("/jobs/job_card", async (host) => {
      await eventually(() => buttons(host).includes("Answer Nix"), 3_000, "the answer it waits for");
      expect(words(row(host, "job_card"))).toEndWith("Needs you");
      press(host, "Answer Nix");
      await eventually(() => boxIn(card())?.value !== undefined && boxIn(card())!.value !== "", 3_000, "the message begun");
      // From the send on the daemon says it was answered.
      const { needsYou: _needs, look: _look, ...answered } = CARD;
      daemon([answered, LINKS], { "/chat/send": ok({ messageId: "msg_1", text: "paid", sessionId: "ses_nix:web:dashboard:usr_1", agentId: "nix", chatId: "usr_1" }) });
      type(boxIn(card())!, 'About "The card at the sign-in": paid');
      await eventually(() => sendIn(card())?.disabled === false, 2_000, "the send button");
      sendIn(card())!.click();
      await eventually(() => !words(row(host, "job_card")).includes("Needs you"), 2_000, "the row without it");
      await eventually(() => !buttons(host).includes("Answer Nix"), 2_000, "the page without it");
    });
  });

  test("its card fades where there is more under it, only beside the list: on a phone the page itself scrolls", async () => {
    for (const width of [desktop, phone] as const) {
      width();
      daemon([LINKS]);
      const watched: ((seen: { isIntersecting: boolean }[]) => void)[] = [];
      const globals = borrowedGlobals();
      globals.borrow({ IntersectionObserver: class { constructor(fire: (seen: { isIntersecting: boolean }[]) => void) { watched.push(fire); } observe() {} disconnect() {} } });
      try {
        await renderPage("/jobs/job_links", async (host) => {
          await eventually(() => words(panel(host)).includes("Broken links"), 3_000, "it opened");
          for (const fire of watched) fire([{ isIntersecting: false }]);
          if (width === phone) {
            expect(panel(host)!.querySelector("[data-more-below]")).toBeNull();
            return;
          }
          await eventually(() => panel(host)!.querySelector("[data-more-below]") !== null, 2_000, "the fade, once told there is more");
          for (const fire of watched) fire([{ isIntersecting: true }]);
          await eventually(() => panel(host)!.querySelector("[data-more-below]") === null, 2_000, "gone once at its end");
        });
      } finally {
        globals.giveBack();
      }
    }
  });

  test("answered from the one that opened by itself, its address says which it is: the agent is told what is on the page", async () => {
    daemon([CARD, LINKS]);
    await renderPage("/jobs", async (host, app) => {
      await eventually(() => buttons(host).includes("Answer Nix"), 3_000, "the first one open");
      expect(app.location()).toBe("/jobs");
      press(host, "Answer Nix");
      await eventually(() => app.location() === "/jobs/job_card", 2_000, "its own address");
      expect(rows(host)).toHaveLength(2);
    });
  });

  test("an account that only looks is offered nothing to press that changes something", async () => {
    daemon([{ ...REVIEW, needsYou: true }, CARD], AS_VIEWER);
    await renderPage("/jobs/job_review", async (host) => {
      await eventually(() => words(panel(host)).includes("Waiting for your answer"), 3_000, "the first one open");
      expect(buttons(panel(host)!)).toEqual([]);
      row(host, "job_card").click();
      await eventually(() => words(panel(host)).includes("Half done"), 2_000, "the other");
      expect(buttons(panel(host)!)).toEqual([]);
      expect(words(panel(host))).toContain("Open the chat");
    });
  });

  test("what a coding app started by itself is said as its own: nothing to stop and no log; once it ended, that it did", async () => {
    const left = job({ id: "cli:nix:4242", command: "bun run dev", cli: "Claude Code", cwd: "", status: "running", processAlive: true, endedAt: null });
    daemon([left]);
    await renderPage("/jobs", async (host, app) => {
      await eventually(() => words(panel(host)).includes("Claude Code started it by itself, and keeps what it writes."), 3_000, "it open");
      expect(words(row(host, left.id))).toContain("Nix is running a command in Claude Code");
      expect(buttons(host)).not.toContain("Stop it");
      expect(words((await openTechnical(host)).querySelector("dl"))).not.toContain("log");
      row(host, left.id).click();
      await eventually(() => app.location().startsWith("/jobs/cli"), 2_000, "its address");
      daemon([LINKS], { "/jobs/cli%3Anix%3A4242": { status: 404, body: { error: "no such job", id: left.id } } });
      await app.queryClient.invalidateQueries({ queryKey: ["jobs"] });
      await eventually(() => words(panel(host)).startsWith("It has ended"), 3_000, "that it ended");
      await eventually(() => listed(host).join() === "job_links", 2_000, "its row gone");
    });
  });

  test("one that is not there says so beside the list, and on a phone with the way back to it", async () => {
    for (const width of [desktop, phone]) {
      width();
      daemon(ALL, { "/jobs/job_gone": { status: 404, body: { error: "no such job", id: "job_gone" } } });
      await renderPage("/jobs/job_gone", async (host) => {
        await eventually(() => words(panel(host)).includes("It is not here any more"), 3_000, "that it is gone");
        expect([rows(host).length, buttons(panel(host)!)]).toEqual(width === phone ? [0, ["Helpers"]] : [4, []]);
      });
    }
  });

  test("one a restart cut off leads to the one that was started again", async () => {
    const cut = job({ id: "job_cut", kind: "helper", brief: { goal: "Check every link." }, title: "Links, cut off", status: "interrupted", startedAgain: "job_links" });
    daemon([cut, LINKS]);
    await renderPage("/jobs/job_cut", async (host, app) => {
      const next = () => [...(panel(host)?.querySelectorAll("a") ?? [])].find((one) => words(one) === "Open the new one");
      await eventually(() => next() !== undefined, 2_000, "the way to it");
      next()!.click();
      await eventually(() => app.location() === "/jobs/job_links" && openOne(host) === "job_links", 2_000, "the new one");
    });
  });
});

test("Logs: each row of its Helpers opens that one's page here", async () => {
  daemon([REVIEW, BACKUP]);
  let html = "";
  await renderPage("/logs", async (host: HTMLElement, _app: MountedApp) => {
    [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Helpers")!.click();
    await eventually(() => host.innerHTML.includes('href="/dashboard/jobs/job_backup"'), 2_000, "the job rows");
    html = host.innerHTML;
  });
  expect(html).toContain('href="/dashboard/jobs/job_review"');
});
