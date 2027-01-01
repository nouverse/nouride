/**
 * A mission's page and its Follow-up, pressed and typed into: whose mission it is, what waits on top, an answer kept
 * under its question and a note apart from it, what goes with a note, and the tab a person reads left alone. Each case
 * is something the page got wrong when questions, answers and notes were three cards, or could get wrong as one.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, buttons, dom, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const PAGE = "/missions/msn_1";
const T = 1_760_000_000_000;
const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
type Over = Record<string, unknown>;
/** The page's record with the mission changed, as one body: what the server answers next. */
const record = (mission: Over = {}, more: Over = {}) => ({ [PAGE]: ok({ ...shown, mission: { ...shown.mission, ...mission }, ...more }) });
const QUESTION = { question: "Turn it on in the shop?\n\nAll its tests **pass**.", options: ["Turn it on", "Wait"], at: T + 5, asked: "meanwhile" };
const COMMAND = { id: "apr_1", agentId: "nouva", chatId: "msn_1", tool: "claude-code:Bash", params: { command: "systemctl restart shop", description: "Restart the shop" }, preview: { kind: "command", command: "systemctl restart shop", clipped: false }, grantable: true, reason: "Claude Code asks to run this command", requestedAt: T, timeoutMs: 86_400_000 };
const WAITS = { status: "waiting", seen: "needs_you" };

const one = <E extends HTMLElement = HTMLElement>(host: ParentNode, selector: string) => host.querySelector<E>(selector);
const all = (host: ParentNode, selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const text = (host: ParentNode, selector: string) => one(host, selector)?.textContent ?? "";
/** The part on the screen, by its tab's word. */
const reading = (host: HTMLElement) => all(host, '[role="tab"][aria-selected="true"]').map((tab) => (tab.textContent ?? "").replace(/\d.*$/, ""))[0];
const tab = (host: HTMLElement, name: string) => all(host, '[role="tab"]').find((at) => at.textContent?.startsWith(name))!;
const entries = (host: HTMLElement) => all(host, "[data-history] > li").map((li) => li.dataset.entry);
const drawn = (host: HTMLElement) => eventually(() => one(host, "main h1") !== null && one(host, '[role="tab"]') !== null, 3_000, "the page");
/** The server's next answer, read by the page as its own refresh would. */
const refreshed = (app: MountedApp, next: ReturnType<typeof record>) => {
  answer(next);
  return app.queryClient.invalidateQueries({ queryKey: ["missions"] });
};
const occurrences = (whole: string, words: string) => whole.split(words).length - 1;

describe("whose mission it is", () => {
  test("its agent's face and name are at its head in every state, a draft's too, and lead to the agent", async () => {
    const states: Record<string, Over> = {
      working: {},
      queued: { status: "queued" },
      question: { ...WAITS, waitKind: "input", answers: [QUESTION] },
      paused: { ...WAITS, waitKind: "paused", pausedBy: "Rina" },
      done: { status: "done", seen: "done", endedAt: T, report: "Done." },
      failed: { status: "failed", seen: "ended", endedAt: T, reason: "no way" },
      draft: { ...WAITS, waitKind: "accept", startedAt: null },
    };
    const seen: Record<string, unknown> = {};
    for (const [state, over] of Object.entries(states)) {
      answer(record(over));
      await renderPage(PAGE, async (host) => {
        await eventually(() => one(host, "main header canvas") !== null, 3_000, `${state}: the face`);
        seen[state] = [text(host, "[data-whose]"), one(host, "[data-whose]")?.getAttribute("href")?.replace(/^.*(?=\/agents)/, "")];
      });
    }
    expect(seen).toEqual(Object.fromEntries(Object.keys(states).map((state) => [state, ["Nouva", "/agents/nouva"]])));
  });

  test("one whose agent was deleted opens: its id, the cat that wonders, and no link to an agent that is not there", async () => {
    answer(record({ agentId: "nemo", status: "done", seen: "done", endedAt: T, answers: [{ ...QUESTION, answer: "B) Wait", answeredAt: T + 9, by: "Rina", read: 1 }] }));
    const seen = { whose: "", link: true, cat: "", row: "", history: "" };
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      seen.whose = text(host, "[data-whose]");
      seen.link = one(host, "a[data-whose]") !== null;
      seen.cat = one<HTMLImageElement>(host, "main header img")?.getAttribute("src") ?? "";
      seen.row = one(host, "[data-history] [data-no-face]")?.dataset.noFace ?? "";
      seen.history = text(host, "[data-history]");
    });
    expect(seen).toMatchObject({ whose: "nemo", link: false, row: "gone" });
    expect(seen.cat).toContain("confused");
    expect(seen.history).toContain("nemo asked");
  });

  test("on a phone what it is to do and its model leave its head for Details, so that a question is on the screen without a scroll", async () => {
    const goal = "The product is in the shop, and one test purchase was refunded.";
    const seen: Record<string, unknown> = {};
    for (const width of [1280, 390]) {
      dom.happyDOM.setViewport({ width, height: 844 });
      answer(record({ title: "The shop", goal, worksOn: { model: "strong-model", stronger: true } }));
      await renderPage(`${PAGE}?tab=details`, async (host) => {
        await drawn(host);
        const has = (selector: string) => [text(host, selector).includes(goal), text(host, selector).includes("strong-model")];
        seen[width] = { head: has("main header"), details: has("[data-details]") };
      });
    }
    expect(seen).toEqual({ 1280: { head: [true, true], details: [false, false] }, 390: { head: [false, false], details: [true, true] } });
  });
});

describe("what waits is on top of Follow-up", () => {
  test("opened with a question it opens there, counted, under its agent's face, and not in the list a second time", async () => {
    answer(record({ answers: [{ question: "Which text?", at: T, asked: "wait", answer: "The short one", answeredAt: T + 1, by: "Gading", mine: true, read: 1 }, QUESTION] }));
    const seen = { tab: "", count: "", ask: "", bold: "", options: [] as string[], face: false, history: "" };
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      await eventually(() => one(host, "[data-ask] canvas") !== null, 3_000, "its card");
      seen.tab = reading(host) ?? "";
      seen.count = tab(host, "Follow-up").textContent ?? "";
      seen.ask = text(host, "[data-ask]");
      seen.bold = text(host, "[data-ask] strong");
      seen.options = all(host, "[data-ask] [aria-pressed]").map((option) => option.textContent ?? "");
      seen.face = one(host, "[data-ask] img") === null;
      seen.history = text(host, "[data-history]");
    });
    expect(seen.tab).toBe("Follow-up");
    expect(seen.count).toBe("Follow-up1waits for you");
    expect(seen.ask).toContain("Nouva asks");
    expect(seen.ask).toContain("Turn it on in the shop?");
    // What it said after the question, with its Markdown, and what it offers as buttons, said once.
    expect(seen.bold).toBe("pass");
    expect(seen.options).toEqual(["ATurn it on", "BWait"]);
    expect(seen.face).toBe(true);
    expect(seen.history).toContain("Which text?");
    expect(seen.history).not.toContain("Turn it on in the shop?");
  });

  test("an option and words of one's own are one answer, for that question; it is then at the top of the list, and nothing waits", async () => {
    answer(record({ answers: [QUESTION] }));
    let sent: unknown[] = [];
    const seen = { before: [] as unknown[], picked: [] as unknown[], after: "", top: "", lit: false, waits: true, count: "" };
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      const go = () => all(host, "[data-ask] button").find((button) => button.textContent?.trim() === "Answer") as HTMLButtonElement;
      const [first, second] = all(host, "[data-ask] [aria-pressed]") as [HTMLElement, HTMLElement];
      seen.before = [go().disabled];
      second.click();
      await eventually(() => second.getAttribute("aria-pressed") === "true", 2_000, "picked");
      first.click();
      await eventually(() => first.getAttribute("aria-pressed") === "true", 2_000, "the other picked");
      seen.picked = [second.getAttribute("aria-pressed"), go().disabled];
      type(one<HTMLTextAreaElement>(host, "[data-ask] textarea")!, "after ten, please");
      const posts = recordPosts({ [`${PAGE}/answer`]: ok({ mission: shown.mission, plain: "It reads this before its next step." }) });
      answer(record({ answers: [{ ...QUESTION, answer: "A) Turn it on. after ten, please", answeredAt: T + 60, by: "Gading", mine: true }] }));
      go().click();
      await eventually(() => one(host, "[data-ask]") === null && entries(host).length === 1, 3_000, "the answer in the list");
      posts.restore();
      sent = posts.posts;
      seen.top = text(host, "[data-history] > li");
      seen.lit = one(host, "[data-history] > li .animate-lit") !== null;
      seen.waits = one(host, "[data-ask]") !== null;
      seen.count = tab(host, "Follow-up").textContent ?? "";
      seen.after = reading(host) ?? "";
    });
    expect(seen.before).toEqual([true]);
    expect(seen.picked).toEqual(["false", false]);
    expect(sent).toEqual([{ path: `${PAGE}/answer`, body: { text: "A) Turn it on. after ten, please", question: QUESTION.at } }]);
    expect(seen.top).toContain("Nouva asked");
    expect(seen.top).toContain("You answered");
    expect(seen.top).toContain("Not read yet");
    expect(seen).toMatchObject({ lit: true, waits: false, count: "Follow-up", after: "Follow-up" });
  });

  test("an approval is there under its agent's face with every answer it takes, and joins the list with what was answered", async () => {
    answer(record({}, { parked: [COMMAND] }));
    const seen = { badge: "", card: "", labels: [] as string[], after: "" };
    let sent: unknown[] = [];
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      await eventually(() => one(host, '[data-ask="yes"] canvas') !== null, 3_000, "its card");
      seen.badge = text(host, "main header");
      seen.card = text(host, "[data-ask]");
      seen.labels = all(host, "[data-ask] button").map((button) => button.textContent?.trim() ?? "");
      const posts = recordPosts({ "/approvals/apr_1/allow-once": ok({ ok: true }) });
      answer(record({}, { settled: [{ id: "apr_1", tool: "claude-code:Bash", about: "systemctl restart shop", kind: "command", reason: COMMAND.reason, askedAt: T, at: T + 9, answer: "once", by: "Gading", mine: true }] }));
      press(one(host, "[data-ask]")!, "Allow once");
      await eventually(() => one(host, "[data-ask]") === null && entries(host).includes("yes"), 3_000, "the answer in the list");
      posts.restore();
      sent = posts.posts;
      seen.after = text(host, '[data-entry="yes"]');
    });
    expect(seen.badge).toContain("Working · needs a yes");
    expect(seen.card).toContain("Nouva wants to run a command");
    expect(seen.card).toContain("Restart the shop");
    expect(seen.card).toContain("systemctl restart shop");
    expect(seen.card).not.toContain("Claude Code asks");
    expect(seen.labels).toEqual(["Deny", "Always allow", "Allow once"]);
    expect(sent).toMatchObject([{ path: "/approvals/apr_1/allow-once" }]);
    expect(seen.after).toContain("Nouva wanted to run a command");
    expect(seen.after).toContain("systemctl restart shop");
    expect(seen.after).toContain("You answered");
    expect(seen.after).toContain("Allowed once");
  });

  test("a connector it wants is said in a sentence, with the command under it, which alone names the script it runs; answered, the sentence stays", async () => {
    const command = "nouride mcp add --name crm --command python3 --arg /srv/crm/serve.py --agent nouva";
    const wants = { tool: "nouride", hardlineClass: "admin-setting", reason: "nouva asks to add the connector `crm` for itself. It runs the program `python3` on this machine" };
    answer(record({}, { parked: [{ ...COMMAND, ...wants, params: { args: command.split(" ").slice(1) }, preview: { kind: "command", command, clipped: false }, grantable: false }] }));
    const seen = { card: "", command: "", row: "" };
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      await eventually(() => one(host, '[data-ask="yes"] pre') !== null, 3_000, "its command");
      [seen.card, seen.command] = [text(host, "[data-ask]"), text(host, "[data-ask] pre")];
      const posts = recordPosts({ "/approvals/apr_1/deny": ok({ ok: true }) });
      answer(record({}, { settled: [{ id: "apr_1", ...wants, about: command, kind: "command", askedAt: T, at: T + 9, answer: "no", by: "Gading", mine: true }] }));
      press(one(host, "[data-ask]")!, "Deny");
      await eventually(() => entries(host).includes("yes"), 3_000, "the answer in the list");
      posts.restore();
      seen.row = text(host, '[data-entry="yes"]');
    });
    expect(seen.command).toBe(command);
    for (const words of ["Nouva wants to run a command", "nouva asks to add the connector crm for itself.", "It runs the program python3 on this machine."]) expect(seen.card).toContain(words);
    for (const words of ["Nouva wanted to run a command", "nouva asks to add the connector crm for itself.", "Denied"]) expect(seen.row).toContain(words);
  });

  test("every other wait has the waiting cat where the page says what it does now, and is no card of its agent's", async () => {
    const seen: Record<string, unknown> = {};
    for (const [wait, over] of Object.entries({ paused: { pausedBy: "Rina" }, retry: { reason: "usage limit" }, limit: { reason: "its limit of 8 hours" }, stuck: { reason: "no step moved" }, unknown_outcome: { reason: "a call" }, accept: { report: "Done." } })) {
      answer(record({ ...WAITS, waitKind: wait, ...over }));
      await renderPage(PAGE, async (host) => {
        await drawn(host);
        const card = one(host, 'main [data-stands="waits"]');
        seen[wait] = [one<HTMLImageElement>(card!, "img")?.getAttribute("src")?.includes("waiting"), one(host, "[data-ask]") === null, reading(host)];
      });
    }
    expect(Object.values(seen)).toEqual(Object.keys(seen).map(() => [true, true, "Progress"]));
  });

  test("an approval just answered no longer says that nothing moves until it is", async () => {
    answer(record({ ...WAITS, waitKind: "approval", reason: "1 call" }));
    let said = "";
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      said = text(host, 'main [data-stands="waits"]');
    });
    expect(said).toBe("AnsweredWhat it waited for is answered. It goes on in a moment.");
  });
});

describe("the tab a person reads", () => {
  test("a question that comes while another tab is read never switches it: the tab counts it, and a line on Progress leads there", async () => {
    answer(record());
    const seen = { opened: "", stayed: "", strip: "", count: "", went: "", aimed: false };
    await renderPage(PAGE, async (host, app) => {
      await drawn(host);
      seen.opened = reading(host) ?? "";
      await refreshed(app, record({ answers: [QUESTION] }));
      await eventually(() => one(host, "[data-strip]") !== null, 3_000, "the line");
      seen.stayed = reading(host) ?? "";
      seen.strip = text(host, "[data-strip]");
      seen.count = text(host, '[role="tab"][id$="follow-up"]') || tab(host, "Follow-up").textContent!;
      one(host, "[data-strip]")!.click();
      await eventually(() => reading(host) === "Follow-up", 2_000, "Follow-up");
      seen.went = reading(host) ?? "";
      // With options to pick from, the card is what is brought into view: a keyboard over them would hide them.
      await eventually(() => document.activeElement !== document.body, 2_000, "something focused");
      seen.aimed = document.activeElement === one(host, "[data-ask]");
    });
    expect(seen.opened).toBe("Progress");
    expect(seen.stayed).toBe("Progress");
    expect(seen.strip).toBe("Nouva asked a question. Turn it on in the shop?Answer");
    expect(seen.count).toContain("1");
    expect(seen).toMatchObject({ went: "Follow-up", aimed: true });
  });

  test("it is in the address: a link to one wins over what the page would open, and Back is the page before it", async () => {
    answer(record({ answers: [QUESTION] }));
    const seen = { named: "", search: {} as Record<string, unknown>, back: "" };
    await renderPage(`${PAGE}?tab=details`, async (host, app) => {
      await drawn(host);
      seen.named = reading(host) ?? "";
      tab(host, "Progress").click();
      await eventually(() => app.search().tab === "progress", 2_000, "the address");
      seen.search = app.search();
      seen.back = reading(host) ?? "";
    });
    expect(seen).toEqual({ named: "Details", search: { tab: "progress" }, back: "Progress" });
  });

  test("its tabs are one stop of the keyboard, gone through with the arrow keys; each names the part it shows, and only that part is there", async () => {
    answer(record());
    const seen = { stops: [] as number[], went: [] as unknown[], tied: [] as unknown[], shown: [] as string[] };
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      const tabs = () => all(host, '[role="tab"]');
      const key = async (name: string, to: string) => {
        document.activeElement!.dispatchEvent(new (dom as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
        await eventually(() => reading(host) === to, 2_000, to);
        seen.went.push([to, (document.activeElement as HTMLElement).textContent]);
      };
      seen.stops = tabs().map((one) => one.tabIndex);
      tabs()[0]!.focus();
      await key("ArrowRight", "Follow-up");
      await key("ArrowRight", "Details");
      await key("ArrowRight", "Progress");
      await key("ArrowLeft", "Details");
      seen.tied = tabs().map((one) => host.querySelector(`#${one.getAttribute("aria-controls")}[role="tabpanel"]`)?.getAttribute("aria-labelledby") === one.id);
      seen.shown = all(host, '[role="tabpanel"]').filter((part) => !part.hidden).map((part) => part.id);
    });
    expect(seen.stops).toEqual([0, -1, -1]);
    expect(seen.went).toEqual([["Follow-up", "Follow-up"], ["Details", "Details"], ["Progress", "Progress"], ["Details", "Details"]]);
    expect(seen).toMatchObject({ tied: [true, true, true], shown: ["mission-details"] });
  });

  test("what is being written survives another tab and the page's own refresh; under another question it says which it was for", async () => {
    answer(record({ answers: [QUESTION] }));
    const seen = { back: [] as string[], refreshed: "", other: [] as unknown[] };
    await renderPage(PAGE, async (host, app) => {
      await drawn(host);
      const box = () => one<HTMLTextAreaElement>(host, "[data-ask] textarea")!;
      type(box(), "half an answ");
      press(host, "Tell Nouva something else");
      await eventually(() => one(host, '[data-tell="open"] textarea') !== null, 2_000, "the other box");
      type(one<HTMLTextAreaElement>(host, "[data-tell] textarea")!, "half a note");
      tab(host, "Details").click();
      await eventually(() => reading(host) === "Details", 2_000, "Details");
      tab(host, "Follow-up").click();
      await eventually(() => reading(host) === "Follow-up", 2_000, "back");
      seen.back = [box().value, one<HTMLTextAreaElement>(host, "[data-tell] textarea")!.value];
      await refreshed(app, record({ answers: [QUESTION], told: [{ id: "tel_9", by: "Rina", at: T, text: "hello" }] }));
      await eventually(() => entries(host).length === 1, 2_000, "the refresh");
      seen.refreshed = box().value;
      await refreshed(app, record({ answers: [{ ...QUESTION, answer: "A) Turn it on", answeredAt: T + 6, by: "Rina" }, { question: "Which price?", at: T + 90, asked: "meanwhile" }] }));
      await eventually(() => text(host, "[data-ask]").includes("Which price?"), 2_000, "another question");
      seen.other = [box().value, text(host, '[data-ask] [role="status"]')];
    });
    expect(seen.back).toEqual(["half an answ", "half a note"]);
    expect(seen.refreshed).toBe("half an answ");
    expect(seen.other).toEqual(["half an answ", "Written for the question before this one."]);
  });

  test("an answer refused, since another question was asked meanwhile, leaves what was written and says why", async () => {
    answer(record({ answers: [QUESTION] }));
    let kept = "";
    let technical: unknown[] = [];
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      type(one<HTMLTextAreaElement>(host, "[data-ask] textarea")!, "yes, go");
      const posts = recordPosts({ [`${PAGE}/answer`]: { status: 409, body: { error: "not the open question", plain: "It has asked something else since. Read that one first." } } });
      await enabled(host, "Answer");
      press(host, "Answer");
      await eventually(() => document.body.textContent?.includes("It has asked something else since") === true, 3_000, "why");
      posts.restore();
      kept = one<HTMLTextAreaElement>(host, "[data-ask] textarea")!.value;
      // The daemon's own words are for whoever runs it, closed under Details.
      technical = [...document.querySelectorAll("details")].filter((at) => at.textContent?.includes("not the open question")).map((at) => at.open);
    });
    expect(kept).toBe("yes, go");
    expect(technical).toEqual([false]);
  });
});

describe("a note", () => {
  const NOTES = [
    { id: "tel_1", by: "Gading", mine: true, at: T + 1, text: "use the second tab", read: 2 },
    { id: "tel_2", by: "Rina", at: T + 2, text: "PDF, not DOCX" },
  ];

  test("an answer is under its question and nowhere else; a note is a note, with whose it is and whether it was read", async () => {
    answer(record({ told: NOTES, answers: [{ ...QUESTION, answer: "B) Wait", answeredAt: T + 9, by: "Gading", mine: true, read: 2 }] }));
    const seen = { kinds: [] as unknown[], question: "", notes: [] as string[], page: "", faces: [] as unknown[] };
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      await eventually(() => one(host, "[data-history] canvas") !== null, 3_000, "the faces");
      seen.kinds = entries(host);
      seen.question = text(host, '[data-entry="question"]');
      seen.notes = all(host, '[data-entry="note"]').map((note) => note.textContent ?? "");
      seen.faces = all(host, "[data-history] > li").map((li) => one(li, "canvas") !== null);
      seen.page = text(host, "main");
    });
    expect(seen.kinds).toEqual(["question", "note", "note"]);
    // The agent's face for what it asked; a pencil for what it was told.
    expect(seen.faces).toEqual([true, false, false]);
    expect(seen.question).toContain("You answered · Nouva has read itB) Wait");
    expect(occurrences(seen.page, "B) Wait")).toBe(1);
    expect(seen.notes[0]).toMatch(/^Rina's note to Nouva .* · Not read yetPDF, not DOCX$/);
    expect(seen.notes[1]).toMatch(/^Your note to Nouva .* · Nouva has read ituse the second tab$/);
  });

  test("its box is open where nothing waits; under something that does it is one line, and Tell at the head opens it from any tab, ready to type", async () => {
    answer(record());
    const seen = { free: "", folded: "", told: [] as unknown[] };
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      seen.free = one(host, "[data-tell]")?.dataset.tell ?? "";
    });
    answer(record({ answers: [QUESTION] }));
    await renderPage(`${PAGE}?tab=progress`, async (host) => {
      await drawn(host);
      seen.folded = one(host, "[data-tell]")?.dataset.tell ?? "";
      press(host, "Tell Nouva");
      await eventually(() => reading(host) === "Follow-up" && document.activeElement?.tagName === "TEXTAREA", 2_000, "its box");
      seen.told = [one(host, "[data-tell]")?.dataset.tell, one(host, "[data-tell]")!.contains(document.activeElement)];
    });
    expect(seen).toEqual({ free: "open", folded: "folded", told: ["open", true] });
  });

  test("sent, it is at the top of the list and its box is empty; refused, what was written stays", async () => {
    answer(record());
    const seen = { sent: [] as unknown[], top: "", lit: false, empty: "?", kept: "" };
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      const box = () => one<HTMLTextAreaElement>(host, "[data-tell] textarea")!;
      type(box(), "  use the second tab  ");
      await enabled(host, "Tell");
      const posts = recordPosts({ [`${PAGE}/tell`]: ok({ mission: { ...shown.mission, told: [NOTES[0]] }, plain: "It reads this before its next step." }) });
      answer(record({ told: [NOTES[0]] }));
      press(host, "Tell");
      await eventually(() => entries(host).length === 1, 3_000, "the note");
      posts.restore();
      seen.sent = posts.posts;
      seen.top = text(host, "[data-history] > li");
      seen.lit = one(host, "[data-history] > li .animate-lit") !== null;
      seen.empty = box().value;
      type(box(), "and the totals");
      await enabled(host, "Tell");
      const refused = recordPosts({ [`${PAGE}/tell`]: { status: 400, body: { error: "too long", plain: "That is too long." } } });
      press(host, "Tell");
      await eventually(() => document.body.textContent?.includes("That is too long.") === true, 3_000, "why");
      refused.restore();
      seen.kept = box().value;
    });
    expect(seen.sent).toEqual([{ path: `${PAGE}/tell`, body: { text: "use the second tab" } }]);
    expect(seen.top).toContain("Your note to Nouva");
    expect(seen).toMatchObject({ lit: true, empty: "", kept: "and the totals" });
  });

  test("goes with files of this device and places on Nouride's machine; one taken back is not sent, and more than ten are left out and said", async () => {
    const folder = { path: "/", parent: null, folders: [{ name: "shop", path: "/shop" }], files: [{ name: "refund.md", path: "/refund.md", size: 9 }], more: 0, said: null };
    answer({ ...record(), "/folders/browse?path=%2F&files=1": ok(folder), "/folders/browse?path=%2Fshop": ok({ ...folder, path: "/shop" }) });
    const seen = { chips: [] as string[], kinds: [] as boolean[], picked: [] as unknown[], form: null as unknown, over: "", held: 0 };
    const spy = globalThis.fetch;
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      const chips = () => all(host, '[aria-label="Goes with it"] button').map((chip) => chip.textContent ?? "");
      const chooser = one<HTMLInputElement>(host, '[data-tell] input[type="file"]')!;
      const choose = (files: File[]) => {
        Object.defineProperty(chooser, "files", { configurable: true, value: files });
        chooser.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
      };
      choose([new File(["a"], "one.txt"), new File(["b"], "two.txt")]);
      await eventually(() => chips().length === 2, 2_000, "the files");
      all(host, '[aria-label="Goes with it"] button')[0]!.click();
      await eventually(() => chips().length === 1, 2_000, "one taken back");
      // The two on Nouride's machine: picked from its folders, and one typed as a path.
      press(host, "Attach");
      const item = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((row) => row.textContent === "File or folder on Nouride's machine");
      await eventually(() => item() !== undefined, 2_000, "the menu");
      item()!.click();
      const row = (name: string) => [...document.querySelectorAll<HTMLElement>("[data-places] li button")].find((button) => button.textContent?.startsWith(name));
      await eventually(() => row("refund.md") !== undefined, 2_000, "its folders");
      row("refund.md")!.click();
      await eventually(() => chips().length === 2, 2_000, "the file");
      seen.picked = [row("refund.md"), row("shop")].map((one) => one?.getAttribute("aria-pressed"));
      type(document.querySelector<HTMLInputElement>('[data-places] input')!, "/shop/");
      const add = () => [...document.querySelectorAll<HTMLButtonElement>("[data-places] button")].find((button) => button.textContent === "Add")!;
      await eventually(() => !add().disabled, 2_000, "Add");
      add().click();
      await eventually(() => chips().length === 3, 2_000, "the folder");
      seen.chips = chips();
      // A path typed is asked of the daemon, which says whether it is a folder.
      seen.kinds = all(host, '[aria-label="Goes with it"] button').map((chip) => one(chip, ".lucide-folder") !== null);
      type(one<HTMLTextAreaElement>(host, "[data-tell] textarea")!, "as in these");
      await enabled(host, "Tell");
      globalThis.fetch = ((input: unknown, init?: RequestInit) => {
        if (init?.method !== "POST") return (spy as typeof fetch)(input as RequestInfo, init);
        const form = init.body as FormData;
        seen.form = { text: form.get("text"), files: form.getAll("files").map((file) => (file as File).name), paths: form.getAll("paths") };
        return Promise.resolve(new Response(JSON.stringify({ mission: { ...shown.mission, told: [] }, plain: "It reads this before its next step." }), { status: 200, headers: { "content-type": "application/json" } }));
      }) as typeof fetch;
      press(host, "Tell");
      await eventually(() => seen.form !== null && chips().length === 0, 3_000, "sent, and let go");
      globalThis.fetch = spy;
      choose(Array.from({ length: 12 }, (_, at) => new File(["x"], `n${at}.txt`)));
      await eventually(() => chips().length === 10, 2_000, "ten of the twelve");
      seen.held = chips().length;
      seen.over = text(host, '[data-tell] [role="status"]');
    });
    expect(seen.chips).toEqual(["two.txt", "refund.md", "shop"]);
    expect(seen.kinds).toEqual([false, false, true]);
    expect(seen.picked).toEqual(["true", "false"]);
    expect(seen.form).toEqual({ text: "as in these", files: ["two.txt"], paths: ["/refund.md", "/shop"] });
    expect(seen).toMatchObject({ held: 10, over: "10 go with one note at most. What was over that is not in it." });
  });

  test("cells copied into its box, which carry a picture of them too, are left to it as words; a screenshot goes with the note", async () => {
    answer(record());
    const seen = { cells: true, shot: false, chips: [] as string[] };
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      const paste = (words: string) => {
        const event = new (dom as unknown as { Event: typeof Event }).Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "clipboardData", { value: { files: [new File(["png"], "image.png", { type: "image/png" })], getData: () => words } });
        one(host, "[data-tell] textarea")!.dispatchEvent(event);
        return event.defaultPrevented;
      };
      seen.cells = paste("Q3 total: 1,200");
      seen.shot = paste("");
      await eventually(() => all(host, '[aria-label="Goes with it"] button').length > 0, 2_000, "the screenshot");
      seen.chips = all(host, '[aria-label="Goes with it"] button').map((chip) => chip.textContent ?? "");
    });
    expect(seen).toEqual({ cells: false, shot: true, chips: ["image.png"] });
  });

  test("only an admin is offered a place on Nouride's machine", async () => {
    const me = WIRE["/auth/me"] as { user: object };
    answer({ ...record(), "/auth/me": ok({ ...me, role: "operator", user: { ...me.user, role: "operator" } }) });
    let menu = true;
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      menu = all(host, "[data-tell] button").find((button) => button.textContent?.trim() === "Attach")!.hasAttribute("aria-haspopup");
    });
    expect(menu).toBe(false);
  });

  test("what came with it is drawn as what it is: a picture opened where it is, a file to read or to save, a folder; one that is gone, and one its agent may not open, are said", async () => {
    const files = [
      { name: "where.png", kind: "picture", size: 10 },
      { name: "refund.md", kind: "file", size: 10 },
      { name: "prices.xlsx", kind: "file", size: 10 },
      { name: "shop", kind: "folder", path: "/srv/shop", closed: true },
      { name: "old.pdf", kind: "file", gone: true },
    ];
    answer(record({ told: [{ ...NOTES[0], files }] }));
    const seen = { rows: [] as unknown[], said: "", open: "" };
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      const came = one(host, "[data-came]")!;
      seen.rows = all(came, "li").map((li) => [li.textContent, one(li, "img")?.getAttribute("src")?.replace(/^.*(?=\/missions)/, "") ?? null, one(li, "a")?.hasAttribute("download") ?? null]);
      seen.said = came.lastElementChild!.textContent ?? "";
      one(came, 'button[aria-label="Open where.png"]')!.click();
      await eventually(() => document.querySelector("dialog[open], [role=dialog]") !== null, 2_000, "the picture, large");
      seen.open = document.querySelector("dialog[open], [role=dialog]")?.textContent ?? "";
    });
    expect(seen.rows).toEqual([
      ["", "/missions/msn_1/came/tel_1/0", null],
      ["refund.md", null, false],
      ["prices.xlsx", null, true],
      ["shop", null, null],
      ["old.pdfgone", null, null],
    ]);
    expect(seen.said).toBe("Nouva may not open shop yet, and asks you where the work needs it.");
    expect(seen.open).toContain("where.png");
  });

  test("a long list shows its newest four and the rest on a press; a long question opens to all it said and offered", async () => {
    const told = Array.from({ length: 6 }, (_, at) => ({ id: `tel_${at}`, by: "Gading", mine: true, at: T + at, text: `note ${at}` }));
    answer(record({ told, answers: [{ ...QUESTION, at: T + 50, answer: "B) Wait", answeredAt: T + 60 }] }));
    const seen = { first: 0, all: 0, before: "", whole: "" };
    await renderPage(`${PAGE}?tab=follow-up`, async (host) => {
      await drawn(host);
      seen.first = entries(host).length;
      seen.before = text(host, '[data-entry="question"]');
      press(host, "Show the whole question");
      await eventually(() => text(host, '[data-entry="question"]').includes("All its tests pass."), 2_000, "opened");
      seen.whole = text(host, '[data-entry="question"]');
      press(host, "Show 3 earlier");
      await eventually(() => entries(host).length === 7, 2_000, "all of them");
      seen.all = entries(host).length;
    });
    expect([seen.first, seen.all]).toEqual([4, 7]);
    expect(seen.before).not.toContain("All its tests");
    expect(seen.whole).toContain("A) Turn it on");
  });
});

describe("how far it is, and its end", () => {
  test("a limit it has nearly reached is in the colour of a warning, on the tab it opens on", async () => {
    const seen: Record<string, unknown> = {};
    for (const [name, workedMs] of [["early", 3 * 3_600_000], ["near", 7.5 * 3_600_000]] as const) {
      answer(record({ workedMs }));
      await renderPage(PAGE, async (host) => {
        await drawn(host);
        const hours = all(host, '#mission-progress [role="listitem"]').find((meter) => meter.textContent?.startsWith("Hours"))!;
        seen[name] = [reading(host), hours.textContent, one(hours, ".text-warning") !== null];
      });
    }
    expect(seen).toEqual({ early: ["Progress", "Hours3h 00m of 8h", false], near: ["Progress", "Hours7h 30m of 8h", true] });
  });

  test("a finished one opens on Progress with its result over its checklist; nothing can be told to it, and what was said stays", async () => {
    answer(record({ status: "done", seen: "done", endedAt: T + 99, workedMs: 206 * 60_000, reviewed: true, report: "It is in the shop.", told: [{ id: "tel_1", by: "Rina", at: T, text: "use the second tab" }] }));
    const seen = { tab: "", before: false, how: "", box: true, tell: true, history: "" };
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      seen.tab = reading(host) ?? "";
      const result = all(host, "section").find((section) => section.textContent?.startsWith("Result"))!;
      seen.before = (result.compareDocumentPosition(one(host, "#mission-progress [data-checklist]")!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      seen.how = result.textContent ?? "";
      seen.box = one(host, "[data-tell]") !== null;
      seen.tell = buttons(host).some((label) => label.startsWith("Tell"));
      seen.history = text(host, "[data-history]");
    });
    expect(seen).toMatchObject({ tab: "Progress", before: true, box: false, tell: false });
    expect(seen.how).toContain("1 of 1 check passed · reviewer agreed · 3h 26m");
    expect(seen.history).toContain("Rina's note to Nouva");
    expect(seen.history).toContain("Nouva did not read it");
  });

  test("what it handed back so far, while it still works, is under what it does now", async () => {
    answer(record({ report: "Half of it." }));
    let after = false;
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      const result = all(host, "section").find((section) => section.textContent?.startsWith("Result"))!;
      after = (one(host, "#mission-progress [data-now]")!.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    });
    expect(after).toBe(true);
  });
});
