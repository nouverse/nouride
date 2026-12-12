/**
 * The chat over an artifact's page full screen (`PageChat`), as a person meets it: the chat of the conversation the
 * page came from, floating at the foot over the page, minimized to its field, expanded docked beside the page (a sheet
 * on a phone), and closed to a button on the page's bar. It was a field that said one line of the answer and asked a
 * yes on a card of its own; the person asked for the chat itself. Each case is a way it would let them down: a state
 * with no way out of it, a state forgotten on reload, a column docked on the far side, a chat over the words being
 * edited, two chats on the page, a yes that cannot be answered, a page not loaded again, a reply nobody is told of.
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { boxIn, pressKey, sendIn } from "./floating-chat-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const FULL = "/artifacts/nouva/artifacts/pempek/index.html?from=ses_1";
const ABOUT = { ok: true, title: "Pempek Cek Ayu", sha256: "aaa" };
const CHECKED = { ok: true, textElements: 4, findings: [], note: "0", plain: "" };
const live = WIRE["/sessions/ses_1/live"] as { turn: Record<string, unknown> } & Record<string, unknown>;
/** The page, its conversation at rest: no turn at work. */
const AT_REST = { "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) };
/** A turn of the page's conversation (`web-1`), as `live` says it. */
const turnOf = (status: string, more: Record<string, unknown> = {}) => ok({ ...live, turn: { ...live.turn, status, startedAt: Date.now(), ...more } });

const panel = () => dom.document.querySelector("[data-page-chat]") as unknown as HTMLElement | null;
const shownAs = () => panel()?.getAttribute("data-page-chat") ?? "none";
const chatButton = () => dom.document.querySelector("[data-page-chat-button]") as unknown as HTMLButtonElement | null;
const frame = () => dom.document.querySelector("[data-artifact-frame]") as unknown as HTMLIFrameElement | null;
const press = (selector: string) => (dom.document.querySelector(selector) as unknown as HTMLElement).click();
const keep = (key: string, value: unknown) => dom.localStorage.setItem(key, JSON.stringify(value));
/** The panel floating with its conversation drawn: its box is there to write in. */
const floating = () => eventually(() => shownAs() === "floating" && boxIn(panel()) !== null, 3_000, "the chat floating, its conversation drawn");

describe("its states", () => {
  test("floating first; minimized, shown again, expanded, floated, closed to the bar's button and opened from it", async () => {
    answer(AT_REST);
    const seen: string[] = [];
    const step = async (selector: string, to: string) => {
      press(selector);
      await eventually(() => shownAs() === to, 2_000, to);
      seen.push(`${to}${chatButton() ? " +button" : ""}`);
    };
    await renderPage(FULL, async () => {
      await floating();
      seen.push(`${shownAs()}${chatButton() ? " +button" : ""}`);
      await step("[data-page-chat-minimize]", "minimized");
      await step("[data-page-chat-open]", "floating");
      await step("[data-page-chat-expand]", "expanded-right");
      await step("[data-page-chat-float]", "floating");
      await step("[data-page-chat-close]", "none");
      await step("[data-page-chat-button]", "floating");
      await step("[data-page-chat-minimize]", "minimized");
      await step("[data-page-chat] [data-page-chat-close]", "none");
    });
    expect(seen).toEqual(["floating", "minimized", "floating", "expanded-right", "floating", "none +button", "floating", "minimized", "none +button"]);
  });

  test("read in the page's chat, the conversation is read: its row on the Chats list is marked up to its newest answer", async () => {
    // An answer read here stood under "1 new message" once the reader went back to the conversation: only the Chats
    // page marked what it had open.
    const transcript = WIRE["/sessions/ses_1/turns"] as { turns: { endedAt?: number }[] } & Record<string, unknown>;
    const newest = Math.max(...transcript.turns.map((turn) => turn.endedAt ?? 0));
    keep("nouride-chat-seen", { since: 1, rows: {}, groups: 1 });
    answer(AT_REST);
    let marked = 0;
    await renderPage(FULL, async () => {
      await floating();
      await eventually(() => (JSON.parse(dom.localStorage.getItem("nouride-chat-seen") ?? "{}").rows?.["agent:nouva"] ?? 0) > 0, 2_000, "marked read");
      marked = JSON.parse(dom.localStorage.getItem("nouride-chat-seen") ?? "{}").rows["agent:nouva"];
    });
    expect(newest).toBeGreaterThan(0);
    expect(marked).toBe(newest);
  });

  test("the state is this browser's: a reload opens it as it was left", async () => {
    answer(AT_REST);
    await renderPage(FULL, async () => {
      await floating();
      press("[data-page-chat-minimize]");
      await eventually(() => shownAs() === "minimized", 2_000, "minimized");
    });
    let after = "";
    await renderPage(FULL, async () => {
      await eventually(() => frame() !== null && panel() !== null, 3_000, "the page and its chat");
      after = shownAs();
    });
    expect(after).toBe("minimized");
  });

  test("expanded, it docks on the side of the window the panel stood nearer; on a phone it is a sheet the screen's height", async () => {
    answer(AT_REST);
    const seen: string[] = [];
    for (const [place, width] of [[0.2, 1440], [0.8, 1440], [0.2, 390]] as const) {
      dom.happyDOM.setViewport({ width, height: 900 });
      keep("nouride-floating-chat-place", place);
      keep("nouride-page-chat", "expanded");
      await renderPage(FULL, async () => {
        await eventually(() => shownAs().startsWith("expanded") && boxIn(panel()) !== null, 3_000, "expanded");
        const classes = panel()!.className.split(" ");
        seen.push(`${place} ${width} ${shownAs()} ${classes.includes("order-first") ? "first" : "last"} ${panel()!.closest("[data-sheet][data-open]") ? "sheet" : "beside"}`);
      });
    }
    dom.happyDOM.setViewport({ width: 1440, height: 900 });
    // Docked: in the row with the page (`order-first` puts it before the page), not over it.
    expect(seen).toEqual(["0.2 1440 expanded-left first beside", "0.8 1440 expanded-right last beside", "0.2 390 expanded last sheet"]);
  });

  test("on a phone, expanded, the sheet put away by Escape or a swipe floats the chat again: it does not close it", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    keep("nouride-page-chat", "expanded");
    answer(AT_REST);
    let after = "";
    try {
      await renderPage(FULL, async () => {
        await eventually(() => shownAs() === "expanded" && boxIn(panel()) !== null, 3_000, "the sheet");
        (panel()!.closest("[data-sheet]") as HTMLElement).focus();
        pressKey("Escape");
        await eventually(() => shownAs() === "floating", 2_000, "floating again");
        after = shownAs();
      });
    } finally {
      dom.happyDOM.setViewport({ width: 1440, height: 900 });
    }
    expect(after).toBe("floating");
  });

  test("while words are edited it stands minimized, out of their way, and comes back after; closed, it stays closed", async () => {
    answer({ ...AT_REST, "/artifacts/ids": ok({ ok: true, given: 4, note: "4", plain: "" }) });
    const seen: string[] = [];
    await renderPage(FULL, async () => {
      await floating();
      await eventually(() => dom.document.querySelector("[data-edit]:not([disabled])") !== null, 3_000, "Edit words");
      press("[data-edit]");
      await eventually(() => shownAs() === "minimized", 2_000, "minimized while editing");
      seen.push(shownAs());
      press("[data-edit-done]");
      await eventually(() => shownAs() === "floating", 2_000, "back after");
      seen.push(shownAs());
      press("[data-page-chat-close]");
      await eventually(() => chatButton() !== null, 2_000, "closed");
      press("[data-edit]");
      await eventually(() => dom.document.querySelector("[data-edit-done]") !== null, 2_000, "editing");
      seen.push(shownAs());
    });
    expect(seen).toEqual(["minimized", "floating", "none"]);
  });
});

describe("the conversation in it", () => {
  test("is the page's own: a message carries the page it is written from, and the dashboard's own floating chat is not drawn", async () => {
    answer(AT_REST);
    const record = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text: "merahin" }) });
    const seen = { second: true, sent: [] as unknown[] };
    try {
      await renderPage(FULL, async () => {
        await floating();
        seen.second = dom.document.querySelector("[data-floating-chat-button], [data-floating-chat]") !== null;
        type(boxIn(panel())!, "bikin merahnya lebih berani");
        await eventually(() => sendIn(panel())?.disabled === false, 2_000, "send enabled");
        sendIn(panel())!.click();
        await eventually(() => record.posts.some((post) => post.path === "/chat/send"), 2_000, "sent");
      });
    } finally {
      record.restore();
    }
    seen.sent = record.posts.filter((post) => post.path === "/chat/send").map((post) => post.body);
    expect(seen.second).toBe(false);
    expect(seen.sent).toEqual([{ text: "bikin merahnya lebih berani", sessionId: "ses_1", page: { path: `/dashboard${FULL}`, title: "Pempek Cek Ayu" } }]);
  });

  test("a yes its agent waits for is the conversation's own card in the panel, answered there; another chat's is not", async () => {
    const waiting = { id: "apr_page", agentId: "nouva", chatId: "web-1", tool: "exec", params: { command: "python3 edit.py" }, grantable: false, requestedAt: 0, timeoutMs: 60_000 };
    const other = { ...waiting, id: "apr_other", chatId: "web-2", params: { command: "rm -rf build" } };
    answer({ ...AT_REST, "/sessions/ses_1/live": turnOf("running"), "/approvals": ok({ pending: [waiting, other] }) });
    const record = recordPosts({ "/approvals/apr_page/allow-once": ok({ ok: true, id: "apr_page", decision: "allow-once" }) });
    const seen = { mine: false, other: true };
    try {
      await renderPage(FULL, async () => {
        await floating();
        await eventually(() => panel()!.textContent?.includes("python3 edit.py") === true, 3_000, "the card in the panel");
        seen.mine = true;
        seen.other = panel()!.textContent?.includes("rm -rf build") === true;
        const allow = [...panel()!.querySelectorAll("button")].find((button) => button.textContent?.includes("Allow once")) as HTMLButtonElement;
        allow.click();
        await eventually(() => record.posts.some((post) => post.path.startsWith("/approvals/")), 2_000, "answered");
      });
    } finally {
      record.restore();
    }
    expect(seen).toEqual({ mine: true, other: false });
    expect(record.posts.filter((post) => post.path.startsWith("/approvals/")).map((post) => post.path)).toEqual(["/approvals/apr_page/allow-once"]);
  });

  test("the page loads again by itself when a turn of the conversation ends, with no wait for its next look at the file", async () => {
    answer({ ...AT_REST, "/sessions/ses_1/live": turnOf("running") });
    const seen = { before: "", after: "" };
    await renderPage(FULL, async () => {
      await floating();
      await eventually(() => frame()?.getAttribute("data-version") === "0", 2_000, "the page as opened");
      seen.before = frame()!.getAttribute("data-version")!;
      answer({ ...AT_REST, "/artifacts/about": ok({ ...ABOUT, sha256: "bbb" }), "/sessions/ses_1/live": turnOf("done", { reply: "Udah.", endedAt: Date.now() }) });
      // Under the page's own look at its file, every three seconds: what is waited for is the turn's end.
      await eventually(() => frame()?.getAttribute("data-version") === "1", 2_000, "loaded again");
      seen.after = frame()!.getAttribute("data-version")!;
    });
    expect(seen).toEqual({ before: "0", after: "1" });
  });
});

describe("minimized", () => {
  test("its field asks in the same conversation: the line says the agent at work, then its answer drawn as the chat draws it", async () => {
    keep("nouride-page-chat", "minimized");
    answer(AT_REST);
    const record = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_12", agentId: "nouva", text: "merahin" }) });
    const seen = { sent: [] as unknown[], working: "", code: "" };
    const line = () => dom.document.querySelector("[data-page-chat-line]") as unknown as HTMLElement | null;
    try {
      await renderPage(FULL, async () => {
        await eventually(() => dom.document.querySelector("[data-page-chat-field] input") !== null, 3_000, "the field");
        type(dom.document.querySelector("[data-page-chat-field] input") as unknown as HTMLInputElement, "merahin");
        answer({ ...AT_REST, "/sessions/ses_1/live": turnOf("running", { messageId: "msg_12", prompt: "merahin" }) });
        (dom.document.querySelector("[data-page-chat-field]") as unknown as HTMLFormElement).requestSubmit();
        await eventually(() => line()?.getAttribute("data-page-chat-line") === "working", 3_000, "at work");
        seen.working = line()!.textContent ?? "";
        answer({ ...AT_REST, "/sessions/ses_1/live": turnOf("done", { messageId: "msg_12", prompt: "merahin", reply: "Tombolnya sekarang merah cabai (`#e3170a`).", endedAt: Date.now() + 1_000 }) });
        await eventually(() => dom.document.querySelector("[data-page-chat-reply] code") !== null, 3_000, "the answer");
        seen.code = dom.document.querySelector("[data-page-chat-reply] code")!.textContent ?? "";
      });
    } finally {
      record.restore();
    }
    seen.sent = record.posts.filter((post) => post.path === "/chat/send").map((post) => (post.body as { text: string; sessionId: string }).text + " " + (post.body as { sessionId: string }).sessionId);
    expect(seen.sent).toEqual(["merahin ses_1"]);
    expect(seen.working).toStartWith("Nouva is at work · ");
    expect(seen.code).toBe("#e3170a");
  });

  test("on a phone its field says what it is for in words short enough to fit between its buttons", async () => {
    // The walk at 390 wide: "Ask Claude to change this p", cut mid-word by the send, show and close buttons.
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    keep("nouride-page-chat", "minimized");
    answer(AT_REST);
    const seen = { placeholder: "", label: "", ellipsis: false };
    try {
      await renderPage(FULL, async () => {
        await eventually(() => dom.document.querySelector("[data-page-chat-field] input") !== null, 3_000, "the field");
        const field = dom.document.querySelector("[data-page-chat-field] input") as unknown as HTMLInputElement;
        seen.placeholder = field.placeholder;
        seen.label = field.getAttribute("aria-label") ?? "";
        seen.ellipsis = field.className.split(" ").includes("text-ellipsis");
      });
    } finally {
      dom.happyDOM.setViewport({ width: 1440, height: 900 });
    }
    expect(seen).toEqual({ placeholder: "Ask Nouva for a change…", label: "Ask Nouva to change this page", ellipsis: true });
    // About 206 px of field at 390 wide; the words in the dashboard's 14 px type, about 7.3 px a letter.
    expect(Math.ceil(seen.placeholder.length * 7.3)).toBeLessThan(206);
  });

  test("a yes its agent waits for is said over the field, and Answer opens the panel on the conversation's card", async () => {
    keep("nouride-page-chat", "minimized");
    const waiting = { id: "apr_page", agentId: "nouva", chatId: "web-1", tool: "exec", params: { command: "python3 edit.py" }, grantable: false, requestedAt: 0, timeoutMs: 60_000 };
    answer({ ...AT_REST, "/sessions/ses_1/live": turnOf("running"), "/approvals": ok({ pending: [waiting] }) });
    const seen = { said: "", card: false };
    await renderPage(FULL, async () => {
      await eventually(() => dom.document.querySelector('[data-page-chat-line="waits"]') !== null, 3_000, "the yes, said");
      seen.said = dom.document.querySelector('[data-page-chat-line="waits"]')!.textContent ?? "";
      const answerIt = [...dom.document.querySelectorAll('[data-page-chat-line="waits"] button')].find((button) => button.textContent === "Answer") as unknown as HTMLButtonElement;
      answerIt.click();
      await eventually(() => shownAs() === "floating" && panel()!.textContent?.includes("python3 edit.py") === true, 3_000, "the card in the panel");
      seen.card = true;
    });
    expect(seen).toEqual({ said: "Nouva waits for your yes.Answer", card: true });
  });
});

describe("closed", () => {
  test("the bar's button says a turn that ended since it closed, and a yes its agent waits for", async () => {
    keep("nouride-page-chat", "closed");
    answer({ ...AT_REST, "/sessions/ses_1/live": turnOf("done", { reply: "Udah.", endedAt: Date.now() + 60_000 }) });
    const seen = { ended: "", waits: "" };
    await renderPage(FULL, async (_host, app) => {
      await eventually(() => chatButton()?.getAttribute("data-page-chat-button") === "ended", 3_000, "a new reply");
      seen.ended = chatButton()!.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
      answer({ "/approvals": ok({ pending: [{ id: "apr_1", agentId: "nouva", chatId: "web-1", tool: "exec", params: { command: "ls" }, grantable: false, requestedAt: 0, timeoutMs: 60_000 }] }) });
      await app.queryClient.invalidateQueries({ queryKey: ["approvals"] });
      await eventually(() => chatButton()?.getAttribute("data-page-chat-button") === "waits", 3_000, "a yes waited for");
      seen.waits = chatButton()!.querySelector('[role="img"]')?.getAttribute("aria-label") ?? "";
    });
    expect(seen).toEqual({ ended: "New reply", waits: "Waits for your yes" });
  });

  test("an answer that ended before it closed is no dot", async () => {
    keep("nouride-page-chat", "closed");
    answer({ ...AT_REST, "/sessions/ses_1/live": turnOf("done", { reply: "Udah.", endedAt: Date.now() - 60_000 }) });
    let said = "unread";
    await renderPage(FULL, async (_host, app) => {
      await eventually(() => chatButton() !== null, 3_000, "the button");
      await eventually(() => app.queryClient.getQueryCache().findAll({ queryKey: ["page-chat-live"] }).some((query) => query.state.status === "success"), 2_000, "the conversation read");
      said = chatButton()!.getAttribute("data-page-chat-button") ?? "";
    });
    expect(said).toBe("");
  });
});

describe("where it is not", () => {
  test("a page opened from no conversation, and a reader who may not write: no chat and no button", async () => {
    answer(AT_REST);
    const seen: string[] = [];
    await renderPage("/artifacts/nouva/artifacts/pempek/index.html", async () => {
      await eventually(() => frame() !== null, 3_000, "the page");
      seen.push(`${shownAs()} ${chatButton() !== null}`);
    });
    const me = WIRE["/auth/me"] as { user: Record<string, unknown> };
    answer({ ...AT_REST, "/auth/me": ok({ ...me, role: "viewer", user: { ...me.user, role: "viewer" } }) });
    await renderPage(FULL, async () => {
      await eventually(() => frame() !== null, 3_000, "the page");
      seen.push(`${shownAs()} ${chatButton() !== null}`);
    });
    expect(seen).toEqual(["none false", "none false"]);
  });
});
