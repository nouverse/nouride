/**
 * Asking an agent about its mission from the mission's page: a button with its name, first in the header in every
 * state, that opens the chat with it at the side of the window, the mission attached. A question is sent to that chat
 * and changes nothing on the page; the same chat is there when it is opened again. On a phone it is a sheet.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { AT_REST, boxIn, card, floatButton, pressKey, recordRequests, sendIn } from "./floating-chat-harness.ts";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1440, height: 900 });
  dom.localStorage.clear();
});

const PAGE = "/missions/msn_1";
const T = 1_760_000_000_000;
const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
const CHAT = "about-msn_1-usr_1";
const plan = { task: "Mission", updatedAt: T, steps: (["done", "done", "active", "pending"] as const).map((state, n) => ({ text: `Step ${n + 1}`, state })) };
/** The mission's record, asked about in `CHAT`, which has begun where `asks` names its conversation. */
const record = (mission: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ [PAGE]: ok({ ...shown, plan, asks: { chatId: CHAT }, ...more, mission: { ...shown.mission, ...mission } }) });
/** What that chat's first message is answered with: the fixture's own conversation, at rest. */
const BEGUN = { "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) };
const SENT = { "/chat/send": ok({ sessionId: "ses_1", chatId: CHAT, messageId: "turn_1", agentId: "nouva", text: "How far is it?" }) };

const page = () => dom.document.body as unknown as HTMLElement;
const one = <E extends HTMLElement = HTMLElement>(selector: string, host: ParentNode = page()) => host.querySelector<E>(selector);
const all = (selector: string, host: ParentNode = page()) => [...host.querySelectorAll<HTMLElement>(selector)];
const askButton = () => one<HTMLButtonElement>("main [data-ask-agent]");
const panel = () => one("[data-ask-panel]");
const drawer = () => one('[data-drawer="right"][role="dialog"]');
const opening = () => all("[data-ask-opening] button");
const focused = () => dom.document.activeElement as unknown as HTMLElement;

/** The mission's page with its panel open. */
async function asking(host: HTMLElement): Promise<void> {
  await eventually(() => one("main h1", host) !== null && askButton() !== null, 3_000, "the page");
  askButton()!.focus();
  askButton()!.click();
  await eventually(() => panel() !== null && boxIn(panel()) !== null, 3_000, "the panel");
}

const DRAFT = { status: "waiting", waitKind: "accept", startedAt: null, seen: "needs_you" };
const QUESTION = { status: "waiting", waitKind: "input", seen: "needs_you", answers: [{ question: "Which week is it for?", at: T, asked: "wait" }] };
/** Each way a mission stands: how the panel says it, what becomes of an instruction, and what it offers to ask. */
const STATES: [string, Record<string, unknown>, Record<string, unknown>, { stands: string; hint: string; questions: string[] }][] = [
  ["a draft", DRAFT, { plan: null }, { stands: "Draft", hint: "What you want different is changed in the draft.", questions: ["What will it do?", "Is anything missing before it starts?"] }],
  ["at work", {}, {}, { stands: "Working · 2 of 4 done", hint: "An instruction is passed to the mission as a note from you.", questions: ["How far is it?", "Is anything waiting for me?"] }],
  ["paused", { status: "waiting", waitKind: "paused", seen: "needs_you" }, {}, { stands: "Paused · 2 of 4 done", hint: "An instruction is passed to the mission as a note from you.", questions: ["What does it need from me?", "What would you choose?"] }],
  ["that asks", QUESTION, {}, { stands: "Needs you · a question · 2 of 4 done", hint: "An instruction is passed to the mission as a note from you.", questions: ["What does it need from me?", "What would you choose?"] }],
  ["done", { status: "done", seen: "done", endedAt: T + 60_000 }, { reopens: true }, { stands: "Done · 2 of 4 steps ticked off", hint: "It has ended, so what is still missing goes with Continue on its page.", questions: ["What came out of it?", "What is left for me to do?"] }],
  ["that failed", { status: "failed", seen: "ended", reason: "no way in", endedAt: T + 60_000 }, { reopens: true }, { stands: "Ended · failed · 2 of 4 done", hint: "It has ended, so what is still missing goes with Continue on its page.", questions: ["Why did it end?", "What is still missing?"] }],
  ["stopped, its folder gone", { status: "stopped", seen: "ended", endedAt: T + 60_000 }, {}, { stands: "Ended · stopped · 2 of 4 done", hint: "It has ended, so what is still missing is a new mission.", questions: ["Why did it end?", "What is still missing?"] }],
];

describe("asking its agent, from a mission's page", () => {
  test.each(STATES)("one %s: the button is first in its header, and the panel says how it stands and what to ask of it", async (_name, mission, more, expected) => {
    answer(record(mission, more));
    const seen = { first: "", label: "", title: "", attached: "", hint: "", questions: [] as string[], box: "" };
    await renderPage(PAGE, async (host) => {
      await asking(host);
      seen.first = one("main [data-actions] button")!.textContent ?? "";
      seen.label = askButton()!.getAttribute("aria-label") ?? "";
      seen.title = one("h2", panel()!)!.textContent ?? "";
      seen.attached = [...one("[data-attached]")!.children].map((line) => line.textContent).join(" / ");
      seen.hint = one("[data-ask-opening] p")!.textContent ?? "";
      seen.questions = opening().map((button) => button.textContent ?? "");
      seen.box = boxIn(panel())!.placeholder;
    });
    expect(seen).toEqual({
      first: "Ask Nouva about this mission",
      label: "Ask Nouva about this mission",
      title: "Chat with Nouva",
      attached: `Attached / ${String(shown.mission.title)} / ${expected.stands}`,
      hint: `Ask anything about it: a question changes nothing. ${expected.hint}`,
      questions: expected.questions,
      box: "Ask Nouva about this mission",
    });
  });

  test.each([
    ["at work", {}, {}, ["How far is it?", "Is anything waiting for me?"]],
    ["that needs its person", QUESTION, {}, ["How far is it?", "Is anything waiting for me?"]],
    ["done, its folder kept", { status: "done", seen: "done", endedAt: T + 60_000 }, { reopens: true }, ["What came out of it?", "What is left for me to do?"]],
  ] as [string, Record<string, unknown>, Record<string, unknown>, string[]][])("one %s that the reader only reads has Ask and nothing else, and says whose it is to change", async (_name, mission, more, expected) => {
    answer(record({ ...mission, changeable: false, person: { key: "rina", name: "Rina" } }, more));
    const seen = { actions: [] as string[], hint: "", questions: [] as string[] };
    await renderPage(PAGE, async (host) => {
      await asking(host);
      seen.actions = all("main [data-actions] button").map((button) => button.textContent ?? "");
      seen.hint = one("[data-ask-opening] p")!.textContent ?? "";
      seen.questions = opening().map((button) => button.textContent ?? "");
    });
    expect(seen.actions).toEqual(["Ask Nouva about this mission"]);
    expect(seen.hint).toEndWith("Only Rina can change it.");
    expect(seen.questions).toEqual(expected);
  });

  test("its agent is who the chat is with, whoever leads the household", async () => {
    answer({ ...record({ agentId: "nix" }), ...AT_REST });
    const posted = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: CHAT, messageId: "turn_1", agentId: "nix", text: "How far is it?" }) });
    const seen = { button: "", title: "" };
    try {
      await renderPage(PAGE, async (host) => {
        await asking(host);
        seen.button = askButton()!.textContent ?? "";
        seen.title = one("h2", panel()!)!.textContent ?? "";
        opening()[0]!.click();
        await eventually(() => posted.posts.length > 0, 2_000, "the question sent");
      });
    } finally {
      posted.restore();
    }
    expect(seen).toEqual({ button: "Ask Nix about this mission", title: "Chat with Nix" });
    expect(posted.posts[0]!.body).toEqual({ text: "How far is it?", chatId: CHAT, agent: "nix" });
  });

  test("where nobody answers there is no button, and the reader's own mission keeps the rest", async () => {
    answer(record({}, { asks: undefined }));
    let actions: string[] = [];
    await renderPage(PAGE, async (host) => {
      await eventually(() => one("main [data-actions]", host) !== null, 3_000, "the page");
      actions = all("main [data-actions] button").map((button) => button.textContent ?? "");
    });
    expect(actions).toEqual(["Tell Nouva", "Pause", "Stop"]);
  });

  test("nothing of the chat is asked for until it is opened, and the chat that floats is put away", async () => {
    answer({ ...record({}, { asks: { chatId: CHAT, sessionId: "ses_1" } }), ...BEGUN });
    const seen = { before: 0, after: 0, floated: false, floating: true };
    await renderPage(PAGE, async (host) => {
      await eventually(() => askButton() !== null && floatButton(host) !== null, 3_000, "the page");
      const asked = recordRequests();
      try {
        const turns = () => asked.paths.filter((path) => path === "/sessions/ses_1/turns").length;
        seen.before = turns();
        floatButton(host)!.click();
        await eventually(() => card() !== null, 2_000, "the floating chat");
        seen.floated = true;
        askButton()!.click();
        await eventually(() => panel()?.textContent?.includes("is the disk full?") === true, 3_000, "the conversation");
        seen.after = turns();
        await eventually(() => card() === null, 2_000, "the floating chat put away");
        seen.floating = card() !== null;
      } finally {
        asked.restore();
      }
    });
    expect(seen).toMatchObject({ before: 0, floated: true, floating: false });
    expect(seen.after).toBeGreaterThan(0);
  });
});

describe("what is asked there", () => {
  test("a question pressed goes to that chat as it stands, and the conversation goes on in its place", async () => {
    answer({ ...record(), ...BEGUN });
    const posted = recordPosts(SENT);
    const seen = { opening: true, turns: "", box: "", read: 0 };
    try {
      await renderPage(PAGE, async (host) => {
        await asking(host);
        const asked = recordRequests();
        try {
          opening()[0]!.click();
          await eventually(() => one('[data-ask-panel="begun"]') !== null && panel()!.textContent!.includes("40% used"), 3_000, "the conversation");
          await eventually(() => asked.paths.includes(PAGE), 2_000, "the record read again");
          seen.read = asked.paths.filter((path) => path === PAGE).length;
        } finally {
          asked.restore();
        }
        seen.opening = one("[data-ask-opening]") !== null;
        seen.box = boxIn(panel())!.placeholder;
      });
    } finally {
      posted.restore();
    }
    // Nothing of a page or a model goes with it: the daemon knows the mission by the chat it is sent to.
    expect(posted.posts).toEqual([{ path: "/chat/send", body: { text: "How far is it?", chatId: CHAT, agent: "nouva" } }]);
    expect(seen).toMatchObject({ opening: false, box: "Ask Nouva about this mission" });
    expect(seen.read).toBeGreaterThan(0);
  });

  test("words typed there go to it too, and one begun before goes on by its own conversation", async () => {
    const bodies: unknown[] = [];
    for (const asks of [{ chatId: CHAT }, { chatId: CHAT, sessionId: "ses_1" }]) {
      answer({ ...record({}, { asks }), ...BEGUN });
      const posted = recordPosts(SENT);
      try {
        await renderPage(PAGE, async (host) => {
          await asking(host);
          if (asks.sessionId) await eventually(() => panel()!.textContent!.includes("is the disk full?"), 3_000, "what was said before");
          expect(one("[data-ask-opening]") === null).toBe(asks.sessionId !== undefined);
          type(boxIn(panel())!, "Why so slow?");
          await eventually(() => sendIn(panel())?.disabled === false, 2_000, "the send button");
          sendIn(panel())!.click();
          await eventually(() => posted.posts.length > 0, 2_000, "the message sent");
        });
      } finally {
        posted.restore();
      }
      bodies.push(posted.posts[0]!.body);
    }
    expect(bodies).toEqual([
      { text: "Why so slow?", chatId: CHAT, agent: "nouva" },
      { text: "Why so slow?", sessionId: "ses_1" },
    ]);
  });

  test("words left unsent there wait there, apart from the agent's next chat", async () => {
    const seen = { next: "?", again: "" };
    answer(record());
    await renderPage(PAGE, async (host) => {
      await asking(host);
      type(boxIn(panel())!, "Half a question");
      await eventually(() => boxIn(panel())!.value === "Half a question", 2_000, "the words");
    });
    await renderPage("/chat?agent=nouva", async (host) => {
      await eventually(() => boxIn(host) !== null, 3_000, "the agent's next chat");
      seen.next = boxIn(host)!.value;
    });
    await renderPage(PAGE, async (host) => {
      await asking(host);
      seen.again = boxIn(panel())!.value;
    });
    expect(seen).toEqual({ next: "", again: "Half a question" });
  });

  test("the conversation it began is there again after the panel was closed, though the record has not named it yet", async () => {
    answer({ ...record(), ...BEGUN });
    const posted = recordPosts(SENT);
    const seen = { again: "", opening: true };
    try {
      await renderPage(PAGE, async (host) => {
        await asking(host);
        opening()[0]!.click();
        await eventually(() => one('[data-ask-panel="begun"]') !== null, 3_000, "the conversation");
        (one('button[aria-label="Close"]', panel()!) as HTMLButtonElement).click();
        await eventually(() => panel() === null, 2_000, "the panel gone");
        await asking(host);
        await eventually(() => panel()!.textContent!.includes("is the disk full?"), 3_000, "the conversation again");
        seen.again = panel()!.getAttribute("data-ask-panel") ?? "";
        seen.opening = one("[data-ask-opening]") !== null;
      });
    } finally {
      posted.restore();
    }
    expect(seen).toEqual({ again: "begun", opening: false });
  });

  test("deleted since, on Chats, it is a chat not begun again", async () => {
    answer({ ...record(), ...BEGUN });
    const posted = recordPosts(SENT);
    const states: (string | null)[] = [];
    try {
      await renderPage(PAGE, async (host, app) => {
        const readAgain = () => app.queryClient.invalidateQueries({ queryKey: ["missions"] });
        await asking(host);
        opening()[0]!.click();
        await eventually(() => one('[data-ask-panel="begun"]') !== null, 3_000, "the conversation");
        // The record names it, which is seen by the mission's new name, and then names none.
        answer({ ...record({ title: "Disk report" }, { asks: { chatId: CHAT, sessionId: "ses_1" } }), ...BEGUN });
        await readAgain();
        await eventually(() => one("[data-attached]")!.textContent!.includes("Disk report"), 2_000, "the record that names it");
        states.push(panel()!.getAttribute("data-ask-panel"));
        answer({ ...record(), ...BEGUN });
        await readAgain();
        await eventually(() => one("[data-ask-opening]") !== null, 2_000, "a chat not begun");
        states.push(panel()!.getAttribute("data-ask-panel"));
      });
    } finally {
      posted.restore();
    }
    expect(states).toEqual(["begun", "new"]);
  });
});

describe("opened and put away", () => {
  test("from a tablet's width it is a panel over the page's side: the box takes the focus, and each way out gives it back to Ask", async () => {
    answer(record());
    const ways: Record<string, () => void> = {
      Close: () => (one('button[aria-label="Close"]', panel()!) as HTMLButtonElement).click(),
      Escape: () => pressKey("Escape"),
      shade: () => (one('button[aria-label="Close Chat with Nouva"]') as HTMLButtonElement).click(),
    };
    /** Whether what lies over the window takes its presses: closed, it is still there, and the page's are the page's. */
    const takes = () => !one('[data-drawer="right"]')!.parentElement!.className.split(" ").includes("pointer-events-none");
    const seen: Record<string, unknown> = {};
    await renderPage(PAGE, async (host) => {
      for (const [way, go] of Object.entries(ways)) {
        await asking(host);
        await eventually(() => focused() === boxIn(panel()), 2_000, "the focus in the box");
        const open = drawer()!.hasAttribute("data-open") && drawer()!.getAttribute("aria-label") === "Chat with Nouva" && takes();
        go();
        await eventually(() => panel() === null, 2_000, `the panel gone by ${way}`);
        seen[way] = { open, back: focused() === askButton(), left: drawer() !== null || takes() };
      }
    });
    const put = { open: true, back: true, left: false };
    expect(seen).toEqual({ Close: put, Escape: put, shade: put });
  });

  test("on a phone it is a sheet, whose box waits to be pressed, and the button is short", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(record());
    const seen = { before: true, sheet: "", drawer: true, box: true, grab: false, hidden: "", gone: false };
    await renderPage(PAGE, async (host) => {
      await eventually(() => askButton() !== null, 3_000, "the page");
      seen.before = panel() !== null;
      await asking(host);
      const sheet = one("[data-sheet][data-open]")!;
      seen.sheet = sheet.getAttribute("aria-label") ?? "";
      seen.drawer = drawer() !== null;
      // Drawn again by a word typed, so whatever would take the focus as it opens has had its turn.
      type(boxIn(panel())!, "a");
      await eventually(() => sendIn(panel())?.disabled === false, 2_000, "the word");
      seen.box = focused() === boxIn(panel());
      seen.grab = one("header[data-sheet-grab] [data-attached]", sheet) !== null;
      seen.hidden = one("span span", askButton()!)!.className;
      pressKey("Escape");
      await eventually(() => one("[data-sheet][data-open]") === null, 2_000, "the sheet away");
      seen.gone = true;
    });
    expect(seen).toEqual({ before: false, sheet: "Chat with Nouva", drawer: false, box: false, grab: true, hidden: "@max-2xl/mission:hidden", gone: true });
  });
});
