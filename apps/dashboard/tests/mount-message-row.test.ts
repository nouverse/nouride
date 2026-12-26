/**
 * What can be done with a message, through the whole app (`MessageRow.tsx`, `Messages.tsx`): the row under an agent's
 * and a person's own, in a room and in a chat with one agent; what a finger held on one brings up; and the mark on one
 * that is pinned. How long a hold takes and what lets go of it is `hold.test.ts`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { RoomPin } from "@nouride/wire";
import { answer, dom, press, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { answered, as, atWork, chatPages, exchange, line, NOW, recordWrites, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const phone = () => dom.happyDOM.setViewport({ width: 390, height: 844 });
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const MORE = "More for this message";
const ASKED = line("m1", "Which day for the launch?");
const ANSWER = answered("t1", "nix", "**Thursday**, if the build is green.");
const PLAN = { kind: "document", name: "Q3_plan.pdf", mimeType: "application/pdf" };
const pinOf = (id: string, agentId?: string): RoomPin => ({ id, ...(agentId ? { agentId } : { name: "Mira" }), text: "x", at: NOW });

const body = () => dom.document.body as unknown as HTMLElement;
const framed = (host: HTMLElement, id: string) => host.querySelector<HTMLElement>(`[data-message="${id}"]`);
/** What a button is called, by its words or its label. */
const called = (button: Element) => button.textContent?.trim() || button.getAttribute("aria-label") || "";
/** A message's own row, not that of a message drawn inside it. */
const rowOf = (host: HTMLElement, id: string) => [...(framed(host, id)?.querySelectorAll<HTMLElement>("[data-message-row]") ?? [])].find((row) => row.closest("[data-message]") === framed(host, id));
const row = (host: HTMLElement, id: string) => [...(rowOf(host, id)?.querySelectorAll("button") ?? [])].map(called);
const more = (host: HTMLElement, id: string) => rowOf(host, id)!.querySelector<HTMLElement>(`button[aria-label="${MORE}"]`)!;
const menu = () => [...body().querySelectorAll<HTMLElement>("li button")].map(called);
const marked = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-last]")].map((one) => one.dataset.message);
const shows = (host: HTMLElement, ...ids: string[]) => eventually(() => ids.every((id) => framed(host, id) !== null), 4_000, `the messages ${ids.join(", ")}`);

const sheet = () => body().querySelector<HTMLElement>('[data-sheet][data-open][aria-label="This message"]');
const offered = () => [...(sheet()?.querySelectorAll("button") ?? [])].map(called).filter((name) => name !== "Close This message");
const touch = (at: Element, type: string, pointerType = "touch") => at.dispatchEvent(new dom.PointerEvent(type, { bubbles: true, cancelable: true, pointerType, pointerId: 1, isPrimary: true, clientX: 50, clientY: 50 }) as never);
const tap = (at: HTMLElement) => (touch(at, "pointerdown"), touch(at, "pointerup"), at.click());
const pressIn = (name: string) => tap([...sheet()!.querySelectorAll<HTMLElement>("button")].find((button) => called(button) === name)!);
const isUp = () => eventually(() => offered().length > 0, 3_000, "the message's sheet");
/** A finger held on a message until its sheet is up, and lifted. */
async function hold(at: Element): Promise<void> {
  touch(at, "pointerdown");
  await isUp();
  touch(at, "pointerup");
}

/** What the old way of copying took, on a page that is not served over https (`clipboard.ts`). */
function recordCopies() {
  const copied: string[] = [];
  const page = dom.document as unknown as { execCommand?: (command: string) => boolean };
  page.execCommand = (command) => (command === "copy" && copied.push([...dom.document.querySelectorAll("textarea")].at(-1)!.value), true);
  return { copied, restore: () => void delete page.execCommand };
}

describe("the row under a message", () => {
  test("in a room has Copy, and … with Start topic and Pin, under an agent's message and a person's own", async () => {
    answer(roomPages({ messages: [ASKED], turns: [ANSWER] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "t1");
      for (const id of ["m1", "t1"]) {
        expect({ id, row: row(host, id) }).toEqual({ id, row: ["Copy", MORE] });
        more(host, id).click();
        await eventually(() => menu().length > 0, 2_000, "the menu");
        expect({ id, menu: menu() }).toEqual({ id, menu: ["Start topic", "Pin"] });
        more(host, id).click();
        await eventually(() => menu().length === 0, 2_000, "the menu put away");
      }
      // The row is all a person's own message has to press: the button at its far corner is gone.
      expect([...framed(host, "m1")!.querySelectorAll("button")].map(called)).toEqual(["Copy", MORE]);
    });
  });

  test("in a chat with one agent has Copy alone: topics and pins are a room's", async () => {
    answer(chatPages({ turns: [exchange("t1", "is it green?", "It is.")] }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t1", "t1");
      expect([row(host, "asked-t1"), row(host, "t1")]).toEqual([["Copy"], ["Copy"]]);
    });
  });

  test("copies what was said, whole, on a page opened over plain http too", async () => {
    answer(roomPages({ messages: [ASKED], turns: [ANSWER] }));
    const copies = recordCopies();
    try {
      await renderPage("/chat/room/room_1", async (host) => {
        await shows(host, "m1", "t1");
        for (const id of ["m1", "t1"]) rowOf(host, id)!.querySelector("button")!.click();
        await eventually(() => copies.copied.length === 2, 2_000, "both copied");
      });
      expect(copies.copied).toEqual(["Which day for the launch?", "**Thursday**, if the build is green."]);
    } finally {
      copies.restore();
    }
  });

  test("files sent alone have nothing to copy, and can still be pinned", async () => {
    answer(roomPages({ messages: [line("m1", "", { attachments: [PLAN] })] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1");
      expect(row(host, "m1")).toEqual([MORE]);
    });
  });

  test("a topic started from an agent's message has its words quoted in its box; from files alone, their names and an empty box", async () => {
    const sentPlan = answered("t2", "nix", "", { attachments: [{ ...PLAN, direction: "out" }] });
    answer(roomPages({ messages: [line("m1", "", { attachments: [PLAN] })], turns: [ANSWER, sentPlan] }));
    const { "/rooms/room_2": made } = roomPages({});
    const sent = recordPosts({ "/rooms": made! });
    const box = (host: HTMLElement) => host.querySelector<HTMLTextAreaElement>("[data-composer]")?.value;
    const starts: { id: string; name: string; from: string; waits: string }[] = [
      { id: "t1", name: "Thursday, if the build is green.", from: "Nix: Thursday, if the build is green.", waits: "> **Nix:** **Thursday**, if the build is green.\n\n" },
      { id: "m1", name: "Q3_plan.pdf", from: "Mira: Q3_plan.pdf", waits: "" },
      { id: "t2", name: "Q3_plan.pdf", from: "Nix: Q3_plan.pdf", waits: "" },
    ];
    try {
      for (const { id, name, from, waits } of starts) {
        dom.localStorage.clear();
        await renderPage("/chat/room/room_1", async (host, app) => {
          await shows(host, id);
          more(host, id).click();
          await eventually(() => menu().length > 0, 2_000, "the menu");
          [...body().querySelectorAll<HTMLElement>("li button")][0]!.click();
          const form = () => body().querySelector<HTMLElement>('[role="dialog"][aria-label="Start topic"]');
          await eventually(() => form() !== null, 2_000, "the form");
          expect(form()!.querySelector("input")!.value).toBe(name);
          expect(form()!.textContent).toContain(from);
          press(form()!, "Create topic");
          await eventually(() => app.location() === "/chat/room/room_2" && box(host) !== undefined, 4_000, "the new topic");
          await eventually(() => box(host) === waits, 2_000, `${id}'s words in the box`);
        });
      }
    } finally {
      sent.restore();
    }
  });

  test("an account that only looks can copy and nothing else", async () => {
    answer(roomPages({ messages: [ASKED], turns: [ANSWER], me: as("viewer") }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "t1");
      expect([row(host, "m1"), row(host, "t1")]).toEqual([["Copy"], ["Copy"]]);
    });
  });

  test("a private chat on a chat app, read here, has the same row under its person's words", async () => {
    answer(chatPages({ turns: [exchange("t1", "is it green?", "It is.")], on: "telegram:nouva" }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t1", "t1");
      expect(framed(host, "asked-t1")!.querySelector("[data-person]")?.getAttribute("data-person")).toBe("Mira");
      expect([row(host, "asked-t1"), row(host, "t1")]).toEqual([["Copy"], ["Copy"]]);
    });
  });

  test("a group on a chat app has it under each line and each answer, the newest marked", async () => {
    const group = { platform: "telegram", chatId: "-100", name: "Office", agents: ["nix"], sessions: [{ agentId: "nix", sessionId: "ses_g", gatewayId: "telegram:nix" }], at: NOW, working: false, people: 1 };
    const { "/rooms/room_1/turns": room } = roomPages({ messages: [ASKED], turns: [ANSWER] });
    answer({
      ...roomPages({}),
      "/chat-list": { status: 200, body: { agents: [], rooms: [], gone: [], groups: [group] } },
      "/sessions/ses_g/turns": room!,
    });
    await renderPage("/chat/group/telegram/-100", async (host) => {
      await shows(host, "m1", "t1");
      expect([row(host, "m1"), row(host, "t1"), marked(host)]).toEqual([["Copy"], ["Copy"], ["t1"]]);
    });
  });

  test("what was said before turns were kept can be copied, and the last of it is the newest where nothing came after", async () => {
    const newest: string[][] = [];
    for (const turns of [[exchange("t1", "is it green?", "It is.")], []]) {
      const pages = chatPages({ turns });
      const kept = pages["/sessions/ses_1/turns"]!.body as Record<string, unknown>;
      answer({ ...pages, "/sessions/ses_1/turns": { status: 200, body: { ...kept, earlier: [{ role: "user", content: "hello" }, { role: "assistant", content: "Hi." }] } } });
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => host.textContent!.includes("Hi."), 4_000, "the old messages");
        const rows = [...host.querySelectorAll("[data-message-row]")];
        expect(rows.map((one) => [...one.querySelectorAll("button")].map(called))).toEqual(Array(2 + turns.length * 2).fill(["Copy"]));
        newest.push([...host.querySelectorAll("[data-last] p")].map((words) => words.textContent ?? ""));
      });
    }
    expect(newest).toEqual([["It is."], ["Hi."]]);
  });

  test("a mouse's right click is the browser's own: nothing here takes it", async () => {
    answer(roomPages({ messages: [ASKED], turns: [ANSWER] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "t1");
      for (const id of ["m1", "t1"]) {
        const words = framed(host, id)!.querySelector("p")!;
        touch(words, "pointerdown", "mouse");
        expect({ id, left: words.dispatchEvent(new dom.MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }) as never) }).toEqual({ id, left: true });
      }
      expect(menu()).toEqual([]);
    });
  });
});

describe("the newest message, whose row always shows", () => {
  test("in a room it is the last thing said, by an agent or a person", async () => {
    answer(roomPages({ messages: [ASKED], turns: [ANSWER] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "t1");
      expect(marked(host)).toEqual(["t1"]);
    });
    answer(roomPages({ messages: [ASKED, line("m2", "Thursday then.", { at: NOW })], turns: [ANSWER], live: [atWork(answered("t2", "nix", "", { startedAt: NOW }))] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m2", "t1");
      expect(marked(host)).toEqual(["m2"]);
    });
  });

  test("in a chat it is the answer; while the agent works, what was asked, and what was added since", async () => {
    const first = exchange("t1", "is it green?", "It is.");
    answer(chatPages({ turns: [first] }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t1", "t1");
      expect(marked(host)).toEqual(["t1"]);
    });
    const next = exchange("t2", "and the notes?", "", { startedAt: NOW });
    answer(chatPages({ turns: [first], live: [atWork(next)] }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t1", "asked-t2");
      expect(marked(host)).toEqual(["asked-t2"]);
    });
    answer(chatPages({ turns: [first], live: [atWork({ ...next, steps: [{ seq: 1, at: NOW, ms: 0, kind: "steer", text: "the short ones", messageId: "added" }] })] }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t2", "added");
      expect(marked(host)).toEqual(["added"]);
      // A message of its own, with a row of its own.
      expect(row(host, "added")).toEqual(["Copy"]);
    });
  });
});

describe("a pinned message", () => {
  const isPinned = (host: HTMLElement, id: string) => framed(host, id)?.querySelector("[data-pinned]")?.textContent === "Pinned";

  test("says so beside its agent's name, over a person's own bubble, and to an account that only looks", async () => {
    answer(roomPages({ messages: [ASKED, line("m2", "Good.", { at: NOW })], turns: [ANSWER], pins: [pinOf("m1"), pinOf("t1", "nix")], me: as("viewer") }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "m2", "t1");
      await eventually(() => isPinned(host, "t1"), 2_000, "the marks");
      expect([isPinned(host, "m1"), isPinned(host, "m2")]).toEqual([true, false]);
      expect(framed(host, "t1")!.querySelector("[data-pinned]")!.previousElementSibling?.textContent).toBe("Nix");
    });
  });

  test("the mark comes as it is pinned and goes as it is unpinned", async () => {
    answer(roomPages({ messages: [ASKED], turns: [ANSWER] }));
    const sent = recordWrites({ "PUT /rooms/room_1/pins/t1": { pins: [pinOf("t1", "nix")] }, "DELETE /rooms/room_1/pins/t1": { pins: [] } });
    const choose = async (host: HTMLElement, name: string) => {
      more(host, "t1").click();
      await eventually(() => menu().includes(name), 2_000, name);
      [...body().querySelectorAll<HTMLElement>("li button")].find((button) => called(button) === name)!.click();
    };
    try {
      await renderPage("/chat/room/room_1", async (host) => {
        await shows(host, "t1");
        expect(isPinned(host, "t1")).toBe(false);
        await choose(host, "Pin");
        await eventually(() => isPinned(host, "t1"), 2_000, "the mark");
        expect(isPinned(host, "m1")).toBe(false);
        await choose(host, "Unpin");
        await eventually(() => !isPinned(host, "t1"), 2_000, "the mark gone");
      });
      expect(sent.writes).toEqual(["PUT /rooms/room_1/pins/t1", "DELETE /rooms/room_1/pins/t1"]);
    } finally {
      sent.restore();
    }
  });
});

describe("a finger held on a message", () => {
  test("in a room brings up all it can do, under one name, and each does what it says", async () => {
    phone();
    answer(roomPages({ messages: [ASKED], turns: [ANSWER] }));
    const copies = recordCopies();
    const sent = recordWrites({ "PUT /rooms/room_1/pins/m1": { pins: [pinOf("m1")] } });
    try {
      await renderPage("/chat/room/room_1", async (host) => {
        await shows(host, "m1", "t1");
        await hold(framed(host, "m1")!.querySelector("p")!);
        expect(offered()).toEqual(["Copy", "Start topic", "Pin"]);
        pressIn("Copy");
        await eventually(() => sheet() === null && body().textContent!.includes("Copied"), 2_000, "it copied, and the sheet put away");
        expect(copies.copied).toEqual(["Which day for the launch?"]);

        await hold(framed(host, "m1")!.querySelector("p")!);
        pressIn("Pin");
        await eventually(() => framed(host, "m1")!.querySelector("[data-pinned]") !== null, 2_000, "it pinned");

        await hold(framed(host, "t1")!.querySelector("p")!);
        pressIn("Start topic");
        await eventually(() => body().querySelector('[data-sheet][data-open][aria-label="Start topic"]')?.textContent?.includes("Nix: Thursday, if the build is green.") ?? false, 2_000, "the form, from the agent's message");
      });
      expect(sent.writes).toEqual(["PUT /rooms/room_1/pins/m1"]);
    } finally {
      sent.restore();
      copies.restore();
    }
  });

  test("the … under an agent's message brings up what the row has no room for", async () => {
    phone();
    answer(roomPages({ messages: [ASKED], turns: [ANSWER], pins: [pinOf("t1", "nix")] }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "t1");
      tap(more(host, "t1"));
      await isUp();
      expect([offered(), menu()]).toEqual([["Start topic", "Unpin"], []]);
    });
  });

  test("on a tablet brings it up too, though its … is a menu there", async () => {
    const { navigator } = dom.happyDOM.settings;
    const { maxTouchPoints } = navigator;
    navigator.maxTouchPoints = 5;
    try {
      answer(roomPages({ messages: [ASKED], turns: [ANSWER] }));
      await renderPage("/chat/room/room_1", async (host) => {
        await shows(host, "m1", "t1");
        await hold(framed(host, "m1")!.querySelector("p")!);
        expect(offered()).toEqual(["Copy", "Start topic", "Pin"]);
        pressIn("Close This message");
        await eventually(() => sheet() === null, 2_000, "the sheet put away");
        tap(more(host, "t1"));
        await eventually(() => menu().length > 0, 2_000, "the menu");
        expect([menu(), sheet()]).toEqual([["Start topic", "Pin"], null]);
      });
    } finally {
      navigator.maxTouchPoints = maxTouchPoints;
    }
  });

  test("in a chat with one agent, and for an account that only looks, there is Copy", async () => {
    phone();
    answer(chatPages({ turns: [exchange("t1", "is it green?", "It is.")] }));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t1");
      await hold(framed(host, "t1")!.querySelector("p")!);
      expect(offered()).toEqual(["Copy"]);
    });
    answer(roomPages({ messages: [ASKED], me: as("viewer") }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1");
      await hold(framed(host, "m1")!.querySelector("p")!);
      expect(offered()).toEqual(["Copy"]);
    });
  });

  test("a message nothing can be done with has no row, and a finger held on it is the browser's own", async () => {
    phone();
    // Files alone, read by an account that only looks.
    answer(roomPages({ messages: [line("m1", "", { attachments: [PLAN] }), line("m2", "And this.")], me: as("viewer") }));
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m1", "m2");
      expect(rowOf(host, "m1")).toBeUndefined();
      expect(["m1", "m2"].map((id) => framed(host, id)!.hasAttribute("data-hold"))).toEqual([false, true]);
    });
  });
});
