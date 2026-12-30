/**
 * A message written and not sent is in its box when the person comes back to it (`lib/chat-box.ts`): its words and its
 * files, after another page, another chat or a reload, each chat's own and nobody else's, until it is sent or emptied.
 * Half a message written before looking something up on another page was gone on the way back, and a message refused
 * took its words with it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE, type MountedApp } from "./mount-harness.ts";
import { boxIn, card, floatButton } from "./floating-chat-harness.ts";
import { heldPosts } from "./message-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const page = () => dom.document as unknown as Document;
const one = <T extends HTMLElement = HTMLElement>(selector: string) => page().querySelector(selector) as T | null;
const status = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const nouva = status.agents[0]!;
/** Nouva, the orchestrator, with a conversation already (`ses_1`); Nix, with none. No turn at work. */
const ROOM = { gatewayId: "web:dashboard", chatId: "room_1", title: "Build crew", createdAt: 1760000000000, members: ["nouva", "nix"].map((agentId) => ({ agentId, addedAt: 1760000000000 })) };
const AT_REST = {
  "/status": ok({ ...status, orchestrator: "nouva", agents: [nouva, { ...nouva, id: "nix", displayName: "Nix", headline: "engineer" }] }),
  "/sessions/ses_1/live": ok({ turn: null, jobs: [] }),
  // The conversation a new chat's first message starts.
  "/sessions/ses_new/live": ok({ turn: null, jobs: [] }),
  "/sessions/ses_new/notes": ok(WIRE["/sessions/ses_1/notes"]),
  "/rooms/room_1": ok({ room: ROOM }),
  "/chat-list": ok({ ...(WIRE["/chat-list"] as object), groups: [], rooms: [{ chatId: "room_1", title: "Build crew", members: ["nouva", "nix"], at: 1, working: false, untagged: "nouva" }] }),
};
const SHOT = new File([new Uint8Array(4)], "shot.png", { type: "image/png" });
const stored = (file: File) => ({ path: `/srv/uploads/up_1-${file.name}`, name: file.name, mimeType: file.type, bytes: file.size });
const SENT = { path: "/srv/uploads/up_1-shot.png", mimeType: "image/png", filename: "shot.png" };

const box = () => one<HTMLTextAreaElement>("textarea[data-composer]");
const words = () => box()?.value ?? "no box";
/** What the corner says, and what is said over the box of the chat on screen. */
const notice = () => one(".toast")?.textContent ?? "";
const refusal = () => one("textarea[data-composer]")?.closest("div.mx-auto")?.querySelector('[role="alert"]')?.textContent ?? "";
const send = () => one<HTMLButtonElement>('button[aria-label="Send message"]');
const row = (name: string) => one(`[aria-label="Remove ${name}"]`)?.parentElement ?? null;
/** Every key this browser keeps of a chat's box. */
const kept = () => Object.keys({ ...dom.localStorage }).filter((key) => /^nouride-chat-(words|files|answers):/.test(key)).sort();
/** The box holds these words: waited for, as a chat moved to is drawn a moment after its address. */
const holds = (text: string) => eventually(() => words() === text, 2_000, `"${text}" in the box, which holds "${words()}"`);

async function drawn(what = "the message box") {
  await eventually(() => box() !== null && !box()!.disabled, 4_000, what);
}
async function write(text: string) {
  await drawn();
  type(box()!, text);
  await eventually(() => words() === text, 2_000, `written: ${text}`);
}
/** Pasted into the box, as a screenshot is. */
function paste(files: File[]): void {
  const event = new (dom as unknown as typeof globalThis).Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { files, getData: () => "" } });
  box()!.dispatchEvent(event);
}
/** Another page from the menu, and the box gone with the chat. */
async function leaveTo(path: string, app: MountedApp) {
  one(`nav[aria-label="Menu"] a[href="/dashboard${path}"]`)!.click();
  await eventually(() => app.location().endsWith(path) && box() === null, 4_000, `the ${path} page`);
}
/** Whose each conversation here is, and what each room is called. */
const CALLED: Record<string, string> = { "/ses_1": "Nouva", "/ses_2": "Nix", "/room/room_1": "Build crew", "/room/room_2": "Night shift" };
/** The chat on screen as a person tells one from another: what its bar says, and whether there is something to delete. */
const shown = () => ({ bar: one('[aria-label="Conversation"] header')?.textContent ?? "", begun: one('button[aria-label^="More for this"], button[aria-label="Room settings"]') !== null });
/** To a chat by a link on the page, its row in the list or New chat in its bar, and that chat drawn: its address comes first. */
async function open(app: MountedApp, to: string) {
  const [path, agent] = to.split("?agent=") as [string, string | undefined];
  const link = () => one<HTMLAnchorElement>(`a[href="/dashboard/chat${to}"]`);
  await eventually(() => link() !== null, 4_000, `a link to ${to}`);
  link()!.click();
  const called = agent ? agent[0]!.toUpperCase() + agent.slice(1) : CALLED[path]!;
  const there = () => box() !== null && shown().bar.includes(called) && shown().begun === (agent === undefined);
  await eventually(() => app.location().endsWith(`/chat${path}`) && app.search().agent === agent && there(), 4_000, `the chat at ${to}`);
}

const restores: (() => void)[] = [];
const slow = (path: string) => {
  const { waiting, restore } = heldPosts(path);
  restores.push(restore);
  return waiting;
};
afterEach(() => {
  for (const restore of restores.splice(0).reverse()) restore();
});
const recording = (answers: Parameters<typeof recordPosts>[0]) => {
  const recorded = recordPosts(answers);
  restores.push(recorded.restore);
  return () => recorded.posts.filter((post) => post.path === "/chat/send").map((post) => post.body as { text: string; attachments?: unknown; agent?: string; sessionId?: string });
};

describe("coming back to a chat", () => {
  test("after another page: the words and the file are there, uploaded meanwhile, with its picture and its Open", async () => {
    answer(AT_REST);
    const uploads = slow("/chat/upload");
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (_host, app) => {
      await write("half a thought\nabout the build");
      paste([SHOT]);
      await eventually(() => row("shot.png")?.textContent?.includes("uploading") === true, 2_000, "the file on its way up");
      await leaveTo("/skills", app);
      // The daemon has it while the other page is open.
      uploads[0]!.answer(ok({ files: [stored(SHOT)] }));
      app.back();
      await drawn("the box again");
      seen.words = words();
      await eventually(() => row("shot.png")?.textContent?.includes("4 B") === true, 3_000, "the file uploaded");
      seen.file = { picture: row("shot.png")!.querySelector("img")?.getAttribute("src")?.startsWith("blob:") ?? false, open: one('[aria-label="Open shot.png"]') !== null, send: !send()!.disabled };
    });
    expect(seen).toEqual({ words: "half a thought\nabout the build", file: { picture: true, open: true, send: true } });
  });

  test("copied cells that also carry a picture of them are left to the box as words; a screenshot is attached", async () => {
    answer(AT_REST);
    slow("/chat/upload");
    const seen = { cells: true, shot: false, attached: false };
    await renderPage("/chat/ses_1", async () => {
      await drawn();
      const copied = (text: string) => {
        const event = new (dom as unknown as typeof globalThis).Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(event, "clipboardData", { value: { files: [new File(["png"], "image.png", { type: "image/png" })], getData: () => text } });
        box()!.dispatchEvent(event);
        // Not prevented, the browser types the words.
        return event.defaultPrevented;
      };
      seen.cells = copied("Q3 total: 1,200");
      seen.attached = row("image.png") !== null;
      seen.shot = copied("");
      await eventually(() => row("image.png") !== null, 2_000, "the screenshot's row");
    });
    expect(seen).toEqual({ cells: false, attached: false, shot: true });
  });

  test("the box is as tall as the words it comes back with, not one line of them", async () => {
    answer(AT_REST);
    const Box = (dom as unknown as { HTMLTextAreaElement: { prototype: object } }).HTMLTextAreaElement.prototype;
    const was = Object.getOwnPropertyDescriptor(Box, "scrollHeight");
    // happy-dom lays nothing out: twenty pixels a line, and as many around them.
    Object.defineProperty(Box, "scrollHeight", { configurable: true, get: function (this: HTMLTextAreaElement) { return 20 + 20 * this.value.split("\n").length; } });
    restores.push(() => (was ? Object.defineProperty(Box, "scrollHeight", was) : delete (Box as { scrollHeight?: number }).scrollHeight));
    const heights: string[] = [];
    await renderPage("/chat/ses_1", async (_host, app) => {
      await write("one\ntwo\nthree");
      heights.push(box()!.style.height);
      await leaveTo("/skills", app);
      app.back();
      await drawn("the box again");
      heights.push(box()!.style.height);
    });
    expect(heights).toEqual(["80px", "80px"]);
  });

  test("each chat has its own, one not begun and a room included, by whichever way the person comes to it", async () => {
    answer(AT_REST);
    await renderPage("/chat/ses_1", async (_host, app) => {
      await write("into the conversation");
      for (const [to, text] of [["?agent=nouva", "a new one with Nouva"], ["?agent=nix", "a new one with Nix"], ["/room/room_1", "to the room"]] as const) {
        await open(app, to);
        await holds("");
        await write(text);
      }
      // A page between, and then Chats itself, which is a new chat with the orchestrator.
      await leaveTo("/skills", app);
      one('nav[aria-label="Menu"] a[href="/dashboard/chat"]')!.click();
      await drawn("the box on Chats");
      await holds("a new one with Nouva");
      for (const [to, text] of [["/ses_1", "into the conversation"], ["?agent=nix", "a new one with Nix"], ["/room/room_1", "to the room"]] as const) {
        await open(app, to);
        await holds(text);
      }
    });
    expect(kept()).toEqual(["room:room_1", "ses_1", "new:nix", "new:nouva"].map((chat) => `nouride-chat-words:tester:${chat}`).sort());
  });

  test("a box emptied by hand is empty, and this browser keeps nothing of it", async () => {
    answer({ ...AT_REST, "/chat/upload": ok({ files: [stored(SHOT)] }) });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (_host, app) => {
      await write("never mind");
      paste([SHOT]);
      await eventually(() => row("shot.png") !== null, 2_000, "the file attached");
      seen.kept = kept();
      type(box()!, "");
      one('[aria-label="Remove shot.png"]')!.click();
      await eventually(() => row("shot.png") === null && kept().length === 0, 2_000, "nothing kept");
      await leaveTo("/skills", app);
      app.back();
      await drawn("the box again");
      seen.after = [words(), row("shot.png")];
    });
    expect(seen).toEqual({ kept: ["nouride-chat-files:tester:ses_1", "nouride-chat-words:tester:ses_1"], after: ["", null] });
  });
});

describe("a reload", () => {
  test("keeps the words and the uploaded file, with nothing of it to open here; one whose upload it cut off says to attach it again", async () => {
    answer({ ...AT_REST, "/chat/upload": ok({ files: [stored(SHOT)] }) });
    await renderPage("/chat/ses_1", async () => {
      await write("half a thought");
      paste([SHOT]);
      await eventually(() => send()?.disabled === false && row("shot.png") !== null, 3_000, "the file uploaded");
    });
    // What a reload finds: this browser's storage, and none of the page's memory. A second file had not arrived yet.
    (await import("@/commons/lib/draft-file")).dropDrafts();
    const files = JSON.parse(dom.localStorage.getItem("nouride-chat-files:tester:ses_1")!) as Record<string, unknown>[];
    dom.localStorage.setItem("nouride-chat-files:tester:ses_1", JSON.stringify([...files, { id: "late", name: "late.png", mimeType: "image/png", bytes: 9 }]));
    const sent = recording({ "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text: "half a thought" }) });
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => row("late.png") !== null, 3_000, "the files");
      seen.words = words();
      seen.shot = { says: row("shot.png")!.textContent, picture: row("shot.png")!.querySelector("img") !== null, open: one('[aria-label="Open shot.png"]') !== null };
      seen.late = row("late.png")!.textContent;
      // It holds Send until it is taken out: sent beside it, it was left behind without a word.
      expect(send()!.disabled).toBe(true);
      one<HTMLElement>('[aria-label="Remove late.png"]')!.click();
      await eventually(() => send()?.disabled === false, 2_000, "Send, without it");
      send()!.click();
      await eventually(() => sent().length === 1, 2_000, "sent");
    });
    expect(seen).toEqual({ words: "half a thought", shot: { says: "shot.png4 B", picture: false, open: false }, late: "late.pngnot uploaded: attach it again" });
    expect(sent()).toMatchObject([{ text: "half a thought", attachments: [SENT] }]);
  });

  test("another person signed in at this browser finds none of it, and the one who wrote it does", async () => {
    answer(AT_REST);
    await renderPage("/chat/ses_1", () => write("for my eyes"));
    const me = WIRE["/auth/me"] as { user: object };
    answer({ ...AT_REST, "/auth/me": ok({ ...me, actor: "rina", user: { ...me.user, id: "usr_2", username: "rina" } }) });
    const seen: string[] = [];
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => box() !== null && words() === "", 3_000, "an empty box");
      await write("mine");
    });
    answer(AT_REST);
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => words() !== "no box" && words() !== "", 3_000, "the box");
      seen.push(words());
    });
    expect(seen).toEqual(["for my eyes"]);
    expect(dom.localStorage.getItem("nouride-chat-words:rina:ses_1")).toBe('"mine"');
  });
});

describe("signed out", () => {
  test("a file attached and not sent is held by this tab no more; the words and the file's name wait for the same person", async () => {
    answer({ ...AT_REST, "/chat/upload": ok({ files: [stored(SHOT)] }) });
    const { draftOf } = await import("@/commons/lib/draft-file");
    const { forgetPerson } = await import("@/commons/lib/forget-person");
    const held: boolean[] = [];
    await renderPage("/chat/ses_1", async (_host, app) => {
      await write("half a thought");
      paste([SHOT]);
      await eventually(() => row("shot.png")?.textContent === "shot.png4 B", 2_000, "the file uploaded");
      const [file] = JSON.parse(dom.localStorage.getItem("nouride-chat-files:tester:ses_1")!) as { id: string }[];
      held.push(draftOf(file!.id) !== null);
      forgetPerson(app.queryClient);
      held.push(draftOf(file!.id) !== null);
    });
    expect(held).toEqual([true, false]);
    expect(kept()).toEqual(["nouride-chat-files:tester:ses_1", "nouride-chat-words:tester:ses_1"]);
  });
});

describe("a message on its way", () => {
  test("leaves its box empty at once; refused, it is back with its file and the reason, before what was written since", async () => {
    answer({ ...AT_REST, "/chat/upload": ok({ files: [stored(SHOT)] }) });
    const sends = slow("/chat/send");
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async () => {
      await write("clean the build");
      paste([SHOT]);
      await eventually(() => row("shot.png") !== null && send()?.disabled === false, 3_000, "the file uploaded");
      send()!.click();
      await eventually(() => sends.length === 1, 2_000, "sent");
      seen.sent = sends[0]!.sent;
      seen.empty = [words(), row("shot.png"), kept()];
      await write("and the cache");
      sends[0]!.answer({ status: 409, body: { error: "nouva is asleep. Wake it from Agents, or send /wake" } });
      await eventually(() => refusal() !== "", 3_000, "why it was refused");
      seen.why = [refusal(), notice()];
      seen.back = { words: words(), picture: row("shot.png")?.querySelector("img") !== null, send: !send()!.disabled };
      send()!.click();
      await eventually(() => sends.length === 2, 2_000, "sent again");
      seen.again = sends[1]!.sent;
      sends[1]!.answer(ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text: "" }));
      await eventually(() => words() === "" && kept().length === 0, 3_000, "taken");
    });
    expect(seen).toEqual({
      sent: { text: "clean the build", sessionId: "ses_1", attachments: [SENT] },
      empty: ["", null, []],
      // Said over the box it is back in, and nowhere else.
      why: ["nouva is asleep. Wake it from Agents, or send /wake", ""],
      back: { words: "clean the build\nand the cache", picture: true, send: true },
      again: { text: "clean the build\nand the cache", sessionId: "ses_1", attachments: [SENT] },
    });
  });

  test("refused, the elements picked on a page for it are back too, each with its note; taken, they are gone", async () => {
    answer(AT_REST);
    const sends = slow("/chat/send");
    const picked = (ref: string, tag: string, note: string) => ({ ref, channel: "c", page: "artifacts/menu/index.html", id: null, tag, words: "", label: "", within: "", withinId: null, note });
    const rows = [picked("1", "h1", "bigger"), picked("2", "img", "a warmer one")];
    dom.localStorage.setItem("nouride-page-asks:ses_1", JSON.stringify(rows));
    const asks = () => JSON.parse(dom.localStorage.getItem("nouride-page-asks:ses_1") ?? "[]") as unknown[];
    const text = "please\n\nOn the page artifacts/menu/index.html:\n1. h1: bigger\n2. img: a warmer one";
    await renderPage("/chat/ses_1", async () => {
      await write("please");
      send()!.click();
      await eventually(() => sends.length === 1, 2_000, "sent");
      expect([words(), asks()]).toEqual(["", []]);
      sends[0]!.answer({ status: 409, body: { error: "nouva is asleep" } });
      await holds("please");
      expect(asks()).toEqual(rows);
      send()!.click();
      await eventually(() => sends.length === 2, 2_000, "sent again");
      sends[1]!.answer(ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text }));
      await eventually(() => kept().length === 0 && asks().length === 0, 2_000, "taken");
    });
    expect(sends.map((one) => (one.sent as { text: string }).text)).toEqual([text, text]);
  });

  test("refused once the person is on another page: they are told there, and it waits in its box for them", async () => {
    answer(AT_REST);
    const sends = slow("/chat/send");
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (_host, app) => {
      await write("clean the build");
      send()!.click();
      await eventually(() => sends.length === 1, 2_000, "sent");
      await leaveTo("/skills", app);
      sends[0]!.answer({ status: 409, body: { error: "nouva is asleep" } });
      await eventually(() => notice() !== "", 2_000, "told");
      seen.told = notice();
      app.back();
      await drawn("the box again");
      seen.words = words();
    });
    expect(seen).toEqual({ told: "Your message to Nouva was not sent. It is back in its chatnouva is asleep", words: "clean the build" });
  });

  test("a new chat's first: what is written before it has a conversation goes on in that conversation, and the next new chat is empty", async () => {
    answer(AT_REST);
    const sends = slow("/chat/send");
    const uploads = slow("/chat/upload");
    await renderPage("/chat?agent=nix", async (_host, app) => {
      await write("first");
      send()!.click();
      await eventually(() => sends.length === 1, 2_000, "sent");
      await write("and second");
      paste([SHOT]);
      await eventually(() => uploads.length === 1, 2_000, "a file on its way up");
      sends[0]!.answer(ok({ sessionId: "ses_new", chatId: "web-9", messageId: "msg_1", agentId: "nix", text: "first" }));
      await eventually(() => app.location().endsWith("/chat/ses_new"), 4_000, "its conversation");
      // Its upload ends in the box it is in by now.
      uploads[0]!.answer(ok({ files: [stored(SHOT)] }));
      await eventually(() => row("shot.png")?.textContent === "shot.png4 B", 2_000, "the file uploaded, in the conversation's box");
      await holds("and second");
      await open(app, "?agent=nix");
      await holds("");
      expect(row("shot.png")).toBeNull();
    });
    expect(kept()).toEqual(["nouride-chat-files:tester:ses_new", "nouride-chat-words:tester:ses_new"]);
  });
});

describe("a new chat's first message, answered after the person went on", () => {
  /** The daemon took it, and the page has done all it does on hearing that. */
  const taken = (app: MountedApp) => eventually(() => app.queryClient.getMutationCache().getAll().some((one) => one.state.status === "success"), 2_000, "taken");

  test("to another page: they stay on it, and the way back is to that page", async () => {
    answer(AT_REST);
    const sends = slow("/chat/send");
    const seen: string[] = [];
    await renderPage("/chat?agent=nix", async (_host, app) => {
      await write("first");
      send()!.click();
      await eventually(() => sends.length === 1, 2_000, "sent");
      await leaveTo("/skills", app);
      sends[0]!.answer(ok({ sessionId: "ses_new", chatId: "web-9", messageId: "msg_1", agentId: "nix", text: "first" }));
      await taken(app);
      // On from there and back: where they were is where Back leads.
      await leaveTo("/agents", app);
      app.back();
      await eventually(() => !app.location().endsWith("/agents"), 2_000, "back");
      seen.push(app.location().replace(/^\/dashboard/, ""));
    });
    expect(seen).toEqual(["/skills"]);
  });

  test("to another chat: they stay in it, and only what they wrote in the new one goes on in its conversation", async () => {
    answer(AT_REST);
    const sends = slow("/chat/send");
    await renderPage("/chat?agent=nix", async (_host, app) => {
      await write("first");
      send()!.click();
      await eventually(() => sends.length === 1, 2_000, "sent");
      await write("and second");
      for (const [to, text] of [["/ses_1", "into the conversation"], ["?agent=nouva", "a new one with Nouva"]] as const) {
        await open(app, to);
        await holds("");
        await write(text);
      }
      sends[0]!.answer(ok({ sessionId: "ses_new", chatId: "web-9", messageId: "msg_1", agentId: "nix", text: "first" }));
      await taken(app);
      await open(app, "/ses_1");
      await holds("into the conversation");
      app.back();
      await eventually(() => !app.location().endsWith("/ses_1"), 2_000, "back");
      expect([app.location().replace(/^\/dashboard/, ""), app.search().agent]).toEqual(["/chat", "nouva"]);
      await holds("a new one with Nouva");
    });
    expect(kept()).toEqual(["new:nouva", "ses_1", "ses_new"].map((chat) => `nouride-chat-words:tester:${chat}`));
    expect(dom.localStorage.getItem("nouride-chat-words:tester:ses_new")).toBe('"and second"');
  });
});

describe("a message answered after the person opened another chat", () => {
  const chatList = WIRE["/chat-list"] as { agents: object[] };
  const talkedTo = (agentId: string, sessionId: string) => ({ agentId, sessionId, at: 1760000000000, last: { from: "person", text: "hi" }, working: false, helpers: 0 });
  const session = (id: string, agentId: string) => ok({ ...(WIRE["/sessions/ses_1/turns"] as object), session: { id, agentId, chatId: `web-${id}`, gatewayId: "web:dashboard", updatedAt: 1760000000000, writable: true, title: "" }, turns: [] });
  /** Nouva and Nix with a conversation each; Nero and Nestor with none. */
  const FOUR = {
    ...AT_REST,
    "/status": ok({ ...status, orchestrator: "nouva", agents: [nouva, ...["Nix", "Nero", "Nestor"].map((name) => ({ ...nouva, id: name.toLowerCase(), displayName: name }))] }),
    "/chat-list": ok({ ...chatList, groups: [], rooms: [], agents: [talkedTo("nouva", "ses_1"), talkedTo("nix", "ses_2")] }),
    "/sessions/ses_2/turns": session("ses_2", "nix"),
    "/sessions/ses_2/live": ok({ turn: null, jobs: [] }),
    "/sessions/ses_2/notes": ok(WIRE["/sessions/ses_1/notes"]),
    "/sessions/ses_gone/turns": ok({ session: null, earlier: [], turns: [], events: [], messages: [], room: null }),
    "/sessions/ses_gone/live": ok({ turn: null, jobs: [] }),
    "/sessions/ses_gone/notes": { status: 404, body: { error: "that conversation is not there" } },
    "/sessions/ses_new/turns": session("ses_new", "nouva"),
  };
  const said = () => one('[aria-label="Conversation"]')?.textContent ?? "";
  const at = (app: MountedApp) => app.location().replace(/^\/dashboard/, "");
  const stop = () => one('button[aria-label^="Stop"]');
  const drawnHere = (text: string) => eventually(() => said().includes(text), 2_000, `"${text}" drawn as sent`);
  const sendNow = async (text: string, sends: unknown[]) => {
    const before = sends.length;
    await write(text);
    send()!.click();
    await eventually(() => sends.length === before + 1, 2_000, `sent: ${text}`);
  };

  test("another conversation keeps its own message on the way and its own address", async () => {
    answer(FOUR);
    const sends = slow("/chat/send");
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (_host, app) => {
      await sendNow("to Nouva", sends);
      await drawnHere("to Nouva");
      expect(stop()).not.toBeNull();
      await open(app, "/ses_2");
      seen.opened = [said().includes("to Nouva"), stop()];
      await sendNow("to Nix", sends);
      await drawnHere("to Nix");
      sends[1]!.answer(ok({ sessionId: "ses_2", chatId: "web-2", messageId: "msg_2", agentId: "nix", text: "to Nix, as kept" }));
      await drawnHere("to Nix, as kept");
      sends[0]!.answer(ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_1", agentId: "nouva", text: "to Nouva" }));
      await eventually(() => app.queryClient.getMutationCache().getAll().every((mutation) => mutation.state.status === "success"), 2_000, "both taken");
      seen.taken = [at(app), said().includes("to Nouva")];
      // Its turn is known by its own message's id still: the words are drawn as that turn's, once.
      const turn = { id: "turn_9", agentId: "nix", chatId: "web-2", sessionId: "ses_2", status: "running", prompt: "to Nix, as kept", messageId: "msg_2", reply: "", toolCalls: 1, startedAt: Date.now(), steps: [{ seq: 1, at: Date.now(), kind: "tool", text: "exec df -h", callId: "c1", name: "exec", ms: 0 }], cursor: 1 };
      answer({ ...FOUR, "/sessions/ses_2/live": ok({ turn, jobs: [] }) });
      await drawnHere("df -h");
      seen.turn = said().split("to Nix, as kept").length - 1;
    });
    expect(seen).toEqual({ opened: [false, null], taken: ["/chat/ses_2", false], turn: 1 });
  });

  test("one refused is told in the corner, not over another conversation's box, whose own message stays on its way", async () => {
    answer(FOUR);
    const sends = slow("/chat/send");
    const asleep = { status: 409, body: { error: "nouva is asleep" } };
    const told = "Your message to Nouva was not sent. It is back in its chatnouva is asleep";
    const seen: Record<string, unknown> = {};
    await renderPage("/chat/ses_1", async (_host, app) => {
      await sendNow("to Nouva", sends);
      await open(app, "/ses_2");
      await sendNow("to Nix", sends);
      sends[0]!.answer(asleep);
      await eventually(() => notice() !== "", 2_000, "told");
      seen.refused = [notice(), refusal(), words(), said().includes("to Nix")];
      sends[1]!.answer(ok({ sessionId: "ses_2", chatId: "web-2", messageId: "msg_2", agentId: "nix", text: "to Nix" }));
      // Sent again from its own chat, and left while it is on its way: on the way back the reason is over the words.
      await open(app, "/ses_1");
      await holds("to Nouva");
      send()!.click();
      await eventually(() => sends.length === 3, 2_000, "sent again");
      await open(app, "/ses_2");
      sends[2]!.answer(asleep);
      await eventually(() => notice() === `${told}${told}`, 2_000, "told again");
      seen.elsewhere = refusal();
      await open(app, "/ses_1");
      await holds("to Nouva");
      seen.back = refusal();
    });
    expect(seen).toEqual({ refused: [told, "", "", true], elsewhere: "", back: "nouva is asleep" });
  });

  test("a room is read again for a message it took while another room was open", async () => {
    const other = { ...ROOM, chatId: "room_2", title: "Night shift" };
    const said_ = (title: string, chatId: string) => ({ chatId, title, members: ["nouva", "nix"], at: 1, working: false, untagged: "nouva" });
    answer({ ...FOUR, "/rooms/room_2": ok({ room: other }), "/chat-list": ok({ ...chatList, groups: [], rooms: [said_("Build crew", "room_1"), said_("Night shift", "room_2")], agents: [] }) });
    const sends = slow("/chat/send");
    const reads: string[] = [];
    const spy = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      const path = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost").pathname;
      if (path.endsWith("/turns")) reads.push(path.replace("/api/control", ""));
      return (spy as typeof fetch)(input as RequestInfo, init);
    }) as typeof fetch;
    restores.push(() => void (globalThis.fetch = spy));
    await renderPage("/chat/room/room_1", async (_host, app) => {
      await sendNow("to the crew", sends);
      await open(app, "/room/room_2");
      const before = reads.filter((path) => path === "/rooms/room_1/turns").length;
      sends[0]!.answer(ok({ chatId: "room_1", messageId: "msg_1", text: "to the crew", room: true }));
      await eventually(() => app.queryClient.getMutationCache().getAll().some((mutation) => mutation.state.status === "success"), 2_000, "taken");
      await open(app, "/room/room_1");
      await eventually(() => reads.filter((path) => path === "/rooms/room_1/turns").length > before, 2_000, `the first room read again: ${reads.join(", ")}`);
    });
  });

  test("a chat not begun with another agent is not drawn with it, nor left for the conversation it started", async () => {
    answer(FOUR);
    const sends = slow("/chat/send");
    const seen: Record<string, unknown> = {};
    await renderPage("/chat?agent=nero", async (_host, app) => {
      await sendNow("to Nero", sends);
      await drawnHere("to Nero");
      await open(app, "?agent=nestor");
      await eventually(() => !said().includes("to Nero"), 2_000, "Nero's message gone from Nestor's chat");
      sends[0]!.answer(ok({ sessionId: "ses_new", chatId: "web-9", messageId: "msg_1", agentId: "nero", text: "to Nero" }));
      await eventually(() => app.queryClient.getMutationCache().getAll().every((mutation) => mutation.state.status === "success"), 2_000, "taken");
      await sendNow("to Nestor", sends);
      seen.at = [at(app), app.search().agent, said().includes("to Nero")];
    });
    expect(seen).toEqual({ at: ["/chat", "nestor", false] });
  });

  test("one written where a conversation was deleted meanwhile starts a new one, and the page goes there", async () => {
    answer(FOUR);
    const sends = slow("/chat/send");
    const seen: string[] = [];
    await renderPage("/chat/ses_gone", async (_host, app) => {
      await sendNow("still there?", sends);
      sends[0]!.answer(ok({ sessionId: "ses_new", chatId: "web-9", messageId: "msg_1", agentId: "nouva", text: "still there?" }));
      await eventually(() => app.location().endsWith("/chat/ses_new"), 2_000, "its new conversation");
      await drawnHere("still there?");
      seen.push(at(app));
    });
    expect(seen).toEqual(["/chat/ses_new"]);
  });
});

describe("another tab with the same chat", () => {
  test("shows what is written in this one, and is emptied when it is sent from there", async () => {
    answer(AT_REST);
    const elsewhere = (value: string | null) => {
      const key = "nouride-chat-words:tester:ses_1";
      if (value === null) dom.localStorage.removeItem(key);
      else dom.localStorage.setItem(key, JSON.stringify(value));
      dom.dispatchEvent(Object.assign(new dom.Event("storage"), { key }) as never);
    };
    await renderPage("/chat/ses_1", async () => {
      await drawn();
      elsewhere("typed over there");
      await eventually(() => words() === "typed over there", 2_000, "its words here");
      elsewhere(null);
      await eventually(() => words() === "", 2_000, "sent over there");
    });
  });
});

describe("the floating chat", () => {
  const barLink = () => card()!.querySelector('a[aria-label="Open this conversation in Chats"]') as HTMLAnchorElement | null;
  const on = (path: string) => eventually(() => barLink()?.getAttribute("href") === `/dashboard/chat${path}` && boxIn(card()) !== null, 3_000, `the panel on ${path}`);
  const holding = (text: string) => eventually(() => boxIn(card())?.value === text, 2_000, `"${text}" in the panel's box, which holds "${boxIn(card())?.value}"`);
  async function writeHere(text: string) {
    type(boxIn(card())!, text);
    await holding(text);
  }
  async function pick(name: string) {
    (card()!.querySelector('button[aria-label$="Pick another agent"]') as HTMLButtonElement).click();
    const line = () => [...card()!.querySelectorAll("li button")].find((one) => one.textContent?.startsWith(name)) as HTMLButtonElement | undefined;
    await eventually(() => line() !== undefined, 2_000, `${name} in the list`);
    line()!.click();
  }
  const newChat = () => (card()!.querySelector('button[title="New chat"]') as HTMLButtonElement).click();
  async function openPanel(host: HTMLElement) {
    floatButton(host)!.click();
    await eventually(() => boxIn(card()) !== null, 3_000, "the panel");
  }
  async function closePanel(host: HTMLElement) {
    floatButton(host)!.click();
    await eventually(() => card() === null, 2_000, "the panel put away");
  }

  test("holds each agent's own, one with the same conversation's on Chats", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host, app) => {
      await openPanel(host);
      await on("/ses_1");
      await writeHere("about this page");
      await pick("Nix");
      await on("?agent=nix");
      await holding("");
      await writeHere("for Nix");
      await pick("Nouva");
      await on("/ses_1");
      await holding("about this page");
      barLink()!.click();
      await eventually(() => app.location().endsWith("/chat/ses_1"), 4_000, "the conversation on Chats");
      await drawn();
      await holds("about this page");
      await open(app, "?agent=nix");
      await holds("for Nix");
    });
  });

  test("New chat pressed while a message to the conversation before is on its way: it stays on the new one", async () => {
    answer(AT_REST);
    const sends = slow("/chat/send");
    await renderPage("/skills", async (host, app) => {
      await openPanel(host);
      await on("/ses_1");
      await writeHere("into the conversation");
      (card()!.querySelector('button[aria-label="Send message"]') as HTMLButtonElement).click();
      await eventually(() => sends.length === 1, 2_000, "sent");
      newChat();
      await on("?agent=nouva");
      await writeHere("something new");
      sends[0]!.answer(ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_1", agentId: "nouva", text: "into the conversation" }));
      await eventually(() => app.queryClient.getMutationCache().getAll().some((mutation) => mutation.state.status === "success"), 2_000, "taken");
      await pick("Nix");
      await on("?agent=nix");
      await pick("Nouva");
      await on("?agent=nouva");
      await holding("something new");
    });
  });

  const press = () => (card()!.querySelector('button[aria-label="Send message"]') as HTMLButtonElement).click();
  const began = (sessionId: string, n: number) => ok({ sessionId, chatId: `web-${sessionId}`, messageId: `msg_${n}`, agentId: "nouva" });
  const posts = (sends: { sent: unknown }[]) => sends.map(({ sent }) => { const { text, sessionId } = sent as { text: string; sessionId?: string }; return [text, sessionId ?? null]; });
  /** The daemon's answers so far are heard, and the page has done all it does on hearing them. */
  const heard = (app: MountedApp, many: number) => eventually(() => app.queryClient.getMutationCache().getAll().filter((mutation) => mutation.state.status === "success").length === many, 2_000, `${many} answered`);

  test("New chat pressed while a second message of the one before is on its way: it keeps what is typed in it, and is a conversation of its own", async () => {
    answer({ ...AT_REST, "/sessions/ses_2/live": ok({ turn: null, jobs: [] }) });
    const sends = slow("/chat/send");
    await renderPage("/skills", async (host, app) => {
      await openPanel(host);
      newChat();
      await on("?agent=nouva");
      for (const text of ["first", "and second"]) {
        await writeHere(text);
        press();
        await holding("");
      }
      sends[0]!.answer(began("ses_new", 1));
      await on("/ses_new");
      await eventually(() => sends.length === 2, 2_000, "the second sent");
      newChat();
      await on("?agent=nouva");
      await writeHere("a private subject");
      sends[1]!.answer(began("ses_new", 2));
      await heard(app, 2);
      await holding("a private subject");
      press();
      await eventually(() => sends.length === 3, 2_000, "the third sent");
      sends[2]!.answer(began("ses_2", 3));
      await on("/ses_2");
    });
    expect(posts(sends)).toEqual([["first", null], ["and second", "ses_new"], ["a private subject", null]]);
  });

  test("New chat asked for again while the first message of the one before is on its way: that one's answer leaves it alone, also once it has begun", async () => {
    answer({ ...AT_REST, "/sessions/ses_2/live": ok({ turn: null, jobs: [] }) });
    const sends = slow("/chat/send");
    await renderPage("/skills", async (host, app) => {
      await openPanel(host);
      for (const text of ["first", "a private subject"]) {
        newChat();
        await on("?agent=nouva");
        await writeHere(text);
        press();
        await holding("");
        await eventually(() => sends.length > 0, 2_000, "sent");
        await pick("Nix");
        await on("?agent=nix");
        await pick("Nouva");
        await on("/ses_1");
      }
      newChat();
      await on("?agent=nouva");
      await writeHere("a third");
      sends[0]!.answer(began("ses_new", 1));
      await heard(app, 1);
      await holding("a third");
      press();
      await eventually(() => sends.length === 3, 2_000, "all sent");
      sends[2]!.answer(began("ses_2", 3));
      await on("/ses_2");
      sends[1]!.answer(began("ses_3", 2));
      await heard(app, 3);
      await on("/ses_2");
    });
    expect(posts(sends)).toEqual([["first", null], ["a private subject", null], ["a third", null]]);
  });

  test("a second message refused once a new chat is open: its words are back with its conversation, not in the new one", async () => {
    answer(AT_REST);
    const sends = slow("/chat/send");
    await renderPage("/skills", async (host) => {
      await openPanel(host);
      newChat();
      await on("?agent=nouva");
      for (const text of ["first", "and second"]) {
        await writeHere(text);
        press();
        await holding("");
      }
      sends[0]!.answer(began("ses_new", 1));
      await on("/ses_new");
      await eventually(() => sends.length === 2, 2_000, "the second sent");
      newChat();
      await on("?agent=nouva");
      await writeHere("a private subject");
      sends[1]!.answer({ status: 409, body: { error: "nouva is asleep" } });
      await eventually(() => notice().includes("nouva is asleep"), 2_000, "said in the corner");
      await holding("a private subject");
    });
    expect(kept().map((key) => [key.replace(/^.*tester:/, ""), dom.localStorage.getItem(key)])).toEqual([["new:nouva", '"a private subject"'], ["ses_new", '"and second"']]);
  });

  test("an agent with no conversation, left and come back to while a first message is on its way: what is typed stays on the page", async () => {
    answer({ ...AT_REST, "/sessions/ses_new/live": ok({ turn: null, jobs: [] }) });
    const sends = slow("/chat/send");
    await renderPage("/skills", async (host, app) => {
      await openPanel(host);
      await pick("Nix");
      await on("?agent=nix");
      await writeHere("first");
      press();
      await holding("");
      await pick("Nouva");
      await on("/ses_1");
      await pick("Nix");
      await on("?agent=nix");
      await writeHere("something else");
      sends[0]!.answer(ok({ sessionId: "ses_new", chatId: "web-9", messageId: "msg_1", agentId: "nix" }));
      await heard(app, 1);
      await on("?agent=nix");
      await holding("something else");
      // Nix picked again, the panel is on the conversation there is by now.
      await pick("Nix");
      await on("/ses_new");
    });
  });

  test("comes back to a new chat with words in it, after being put away and from another agent; its agent picked again goes to the newest one", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await openPanel(host);
      await on("/ses_1");
      newChat();
      await on("?agent=nouva");
      await writeHere("something new");
      await closePanel(host);
      await openPanel(host);
      await on("?agent=nouva");
      await holding("something new");
      await pick("Nix");
      await on("?agent=nix");
      await pick("Nouva");
      await on("?agent=nouva");
      await holding("something new");
      await pick("Nouva");
      await on("/ses_1");
      await holding("");
      // New chat again: what was written for it is there.
      newChat();
      await on("?agent=nouva");
      await holding("something new");
    });
  });
});

describe("the chat over a page", () => {
  test("minimized, its field is the same box: lines read with a space between, files counted, and all of it goes with what is sent there", async () => {
    const about = { ok: true, title: "Pempek", sha256: "aaa", kind: "html", bytes: 100, pages: [{ path: "artifacts/pempek/index.html", kind: "html" }] };
    answer({ ...AT_REST, "/artifacts/about": ok(about), "/artifacts/check": ok({ ok: true, textElements: 1, findings: [], note: "0", plain: "" }), "/chat/upload": ok({ files: [stored(SHOT)] }) });
    const sent = recording({ "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text: "x" }) });
    const field = () => one<HTMLInputElement>("[data-page-chat-field] input");
    const seen: Record<string, unknown> = {};
    await renderPage("/artifacts/nouva/artifacts/pempek/index.html?from=ses_1", async () => {
      await write("a warmer red\nas in the picture");
      paste([SHOT]);
      await eventually(() => send()?.disabled === false && row("shot.png") !== null, 3_000, "the file uploaded");
      one("[data-page-chat-minimize]")!.click();
      await eventually(() => field() !== null, 2_000, "the field alone");
      seen.field = { words: field()!.value, files: one("[data-page-chat-files]")?.getAttribute("aria-label") };
      one("[data-page-chat-files]")!.click();
      await drawn("the panel, from its files");
      seen.panel = [words(), row("shot.png")?.querySelector("img") !== null];
      one("[data-page-chat-minimize]")!.click();
      await eventually(() => field() !== null, 2_000, "the field again");
      one<HTMLButtonElement>('[data-page-chat-field] button[aria-label="Send"]')!.click();
      await eventually(() => sent().length === 1 && field()!.value === "" && one("[data-page-chat-files]") === null, 2_000, "sent, and the field empty");
    });
    expect(seen).toEqual({
      field: { words: "a warmer red as in the picture", files: "1 file goes with this message. Show it" },
      panel: ["a warmer red\nas in the picture", true],
    });
    expect(sent()).toMatchObject([{ text: "a warmer red\nas in the picture", attachments: [SENT], sessionId: "ses_1" }]);
  });

  test("minimized, a message refused is back in the field, and the line over it says why", async () => {
    const about = { ok: true, title: "Pempek", sha256: "aaa", kind: "html", bytes: 100, pages: [{ path: "artifacts/pempek/index.html", kind: "html" }] };
    answer({ ...AT_REST, "/artifacts/about": ok(about), "/artifacts/check": ok({ ok: true, textElements: 1, findings: [], note: "0", plain: "" }) });
    const sends = slow("/chat/send");
    const field = () => one<HTMLInputElement>("[data-page-chat-field] input");
    const seen: Record<string, unknown> = {};
    await renderPage("/artifacts/nouva/artifacts/pempek/index.html?from=ses_1", async () => {
      await write("a warmer red");
      one("[data-page-chat-minimize]")!.click();
      await eventually(() => field()?.value === "a warmer red", 2_000, "the field alone");
      one<HTMLButtonElement>('[data-page-chat-field] button[aria-label="Send"]')!.click();
      await eventually(() => sends.length === 1 && field()!.value === "", 2_000, "sent");
      expect(one("[data-page-chat-line]")?.textContent).toBe("Sending to Nouva…");
      sends[0]!.answer({ status: 409, body: { error: "nouva is asleep" } });
      await eventually(() => field()!.value === "a warmer red", 2_000, "back in the field");
      // The words and why they are back are two states, drawn a moment apart on a busy machine.
      await eventually(() => one("[data-page-chat-line]") !== null, 2_000, "a line over it");
      seen.line = [one("[data-page-chat-line]")?.getAttribute("data-page-chat-line"), one("[data-page-chat-line]")?.textContent, notice()];
    });
    expect(seen).toEqual({ line: ["refused", "nouva is asleep", ""] });
  });
});
