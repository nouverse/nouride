/**
 * An agent's page in its chat, as a person meets it: a card under the reply whose step wrote it (the daemon's, from
 * the step's `page`, whatever the agent said), Open showing it beside the chat from a laptop's width up and full screen
 * on a phone, the page opened to be looked at until Edit words, loaded again when its file changes, and full screen
 * with the way back to the chat, a field that asks the same agent in the same conversation, and Share, which asks the
 * agent. The first walk of this flow failed at each: no way from the chat to the page, a page in a framed card with no
 * way back and no chat.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ChatTurn, TurnStep } from "@nouride/wire";
import { answer, dom, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1440, height: 900 }));

const ok = (body: unknown) => ({ status: 200, body });
const transcript = WIRE["/sessions/ses_1/turns"] as { turns: ChatTurn[] } & Record<string, unknown>;
const PAGE = "/artifacts/nouva/artifacts/pempek/index.html";
const wrote = (name: string, page = PAGE): TurnStep[] => [
  { seq: 1, at: 1_000, kind: "tool", text: `${name} artifacts/pempek/index.html`, ms: 10, callId: "c1", name },
  { seq: 2, at: 1_100, kind: "tool_done", text: `${name} ok`, ms: 100, callId: "c1", name, error: false, outcome: "ok", page },
];
const made = (steps: TurnStep[]): ChatTurn => ({ ...transcript.turns[0]!, id: "turn_made", prompt: "bikin landing page pempek", reply: "Udah jadi.", steps, endedAt: Date.now() - 60_000 });
const ABOUT = { ok: true, title: "Pempek Cek Ayu", sha256: "aaa" };
const CHECKED = { ok: true, textElements: 4, findings: [], note: "0", plain: "" };

// The harness's window is happy-dom's: its elements are the page's, under the DOM's own types.
const card = () => dom.document.querySelector("[data-artifact-card]") as unknown as HTMLElement | null;
const view = () => dom.document.querySelector("[data-artifact-view]") as unknown as HTMLElement | null;
const frame = () => (view()?.querySelector("iframe") ?? null) as HTMLIFrameElement | null;
const press = (root: Element, selector: string) => (root.querySelector(selector) as HTMLElement).click();

describe("a reply whose step wrote a page", () => {
  test("carries the page's card: its title, made and when, and Open; another page keeps its own link", async () => {
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [{ ...made([...wrote("write"), ...wrote("edit", "/automations/cron_1").map((step) => ({ ...step, callId: "c2" }))]) }] }), "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED) });
    const seen = { card: "", other: "" };
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => card()?.textContent?.includes("Pempek Cek Ayu") === true, 3_000, "the card");
      seen.card = card()!.textContent ?? "";
      seen.other = dom.document.querySelector('a[href="/dashboard/automations/cron_1"]')?.textContent ?? "";
    });
    expect(seen.card).toBe("Pempek Cek AyuMade 1 min agoOpen");
    expect(seen.other).toContain("Open in");
  });

  test("held to the reply's width, to be shrunk: a long title is cut, not the card's Open", async () => {
    // happy-dom lays nothing out, so what is read is what lets the card shrink: the walk's card ran past the chat beside
    // a page and past a phone's screen, its Open out of reach, while the reply's column drew it as wide as its title.
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("write"))] }), "/artifacts/about": ok({ ...ABOUT, title: "Roti Walk — Roti Segar Setiap Pagi, dari oven ke meja kamu" }), "/artifacts/check": ok(CHECKED) });
    const seen = { made: [] as string[], card: [] as string[], title: [] as string[] };
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => card()?.textContent?.includes("Roti Walk") === true, 3_000, "the card");
      seen.made = (dom.document.querySelector("[data-made-pages]")!.className as string).split(" ");
      seen.card = card()!.className.split(" ");
      seen.title = ([...card()!.querySelectorAll("span")].find((one) => one.children.length === 0 && one.textContent?.startsWith("Roti Walk")) as HTMLElement).className.split(" ");
    });
    expect(seen.made).toEqual(expect.arrayContaining(["w-full", "min-w-0"]));
    expect(seen.card).toEqual(expect.arrayContaining(["w-full", "min-w-0", "max-w-md"]));
    expect(seen.title).toContain("truncate");
  });

  test("a page changed in place says so", async () => {
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("edit"))] }), "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED) });
    let said = "";
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => card()?.textContent?.includes("Changed") === true, 3_000, "the card");
      said = card()!.textContent ?? "";
    });
    expect(said).toBe("Pempek Cek AyuChanged 1 min agoOpen");
  });

  test("a page a command wrote says written: a command says neither made nor changed", async () => {
    // Claude Code made a page with `cat > …` and the card said "Changed" of a page that was not there before.
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("Bash"))] }), "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED) });
    let said = "";
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => card() !== null, 3_000, "the card");
      said = card()!.textContent ?? "";
    });
    expect(said).toBe("Pempek Cek AyuWritten 1 min agoOpen");
  });
});

describe("Open, beside the chat", () => {
  test("from a laptop's width: beside the conversation, the list of chats put away, with its bar; opened to be looked at", async () => {
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("write"))] }), "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED) });
    const seen = { at: "", list: true, bar: [] as string[], frame: "", full: "" };
    await renderPage("/chat/ses_1", async (_host, app) => {
      await eventually(() => card() !== null, 3_000, "the card");
      press(card()!, "[data-artifact-open]");
      await eventually(() => frame() !== null, 3_000, "the page beside the chat");
      seen.at = `${app.location()} ${String(app.search().artifact)}`;
      seen.list = dom.document.querySelector('[role="region"][aria-label="Conversation"]') !== null && (dom.document.querySelector("aside, [data-chat-list]")?.className ?? "").split(" ").includes("hidden");
      seen.bar = [...view()!.querySelectorAll("[data-artifact-bar] button, [data-artifact-bar] a")].map((one) => one.getAttribute("aria-label") ?? one.textContent?.trim() ?? "");
      // Looked at first: the page as it is, no edit marks until Edit words.
      seen.frame = frame()!.getAttribute("data-artifact-frame") ?? "";
      seen.full = view()!.querySelector("[data-full-screen]")?.getAttribute("href") ?? "";
    });
    expect(seen.at).toBe("/chat/ses_1 nouva/artifacts/pempek/index.html");
    expect(seen.bar).toEqual(["Desktop", "Phone", "Edit words", "Share", "Full screen", "Close"]);
    expect(seen.frame).toBe("view");
    expect(seen.full).toBe("/dashboard/artifacts/nouva/artifacts/pempek/index.html?from=ses_1");
  });

  test("the chat's header beside it is sized by its own width: its buttons' words go, the agent's name stays", async () => {
    // Beside a page on a laptop the chat is a phone's width in a wide window: sized by the window, the header kept
    // "History" and "New chat", pushed the agent's name out and ran off its edge. happy-dom lays nothing out, so what
    // is read is the rule each word goes by.
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("write"))] }), "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED) });
    const seen = { container: false, words: [] as string[] };
    await renderPage("/chat/ses_1?artifact=nouva/artifacts/pempek/index.html", async () => {
      await eventually(() => frame() !== null, 3_000, "the page beside the chat");
      const header = [...dom.document.querySelectorAll("header")].find((one) => one.textContent?.includes("History")) as unknown as HTMLElement;
      seen.container = header.className.split(" ").includes("@container/head");
      seen.words = [...header.querySelectorAll("span")].filter((one) => ["History", "New chat"].includes(one.textContent ?? "")).map((one) => `${one.textContent} ${one.className.split(" ").includes("@max-2xl/head:hidden")}`);
    });
    expect(seen.container).toBe(true);
    expect(seen.words).toEqual(["History true", "New chat true"]);
  });

  test("loads the page again when its file changes, and Close puts it away", async () => {
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("write"))] }), "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED) });
    const seen = { before: "", after: "", closed: "" };
    await renderPage("/chat/ses_1?artifact=nouva/artifacts/pempek/index.html", async (_host, app) => {
      await eventually(() => frame() !== null, 3_000, "the page beside the chat");
      seen.before = frame()!.getAttribute("data-version") ?? "";
      answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("write"))] }), "/artifacts/about": ok({ ...ABOUT, sha256: "bbb" }) });
      await app.queryClient.invalidateQueries({ queryKey: ["artifact-about"] });
      await eventually(() => frame()?.getAttribute("data-version") === "1", 3_000, "loaded again");
      seen.after = frame()!.getAttribute("data-version") ?? "";
      press(view()!, "[data-close]");
      await eventually(() => view() === null, 2_000, "closed");
      seen.closed = JSON.stringify(app.search());
    });
    expect(seen).toEqual({ before: "0", after: "1", closed: "{}" });
  });

  test("on a phone, full screen on the page's own address, with the conversation it came from", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer({ "/sessions/ses_1/turns": ok({ ...transcript, turns: [made(wrote("write"))] }), "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED) });
    let at = "";
    await renderPage("/chat/ses_1", async (_host, app) => {
      await eventually(() => card() !== null, 3_000, "the card");
      press(card()!, "[data-artifact-open]");
      await eventually(() => app.location().startsWith("/artifacts/"), 3_000, "full screen");
      at = `${app.location()} ${String(app.search().from)}`;
    });
    expect(at).toBe("/artifacts/nouva/artifacts/pempek/index.html ses_1");
  });
});

describe("full screen", () => {
  const FULL = "/artifacts/nouva/artifacts/pempek/index.html?from=ses_1";

  test("edge to edge with no menu: back to its chat, back beside it, and its field asks the same agent in the same conversation", async () => {
    answer({ "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
    const record = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "dev-1", messageId: "msg_9", agentId: "nouva", text: "bikin merahnya lebih berani" }) });
    const seen = { menu: true, chat: "", leave: "", sent: [] as unknown[], said: "" };
    try {
      await renderPage(FULL, async () => {
        await eventually(() => frame() !== null, 3_000, "the page");
        seen.menu = dom.document.querySelector('nav[aria-label="Menu"]') !== null;
        seen.chat = view()!.querySelector("[data-to-chat]")?.getAttribute("href") ?? "";
        seen.leave = view()!.querySelector("[data-leave-full]")?.getAttribute("href") ?? "";
        const field = view()!.querySelector<HTMLInputElement>("[data-ask-page] input")!;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, "bikin merahnya lebih berani");
        field.dispatchEvent(new dom.Event("input", { bubbles: true }) as unknown as Event);
        await eventually(() => !(view()!.querySelector("[data-ask-page] button[type=submit]") as HTMLButtonElement).disabled, 2_000, "the send");
        (view()!.querySelector("[data-ask-page]") as HTMLFormElement).requestSubmit();
        await eventually(() => record.posts.some((post) => post.path === "/chat/send"), 2_000, "sent");
        await eventually(() => view()!.querySelector("[data-asked]") !== null, 2_000, "said");
        seen.said = view()!.querySelector("[data-asked]")!.getAttribute("data-asked") ?? "";
      });
    } finally {
      record.restore();
    }
    seen.sent = record.posts.filter((post) => post.path === "/chat/send").map((post) => post.body);
    expect(seen.menu).toBe(false);
    expect(seen.chat).toBe("/dashboard/chat/ses_1");
    expect(seen.leave).toBe("/dashboard/chat/ses_1?artifact=nouva%2Fartifacts%2Fpempek%2Findex.html");
    expect(seen.sent).toEqual([{ text: "bikin merahnya lebih berani", sessionId: "ses_1" }]);
    expect(seen.said).toBe("working");
  });

  test("opened as it is: the ids written on open are no change the agent made, and one it makes is seen once", async () => {
    // The walk: full screen said "changed just now" and loaded once more before anyone asked for a change. The ids POST
    // writes the file, and the hash read while it did is not the page as opened. Each read has a title of its own, so
    // the bar says which one is drawn.
    const read = (title: string, sha256: string) => answer({ "/artifacts/about": ok({ ...ABOUT, title, sha256 }), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
    const bar = () => view()?.querySelector("[data-artifact-bar]")?.textContent ?? "";
    read("Read while the ids were written", "before-ids");
    const spy = globalThis.fetch;
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (init?.method === "POST" && String(input).endsWith("/artifacts/ids")) {
        await eventually(() => bar().includes("Read while the ids were written"), 2_000, "the hash read first");
        read("Pempek Cek Ayu", "with-ids");
        return new Response(JSON.stringify({ ok: true, given: 4, note: "4 ids given", plain: "Ready to edit." }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return await (spy as typeof fetch)(input as RequestInfo, init);
    }) as typeof fetch;
    const seen = { opened: "", line: "", changed: "", after: "" };
    try {
      await renderPage(FULL, async (_host, app) => {
        await eventually(() => frame() !== null, 3_000, "the page");
        await app.queryClient.invalidateQueries({ queryKey: ["artifact-about"] });
        await eventually(() => bar().includes("Pempek Cek Ayu"), 2_000, "the page as opened, drawn");
        seen.opened = frame()!.getAttribute("data-version") ?? "";
        seen.line = bar();
        read("Pempek Cek Ayu, merah", "agent-changed");
        await app.queryClient.invalidateQueries({ queryKey: ["artifact-about"] });
        await eventually(() => bar().includes("Pempek Cek Ayu, merah"), 2_000, "the agent's change, drawn");
        seen.changed = frame()!.getAttribute("data-version") ?? "";
        seen.after = bar();
      });
    } finally {
      globalThis.fetch = spy;
    }
    expect(seen.opened).toBe("0");
    expect(seen.line).not.toContain("changed just now");
    expect(seen.changed).toBe("1");
    expect(seen.after).toContain("changed just now");
  });

  test("a yes the agent waits for in that conversation is its card on the page, answered there", async () => {
    const waiting = { id: "apr_page", agentId: "nouva", chatId: "dev-1", tool: "exec", params: { command: "python3 edit.py" }, grantable: false, requestedAt: 0, timeoutMs: 60_000 };
    const other = { ...waiting, id: "apr_other", chatId: "dev-2", params: { command: "ls" } };
    const live = WIRE["/sessions/ses_1/live"] as { turn: Record<string, unknown> } & Record<string, unknown>;
    answer({ "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED), "/approvals": ok({ pending: [waiting, other] }), "/sessions/ses_1/live": ok({ ...live, turn: { ...live.turn, messageId: "msg_11", status: "running" } }) });
    const record = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "dev-1", messageId: "msg_11", agentId: "nouva", text: "merahin" }), "/approvals/apr_page/allow-once": ok({ ok: true, id: "apr_page", decision: "allow-once" }) });
    const seen = { cards: [] as string[], answered: [] as unknown[] };
    try {
      await renderPage(FULL, async () => {
        await eventually(() => frame() !== null, 3_000, "the page");
        const field = view()!.querySelector<HTMLInputElement>("[data-ask-page] input")!;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, "merahin");
        field.dispatchEvent(new dom.Event("input", { bubbles: true }) as unknown as Event);
        await eventually(() => !(view()!.querySelector("[data-ask-page] button[type=submit]") as HTMLButtonElement).disabled, 2_000, "the send");
        (view()!.querySelector("[data-ask-page]") as HTMLFormElement).requestSubmit();
        await eventually(() => view()!.querySelector("[data-page-approval]") !== null, 3_000, "the card");
        seen.cards = [...view()!.querySelectorAll("[data-page-approval]")].map((card) => `${card.getAttribute("data-page-approval")} ${card.textContent?.includes("python3 edit.py")}`);
        const allow = [...view()!.querySelectorAll("[data-page-approval] button")].find((button) => button.textContent?.includes("Allow once")) as HTMLButtonElement;
        allow.click();
        await eventually(() => record.posts.some((post) => post.path.startsWith("/approvals/")), 2_000, "answered");
      });
    } finally {
      record.restore();
    }
    seen.answered = record.posts.filter((post) => post.path.startsWith("/approvals/")).map((post) => `${post.path} ${JSON.stringify(post.body)}`);
    expect(seen.cards).toEqual(["apr_page true"]);
    expect(seen.answered).toEqual(["/approvals/apr_page/allow-once null"]);
  });

  test("its answer, once done, is drawn as the chat draws it: a code span is code, not backticks", async () => {
    const live = WIRE["/sessions/ses_1/live"] as { turn: Record<string, unknown> } & Record<string, unknown>;
    answer({ "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ ...live, turn: { ...live.turn, messageId: "msg_12", status: "done", reply: "Tombolnya sekarang merah cabai (`#e3170a`)." } }) });
    const record = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "dev-1", messageId: "msg_12", agentId: "nouva", text: "merahin" }) });
    const seen = { text: "", code: "" };
    try {
      await renderPage(FULL, async () => {
        await eventually(() => frame() !== null, 3_000, "the page");
        const field = view()!.querySelector<HTMLInputElement>("[data-ask-page] input")!;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, "merahin");
        field.dispatchEvent(new dom.Event("input", { bubbles: true }) as unknown as Event);
        await eventually(() => !(view()!.querySelector("[data-ask-page] button[type=submit]") as HTMLButtonElement).disabled, 2_000, "the send");
        (view()!.querySelector("[data-ask-page]") as HTMLFormElement).requestSubmit();
        await eventually(() => view()!.querySelector("[data-asked-reply]") !== null, 3_000, "the answer");
        seen.text = view()!.querySelector("[data-asked-reply]")!.textContent ?? "";
        seen.code = view()!.querySelector("[data-asked-reply] code")?.textContent ?? "";
      });
    } finally {
      record.restore();
    }
    expect(seen.text).toBe("Tombolnya sekarang merah cabai (#e3170a).");
    expect(seen.code).toBe("#e3170a");
  });

  test("on a phone, Share from the ⋯ menu asks the agent and puts the menu away, which stood over the page", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer({ "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
    const record = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "dev-1", messageId: "msg_13", agentId: "nouva", text: "" }) });
    const seen = { open: false, after: true };
    try {
      await renderPage(FULL, async () => {
        await eventually(() => Boolean(view()?.querySelector("[data-more]")), 3_000, "the menu's button");
        press(view()!, "[data-more]");
        await eventually(() => view()!.querySelector("[data-more-menu] [data-share]") !== null, 2_000, "the menu");
        seen.open = true;
        press(view()!.querySelector("[data-more-menu]")!, "[data-share]");
        await eventually(() => record.posts.some((post) => post.path === "/chat/send"), 2_000, "asked");
        seen.after = view()!.querySelector("[data-more-menu]") !== null;
      });
    } finally {
      record.restore();
    }
    expect(seen).toEqual({ open: true, after: false });
  });

  test("Share asks the agent in the same conversation, and says the link comes back there", async () => {
    answer({ "/artifacts/about": ok(ABOUT), "/artifacts/check": ok(CHECKED), "/sessions/ses_1/live": ok({ turn: null, jobs: [] }) });
    const record = recordPosts({ "/chat/send": ok({ sessionId: "ses_1", chatId: "dev-1", messageId: "msg_10", agentId: "nouva", text: "" }) });
    let told = "";
    try {
      await renderPage(FULL, async () => {
        await eventually(() => Boolean(view()?.querySelector("[data-share]")), 3_000, "Share");
        press(view()!, "[data-share]");
        await eventually(() => record.posts.some((post) => post.path === "/chat/send"), 2_000, "asked");
        await eventually(() => dom.document.body.textContent?.includes("The link comes back in the chat") === true, 2_000, "told");
        told = dom.document.body.textContent ?? "";
      });
    } finally {
      record.restore();
    }
    expect(record.posts.filter((post) => post.path === "/chat/send").map((post) => post.body)).toEqual([{ text: "Share this page with someone outside the dashboard, with a link they can open: artifacts/pempek/index.html", sessionId: "ses_1" }]);
    expect(told).toContain("Asked");
  });
});
