/**
 * A message of the dashboard's chat that answers another one, through the whole app: Reply puts the message over the
 * box, it is sent by its id alone, and it stands over the words of the one that answers it, where a press goes to it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { QuotedMessage, TurnStep } from "@nouride/wire";
import { boxIn, card, floatButton } from "./floating-chat-harness.ts";
import { body, framed, heldPosts, hold, phone, pressIn, rowOf, sheet, shows } from "./message-harness.ts";
import { answer, dom, press, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { answered, atWork, chatPages, exchange, groupPages, line, NOW, ok, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const restores: (() => void)[] = [];
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
  for (const restore of restores.splice(0).reverse()) restore();
});

const ASKED = line("m1", "Which day for the launch?");
const ANSWER = answered("t1", "nix", "**Thursday**, if the build is `green`.");
const ROOM = { messages: [ASKED], turns: [ANSWER] };
const CHAT = { turns: [exchange("t1", "is it green?", "It is.")] };
const PLAN = { kind: "document", name: "Q3_plan.pdf", mimeType: "application/pdf" };
const TAKEN = (sessionId: string, chatId: string) => ok({ sessionId, chatId, messageId: "msg_9", agentId: "nix", text: "Good." });
const GONE = "The message you are answering is not there any more. Take the reply off, then send.";

const one = <T extends HTMLElement = HTMLElement>(selector: string) => body().querySelector<T>(selector);
const box = () => one<HTMLTextAreaElement>("textarea[data-composer]");
/** A line that says which message is answered: who said it, and its words. */
const read = (at: Element) => `${at.querySelector("b")!.textContent} | ${at.querySelector("b")!.nextSibling?.textContent ?? ""}`;
/** The line over the box. */
const over = () => (one("[data-answering]") ? read(one("[data-answering]")!) : null);
const isOver = (words: string | null) => eventually(() => over() === words, 2_000, `${words} over the box, which has ${over()}`);
/** The lines over a message's words. */
const lines = (host: HTMLElement, id: string) => [...(framed(host, id)?.querySelectorAll("[data-quoted]") ?? [])].map(read);
/** The words that have such a line over them, each time they are drawn. */
const quotedOver = (host: HTMLElement) => [...host.querySelectorAll("[data-quoted]")].map((line) => line.nextElementSibling?.textContent);
const reply = (host: HTMLElement, id: string) => press(rowOf(host, id)!, "Reply");
const drop = () => one('[aria-label="Do not reply to it"]')!.click();
const inBox = () => dom.document.activeElement === (box() as unknown);
async function send(words: string) {
  type(box()!, words);
  await eventually(() => one<HTMLButtonElement>('button[aria-label="Send message"]')?.disabled === false, 2_000, "ready to send");
  one('button[aria-label="Send message"]')!.click();
}
const held = (path: string) => {
  const { waiting, restore } = heldPosts(path);
  restores.push(restore);
  return waiting;
};
/** What this browser keeps of the boxes. */
const kept = () => Object.keys({ ...dom.localStorage }).filter((key) => /^nouride-chat-(words|files|answers):/.test(key));
async function leaveTo(path: string, app: MountedApp) {
  one(`nav[aria-label="Menu"] a[href="/dashboard${path}"]`)!.click();
  await eventually(() => app.location().endsWith(path) && box() === null, 4_000, `the ${path} page`);
}

describe("Reply", () => {
  test("puts the message over the box, with who said it, and the cursor in the box; the later pick stands, and ✕ takes it off", async () => {
    answer(roomPages(ROOM));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "t1");
      expect(over()).toBeNull();
      reply(host, "t1");
      await isOver("Nix | Thursday, if the build is green.");
      expect(inBox()).toBe(true);
      box()!.blur();
      reply(host, "m1");
      await isOver("Your message | Which day for the launch?");
      expect(inBox()).toBe(true);
      box()!.blur();
      drop();
      await isOver(null);
      expect([inBox(), kept()]).toEqual([true, []]);
    });
    answer(chatPages(CHAT));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t1", "t1");
      reply(host, "t1");
      await isOver("Nouva | It is.");
      reply(host, "asked-t1");
      await isOver("Your message | is it green?");
    });
  });

  test("from what a finger held on a message brings up does the same, with the cursor in the box as the sheet goes", async () => {
    phone();
    answer(roomPages(ROOM));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1");
      await hold(framed(host, "m1")!.querySelector("p")!);
      pressIn("Reply");
      await isOver("Your message | Which day for the launch?");
      await eventually(() => sheet() === null, 2_000, "the sheet put away");
      expect(inBox()).toBe(true);
    });
  });

  test("on a phone leaves the browser to bring the box over the keyboard that comes up, from the row and from the sheet", async () => {
    phone();
    answer(roomPages(ROOM));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "t1");
      const [at, brought] = [box()!, [] as boolean[]];
      const focus = at.focus.bind(at);
      at.focus = (options) => (brought.push(options?.preventScroll !== true), focus(options));
      reply(host, "t1");
      await isOver("Nix | Thursday, if the build is green.");
      await hold(framed(host, "m1")!.querySelector("p")!);
      pressIn("Reply");
      await isOver("Your message | Which day for the launch?");
      expect(brought).toEqual([true, true]);
    });
  });

  test("of files alone calls them by their names; of an account's message that is not the reader's, by its name", async () => {
    answer(roomPages({ messages: [line("m1", "", { attachments: [PLAN] }), line("m2", "Thursday then.", { senderId: "acc_rudi", senderName: "Rudi" })] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "m2");
      reply(host, "m1");
      await isOver("Your message | Q3_plan.pdf");
      reply(host, "m2");
      await isOver("Rudi | Thursday then.");
    });
  });
});

describe("a message sent as a reply", () => {
  test("says which one by its id alone, and has the line over its words before the daemon answered; the box has none", async () => {
    answer(roomPages(ROOM));
    const sends = held("/chat/send");
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "t1");
      reply(host, "t1");
      await isOver("Nix | Thursday, if the build is green.");
      await send("Good.");
      await eventually(() => sends.length === 1 && host.querySelector("[data-quoted]") !== null, 2_000, "sent, and drawn");
      expect(sends[0]!.sent).toEqual({ text: "Good.", chatId: "room_1", replyTo: "t1" });
      expect([over(), kept()]).toEqual([null, []]);
      const quote = host.querySelector("[data-quoted]")!;
      expect([read(quote), quote.nextElementSibling?.textContent]).toEqual(["Nix | Thursday, if the build is green.", "Good."]);
      sends[0]!.answer(TAKEN("", "room_1"));
      // The next one answers nothing: the line stays over the words it was sent with.
      await send("And the notes?");
      await eventually(() => sends.length === 2, 2_000, "the next one sent");
      expect(sends[1]!.sent).toEqual({ text: "And the notes?", chatId: "room_1" });
      await eventually(() => host.textContent!.includes("And the notes?"), 2_000, "the next one drawn");
      expect(quotedOver(host)).toEqual(["Good."]);
    });
  });

  test("added to the turn at work, it is there as it was sent and then drawn from that turn; a command that waits is not said to answer anything", async () => {
    const working = exchange("t2", "and the notes?", "", { startedAt: NOW });
    answer(chatPages({ ...CHAT, live: [atWork(working)] }));
    const sends = held("/chat/send");
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t1", "asked-t2");
      await send("/status");
      await eventually(() => sends.length === 1 && host.textContent!.includes("/status"), 2_000, "the command, drawn as sent");
      reply(host, "t1");
      await isOver("Nouva | It is.");
      await send("the short ones");
      await eventually(() => sends.length === 2, 2_000, "the reply sent");
      expect(sends.map((each) => (each.sent as { replyTo?: string }).replyTo)).toEqual([undefined, "t1"]);
      sends[0]!.answer(ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_8", agentId: "nouva", text: "/status, as kept" }));
      await eventually(() => host.textContent!.includes("/status, as kept"), 2_000, "the command as the daemon kept it");
      expect(quotedOver(host)).toEqual(["the short ones"]);
      sends[1]!.answer(ok({ sessionId: "ses_1", chatId: "web-1", messageId: "added", agentId: "nouva", text: "the short ones" }));
      const steer: TurnStep = { seq: 1, at: NOW, ms: 0, kind: "steer", text: "the short ones", messageId: "added", quoted: [{ id: "t1", agentId: "nouva", text: "It is." }] };
      answer(chatPages({ ...CHAT, live: [atWork({ ...working, steps: [steer] })] }));
      await shows(host, "added");
      expect([lines(host, "added"), quotedOver(host)]).toEqual([["Nouva | It is."], ["the short ones"]]);
    });
  });

  test("one whose message is gone is back in its box as a reply, with why; the reply taken off, it goes", async () => {
    answer(chatPages(CHAT));
    const sends = held("/chat/send");
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t1");
      reply(host, "t1");
      await isOver("Nouva | It is.");
      await send("Good.");
      await eventually(() => sends.length === 1, 2_000, "sent");
      sends[0]!.answer({ status: 404, body: { error: "no such message in this conversation", plain: GONE } });
      await isOver("Nouva | It is.");
      expect(box()!.value).toBe("Good.");
      expect(box()!.closest("div.mx-auto")!.querySelector('[role="alert"]')!.textContent).toStartWith(GONE);
      drop();
      await isOver(null);
      await send("Good.");
      await eventually(() => sends.length === 2, 2_000, "sent again");
      expect(sends.map((each) => each.sent)).toEqual([{ text: "Good.", sessionId: "ses_1", replyTo: "t1" }, { text: "Good.", sessionId: "ses_1" }]);
    });
  });

  test("refused after another message was picked, it answers that one", async () => {
    answer(chatPages(CHAT));
    const sends = held("/chat/send");
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t1", "t1");
      reply(host, "t1");
      await isOver("Nouva | It is.");
      await send("Good.");
      await eventually(() => sends.length === 1, 2_000, "sent");
      reply(host, "asked-t1");
      await isOver("Your message | is it green?");
      sends[0]!.answer({ status: 409, body: { error: "nouva is asleep" } });
      await eventually(() => box()!.value === "Good.", 2_000, "back in its box");
      expect(over()).toBe("Your message | is it green?");
    });
  });
});

describe("what is over the box and not sent", () => {
  test("is there after another page and after a reload, on the Chats page and in the floating chat", async () => {
    answer(chatPages(CHAT));
    await renderPage("/chat/ses_1", async (host, app) => {
      await shows(host, "t1");
      reply(host, "t1");
      await isOver("Nouva | It is.");
      await leaveTo("/skills", app);
      app.back();
      await isOver("Nouva | It is.");
    });
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 4_000, "the floating chat's button");
      floatButton(host)!.click();
      await eventually(() => boxIn(card()) !== null, 3_000, "the panel");
      await isOver("Nouva | It is.");
      drop();
      await isOver(null);
    });
    expect(kept()).toEqual([]);
  });

  test("goes with the words that a request written for the person takes the place of", async () => {
    answer(chatPages(CHAT));
    const { closeFloatingChat, openFloatingChat } = await import("@/commons/lib/floating-chat");
    restores.push(closeFloatingChat);
    await renderPage("/skills", async () => {
      openFloatingChat({ agent: "nouva" });
      await eventually(() => card() !== null, 4_000, "the floating chat");
      await shows(card()!, "t1");
      reply(card()!, "t1");
      await isOver("Nouva | It is.");
      openFloatingChat({ agent: "nouva", draft: "Please set it up for me." });
      await eventually(() => boxIn(card())?.value === "Please set it up for me.", 4_000, "the request in the box");
      await isOver(null);
    });
  });

  test("this browser's own copy of it that does not read is no reply, and the chat still opens", async () => {
    for (const broken of [{ id: 7, text: "It is." }, { id: "t1" }, { id: "t1", text: "It is.", agentId: 7 }, "t1", null]) {
      dom.localStorage.setItem("nouride-chat-answers:tester:ses_1", JSON.stringify(broken));
      dom.localStorage.setItem("nouride-chat-answers:mira:ses_1", JSON.stringify(broken));
      answer(chatPages(CHAT));
      await renderPage("/chat/ses_1", async (host) => {
        await shows(host, "t1");
        expect({ broken, over: over() }).toEqual({ broken, over: null });
      });
    }
  });
});

describe("the line over a message's words", () => {
  const TO_NIX: QuotedMessage = { id: "t1", agentId: "nix", text: "**Thursday**, if the build is `green`." };

  test("is there after a reload: over a room's message, a question, what was added while the agent worked, and files alone", async () => {
    const files = line("m3", "", { attachments: [PLAN], quoted: [TO_NIX], at: NOW });
    answer(roomPages({ ...ROOM, messages: [ASKED, line("m2", "Good.", { quoted: [TO_NIX], at: NOW }), files] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "m2", "m3");
      expect(["m1", "m2", "m3"].map((id) => lines(host, id))).toEqual([[], ["Nix | Thursday, if the build is green."], ["Nix | Thursday, if the build is green."]]);
      expect(framed(host, "m3")!.textContent).toContain("Q3_plan.pdf");
    });
    const steer: TurnStep = { seq: 1, at: NOW, ms: 0, kind: "steer", text: "the short ones", messageId: "added", quoted: [{ id: "asked-t1", name: "Mira", text: "is it green?" }] };
    const next = exchange("t2", "and the notes?", "", { startedAt: NOW, quoted: [{ id: "t1", agentId: "nouva", text: "It is." }], steps: [steer] });
    answer(chatPages({ ...CHAT, live: [atWork(next)] }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t2", "added");
      expect(["asked-t1", "asked-t2", "added"].map((id) => lines(host, id))).toEqual([[], ["Nouva | It is."], ["You | is it green?"]]);
    });
  });

  test("calls its writer as the reader does, and has one line for each message answered", async () => {
    const quoted: QuotedMessage[] = [{ id: "m1", name: "Mira", text: "Which day?" }, { id: "m8", name: "Rudi", text: "Wednesday." }, TO_NIX, { id: "m9", text: "No name kept." }];
    answer(roomPages({ ...ROOM, messages: [ASKED, line("m2", "All of you.", { quoted, at: NOW })] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m2");
      expect(lines(host, "m2")).toEqual(["You | Which day?", "Rudi | Wednesday.", "Nix | Thursday, if the build is green.", "You | No name kept."]);
    });
  });

  test("a press goes to the message and lights it, each time; one no longer on the page is said", async () => {
    const quoted: QuotedMessage[] = [TO_NIX, { id: "m0", name: "Mira", text: "long ago" }];
    answer(roomPages({ ...ROOM, messages: [ASKED, line("m2", "Good.", { quoted, at: NOW })] }));
    const shown: unknown[] = [];
    const proto = (dom as unknown as { HTMLElement: { prototype: { scrollIntoView?: unknown } } }).HTMLElement.prototype;
    const was = proto.scrollIntoView;
    proto.scrollIntoView = function (this: HTMLElement, how: unknown) {
      shown.push([this.dataset.message, how]);
    };
    restores.push(() => void (proto.scrollIntoView = was));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m2", "t1");
      const [toNix, gone] = [...framed(host, "m2")!.querySelectorAll<HTMLElement>("button[data-quoted]")] as [HTMLElement, HTMLElement];
      const there = framed(host, "t1")!;
      toNix.click();
      expect([shown, there.hasAttribute("data-lit")]).toEqual([[["t1", { block: "center" }]], true]);
      // Pressed again, it is lit anew: the light is drawn as the mark comes, and not while it stands.
      let changes = 0;
      const watch = new dom.MutationObserver((seen) => void (changes += seen.length));
      watch.observe(there as never, { attributes: true, attributeFilter: ["data-lit"] });
      toNix.click();
      await eventually(() => changes === 2, 2_000, "the mark taken off and put back");
      expect(shown).toHaveLength(2);
      watch.disconnect();
      gone.click();
      await eventually(() => body().textContent!.includes("That message is not on this page any more."), 2_000, "said that it is gone");
      expect([shown.length, host.querySelectorAll("[data-lit]").length]).toEqual([2, 1]);
    });
  });

  test("on a chat app, read here, is a line to read: the app's own names, and nothing to press", async () => {
    const quoted: QuotedMessage[] = [{ id: "88", name: "Rudi", text: "*Wednesday*" }, { id: "89", text: "No name." }];
    answer(chatPages({ turns: [exchange("t1", "that one", "Yes.", { quoted })], on: "telegram:nouva" }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t1");
      expect(lines(host, "asked-t1")).toEqual(["Rudi | Wednesday", "Someone | No name."]);
      expect(framed(host, "asked-t1")!.querySelector("button[data-quoted]")).toBeNull();
    });
    answer(groupPages({ messages: [line("m1", "That one.", { quoted }), line("m2", "", { attachments: [PLAN], quoted: [quoted[0]!] })] }));
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await shows(host, "m1", "m2");
      expect([lines(host, "m1"), lines(host, "m2")]).toEqual([["Rudi | Wednesday", "Someone | No name."], ["Rudi | Wednesday"]]);
      expect(host.querySelector("button[data-quoted]")).toBeNull();
    });
  });
});

describe("under a room's box", () => {
  const hint = () => box()!.closest("div.mx-auto")!.textContent!.match(/No tag: [^.]+\./)?.[0];
  const says = (words: string) => eventually(() => hint() === words, 2_000, `${words} under the box, which says ${hint()}`);

  test("the agent a message answers is the one that answers it, while it is in the room; else who answers any message", async () => {
    answer(roomPages({ messages: [ASKED], turns: [ANSWER, answered("t2", "nexa", "I left.")] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "t1", "t2");
      await says("No tag: Nouva answers.");
      reply(host, "t1");
      await says("No tag: Nix answers.");
      reply(host, "m1");
      await says("No tag: Nouva answers.");
      reply(host, "t1");
      await says("No tag: Nix answers.");
      reply(host, "t2");
      await says("No tag: Nouva answers.");
    });
    answer(roomPages({ ...ROOM, untagged: null }));
    dom.localStorage.clear();
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "t1");
      await says("No tag: nobody answers here.");
      reply(host, "t1");
      await says("No tag: Nix answers.");
    });
  });

  test("a room that is in no list of the reader's says itself who answers any message; the list's word is the newer", async () => {
    answer(roomPages({ ...ROOM, row: null }));
    await renderPage("/chat/room/room_1", () => says("No tag: Nouva answers."));
    answer(roomPages({ ...ROOM, row: { untagged: "nix" } }));
    await renderPage("/chat/room/room_1", () => says("No tag: Nix answers."));
    // Changed to nobody: a row that names none says so, whatever the room said as it was opened.
    answer(roomPages({ ...ROOM, row: {} }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "t1");
      await says("No tag: nobody answers here.");
    });
  });
});

describe("the chat over a page, minimized", () => {
  test("says a message is a reply, shows what it answers in the panel, and sends it as one", async () => {
    const about = { ok: true, title: "Pempek", sha256: "aaa", kind: "html", bytes: 100, pages: [{ path: "artifacts/pempek/index.html", kind: "html" }] };
    answer({ ...chatPages(CHAT), "/artifacts/about": ok(about), "/artifacts/check": ok({ ok: true, textElements: 1, findings: [], note: "0", plain: "" }) });
    const sends = held("/chat/send");
    const mark = () => one("[data-page-chat-answers]");
    const field = () => one<HTMLInputElement>("[data-page-chat-field] input");
    const minimize = async () => {
      one("[data-page-chat-minimize]")!.click();
      await eventually(() => field() !== null, 2_000, "the field alone");
    };
    await renderPage("/artifacts/nouva/artifacts/pempek/index.html?from=ses_1", async () => {
      await eventually(() => box() !== null, 4_000, "the panel");
      await minimize();
      expect(mark()).toBeNull();
      one("[data-page-chat-open]")!.click();
      await shows(body(), "t1");
      reply(body(), "t1");
      await isOver("Nouva | It is.");
      await minimize();
      expect(mark()?.getAttribute("aria-label")).toBe("This message is a reply. Show what it answers");
      mark()!.click();
      await isOver("Nouva | It is.");
      await minimize();
      type(field()!, "a warmer red");
      await eventually(() => one<HTMLButtonElement>('[data-page-chat-field] button[aria-label="Send"]')?.disabled === false, 2_000, "ready to send");
      one('[data-page-chat-field] button[aria-label="Send"]')!.click();
      await eventually(() => sends.length === 1 && mark() === null, 2_000, "sent, and the field answers nothing");
      expect(sends[0]!.sent).toMatchObject({ text: "a warmer red", sessionId: "ses_1", replyTo: "t1" });
    });
  });
});
