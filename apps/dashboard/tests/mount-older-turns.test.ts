/**
 * A conversation opens on its newest turns, their end drawn first (`commons/hooks/use-end-first.ts`), and what is older
 * is read as somebody goes there (`commons/hooks/use-older-turns.ts`): through the whole app, in a chat, a room, a group
 * on a chat app, on a mission's page and in the pane that shows a file of one.
 *
 * A browser's layout is not here. Where a test needs one, every message is as tall as the next, one under the other, in a
 * box 800 px tall (`laidOutInRows`).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { QueryClient } from "@tanstack/react-query";
import type { ChatTurn, QuotedMessage, Transcript } from "@nouride/wire";
import { borrowedGlobals, onClass } from "./borrowed-globals.ts";
import { body, framed, shows } from "./message-harness.ts";
import { answer, dom, type MountedApp, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { answered, chatPages, exchange, groupPages, line, NOW, ok, roomPages } from "./room-pages.ts";
import { boxOf, contentOf, reads, scrolled, useWatchedGrowth, WatchedGrowth } from "./scroll-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
useWatchedGrowth();
const lent = borrowedGlobals();
const restores: (() => void)[] = [];

/** What is asked for that is older than the newest part: where, and the test's own word on how it is answered. */
let asked: { path: string; answer: (body: unknown, status?: number) => void }[] = [];
beforeEach(() => {
  asked = [];
  const near = globalThis.fetch;
  lent.borrow({
    fetch: (input: unknown, init?: RequestInit) => {
      const { pathname, search } = new URL(String(input), "http://localhost");
      if (search !== "?steps=fold") return near(input as RequestInfo, init);
      return new Promise<Response>((resolve) => asked.push({ path: pathname.replace("/api/control", ""), answer: (said, status = 200) => resolve(Response.json(said, { status })) }));
    },
  });
});
afterEach(() => {
  for (const restore of restores.splice(0).reverse()) restore();
  lent.giveBack();
  dom.localStorage.clear();
});

const MINUTE = 60_000;
const at = (n: number) => NOW - (60 - n) * MINUTE;
const nth = (n: number, more: Partial<ChatTurn> = {}) => exchange(`t${n}`, `question ${n}`, `answer ${n}`, { startedAt: at(n), endedAt: at(n) + 1_000, ...more });
const some = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => nth(from + i));
type Pages = Record<string, { status: number; body: unknown }>;
const transcriptOf = (pages: Pages, path: string) => pages[path]!.body as Transcript;

/** The chat with one agent, forty turns long, read as the daemon answers for its newest thirty. */
function chat(turns = some(1, 40), newest: Partial<Transcript> = {}): { pages: Pages; whole: Transcript } {
  const pages = chatPages({ turns });
  const whole = transcriptOf(pages, "/sessions/ses_1/turns");
  const part = turns.slice(-30);
  return { whole, pages: { ...pages, "/sessions/ses_1/turns?limit=30&steps=fold": ok({ ...whole, turns: part, ...(turns.length > 30 ? { more: part[0]!.startedAt } : {}), ...newest }) } };
}

/** A group on a chat app where people said this many lines, and no agent a word. */
const talk = (lines: number): Pages => groupPages({ messages: Array.from({ length: lines }, (_, i) => line(`m${i + 1}`, `said ${i + 1}`, { at: at(i + 1), gatewayId: "telegram:nix" })), turns: [] });

/** Where everything stands by that layout, and where a press that goes to a message leaves the view. Answers what was gone to. */
function laidOutInRows(tall = 100): string[] {
  const gone: string[] = [];
  const rows = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>("[data-message]")];
  restores.push(
    onClass(dom.window.HTMLElement.prototype, {
      get scrollHeight() {
        return rows(this).length * tall;
      },
      get clientHeight() {
        return 800;
      },
      getBoundingClientRect() {
        const box = this.closest<HTMLElement>(".overflow-y-auto");
        const top = box && this.dataset.message ? rows(box).indexOf(this) * tall - box.scrollTop : 0;
        return { top, bottom: top + tall, left: 0, right: 0, width: 0, height: tall, x: 0, y: top } as DOMRect;
      },
      scrollIntoView() {
        gone.push(this.dataset.message!);
        const box = this.closest<HTMLElement>(".overflow-y-auto")!;
        moves(box, rows(box).indexOf(this) * tall - 350);
      },
    }),
  );
  return gone;
}
/** The view stands at `top`, and the browser says so. */
function moves(box: HTMLElement, top: number): void {
  box.scrollTop = top;
  scrolled(box);
}

const older = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-older]");
const drawn = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-message]")].map((one) => one.dataset.message!);
/** The reader, at the end of a long conversation, moves up in it. */
function goesUp(host: HTMLElement): HTMLElement {
  const box = boxOf(host)!;
  reads(box, { height: 6_000, seen: 800, top: 5_200 });
  reads(box, { height: 6_000, seen: 800, top: 4_000 });
  return box;
}
/**
 * What is drawn as the browser first has a moment to paint this message: all that the page does before that is in it, its
 * redraws too. `then`: what a person does at that moment.
 */
function asFirstSeen(id: string, then: () => void = () => {}): { drawn: string[]; text: string } {
  const first = { drawn: [] as string[], text: "" };
  let isSeen = false;
  const look = (where: Node) => {
    if (isSeen || !where.isConnected || !framed(body(), id)) return;
    isSeen = true;
    setImmediate(() => {
      Object.assign(first, { drawn: drawn(body()), text: body().textContent });
      then();
    });
  };
  const { appendChild, insertBefore } = dom.window.Node.prototype as unknown as Node;
  restores.push(
    onClass(dom.window.Node.prototype, {
      appendChild(child: Node) {
        const put = appendChild.call(this, child);
        look(this);
        return put;
      },
      insertBefore(child: Node, before: Node | null) {
        const put = insertBefore.call(this, child, before);
        look(this);
        return put;
      },
    }),
  );
  return first;
}
const isAsked = (times = 1) => eventually(() => asked.length === times, 3_000, `asked ${times} times for what is older, not ${asked.length}`);
/** All of the newest part is there and one more turn is said: by then the page has done whatever drawing that part leads to. */
async function goesOn(host: HTMLElement, { queryClient }: MountedApp, whole: Transcript): Promise<void> {
  await shows(host, "asked-t11");
  queryClient.setQueryData(["transcript", "ses_1"], { ...whole, turns: some(12, 41), more: at(12) });
  await shows(host, "t41");
}

describe("a conversation as it opens", () => {
  const both = (turns: ChatTurn[]) => turns.flatMap(({ id }) => [`asked-${id}`, id]);

  test("is seen with as much of its end as fills the window, and the rest of it comes in above, with no motion", async () => {
    const before = [{ role: "user" as const, content: "said before there were turns", at: at(0) }];
    answer(chat(some(1, 30), { earlier: before }).pages);
    const first = asFirstSeen("t30");
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t1");
      // The window is 900 px tall, and no turn is less than 80.
      expect([first.drawn, first.text.includes("said before there were turns")]).toEqual([both(some(19, 30)), false]);
      expect([drawn(host), host.textContent!.includes("said before there were turns")]).toEqual([both(some(1, 30)), true]);
      expect(contentOf(boxOf(host))!.querySelector(".animate-enter")).toBeNull();
    });
  });

  test("stays where it is as the rest comes in, and asks for nothing older because its end alone is short", async () => {
    laidOutInRows(50);
    answer(chat().pages);
    const first = asFirstSeen("t40");
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t11");
      const box = boxOf(host)!;
      // At its end, as it opened there: the eighteen turns above it put nothing it shows anywhere else.
      expect([first.drawn.length, drawn(host).length, box.scrollTop]).toEqual([24, 60, 3_000]);
      expect(framed(host, "t40")!.getBoundingClientRect().top).toBe(-50);
      expect(asked).toEqual([]);
    });
  });

  test("goes to a message that is not drawn yet, pressed the moment the line that answers it is seen", async () => {
    const gone = laidOutInRows();
    answer(chat([...some(1, 29), nth(30, { quoted: [{ id: "asked-t2", name: "Mira", text: "question 2" }] })]).pages);
    const first = asFirstSeen("t30", () => framed(body(), "asked-t30")!.querySelector<HTMLElement>("button[data-quoted]")!.click());
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => gone.length > 0, 2_000, "gone to it");
      expect([first.drawn.includes("asked-t2"), gone, framed(host, "asked-t2")!.hasAttribute("data-lit")]).toEqual([false, ["asked-t2"], true]);
    });
  });

  test.each([
    ["a chat", "/chat/ses_1", () => chat().pages, ["transcript", "ses_1"], ["t40", 24], ["asked-t11", 36]],
    ["a group on a chat app", "/chat/group/telegram/-100", () => talk(30), ["transcript", "ses_g"], ["m30", 23], ["m1", 7]],
  ] as const)("is all there for a reader who goes up at once, and they stay where they are: %s", async (_, path, pages, key, [last, seen], [first, above]) => {
    laidOutInRows();
    answer(pages());
    let client: QueryClient;
    let redrawn = 0;
    // As an agent writes its answer: drawn over and over, which puts off what waits for a quiet moment.
    const redraw = () => client.setQueryData(key, (was: Transcript) => ({ ...was, session: { ...was.session, updatedAt: (redrawn += 1) } }));
    const boxed = () => framed(body(), last)!.closest<HTMLElement>(".overflow-y-auto")!;
    const end = asFirstSeen(last, () => {
      restores.push(clearInterval.bind(null, setInterval(redraw, 1)));
      moves(boxed(), seen * 100 - 800);
      moves(boxed(), 1_000);
    });
    const page = async (host: HTMLElement) => {
      await eventually(() => framed(host, first) !== null, 2_500, "the rest of it");
      expect([end.drawn.length, boxed().scrollTop]).toEqual([seen, 1_000 + above * 100]);
    };
    await renderPage(path, page, async (queryClient) => void (client = queryClient));
  });

  test("and is not cut where all of it was seen, as it grows past the window", async () => {
    const { pages, whole } = chat(some(1, 12));
    answer(pages);
    await renderPage("/chat/ses_1", async (host, app) => {
      await shows(host, "asked-t1", "t12");
      const next = asFirstSeen("t13");
      app.queryClient.setQueryData(["transcript", "ses_1"], { ...whole, turns: some(1, 13) });
      await eventually(() => next.drawn.length > 0, 2_000, "what was said since");
      expect(next.drawn).toEqual(both(some(1, 13)));
    });
  });

  test("is seen so each time it is opened, one on a chat app too", async () => {
    const { pages, whole } = chat();
    const group = talk(30);
    const list = { ...(pages["/chat-list"]!.body as object), groups: (group["/chat-list"]!.body as { groups: unknown[] }).groups };
    answer({ ...pages, "/chat-list": ok(list), "/sessions/ses_g/turns": group["/sessions/ses_g/turns"]!, "/sessions/ses_2/turns": ok({ ...whole, session: { ...whole.session, id: "ses_2", chatId: "web-2" }, turns: [exchange("other", "elsewhere", "another chat", { sessionId: "ses_2" })] }), "/sessions/ses_2/live": ok({ turn: null, jobs: [] }) });
    await renderPage("/chat/ses_1", async (host, app) => {
      await shows(host, "asked-t11");
      app.navigate("/chat/ses_2");
      await shows(host, "other");
      const again = asFirstSeen("t40");
      app.navigate("/chat/ses_1");
      await shows(host, "asked-t11");
      expect(again.drawn).toEqual(both(some(29, 40)));
      const inGroup = asFirstSeen("m30");
      app.navigate("/chat/group/telegram/-100");
      await shows(host, "m1");
      // A line said there takes half of what a turn does.
      expect([inGroup.drawn.length, drawn(host).length]).toEqual([23, 30]);
    });
  });
});

describe("a chat with more turns than its page opens on", () => {
  test("shows the newest, and reads the rest as its reader leaves the end: above, once, and with no motion", async () => {
    const { pages, whole } = chat();
    answer(pages);
    const moving = (host: HTMLElement) => [...contentOf(boxOf(host))!.querySelectorAll(".animate-enter")].map((one) => one.closest<HTMLElement>("[data-message]")?.dataset.message);
    await renderPage("/chat/ses_1", async (host, app) => {
      await shows(host, "t40", "t11");
      expect([drawn(host)[0], older(host)?.dataset.older, older(host)?.textContent, asked.length]).toEqual(["asked-t11", "more", "", 0]);
      goesUp(host);
      await eventually(() => older(host)?.dataset.older === "reading", 2_000, "said that it is being read");
      expect(older(host)!.textContent).toBe("Reading older messages");
      await isAsked();
      asked[0]!.answer(whole);
      await shows(host, "asked-t1");
      expect(drawn(host)).toEqual(some(1, 40).flatMap(({ id }) => [`asked-${id}`, id]));
      expect([older(host), moving(host)]).toEqual([null, []]);
      goesUp(host);
      expect(asked.map(({ path }) => path)).toEqual(["/sessions/ses_1/turns"]);
      // What is said after that is news, and moves in.
      app.queryClient.setQueryData(["transcript", "ses_1"], { ...whole, turns: some(12, 41), more: at(12) });
      await shows(host, "t41");
      expect([drawn(host).length, moving(host)]).toEqual([82, ["t41"]]);
    });
  });

  test("keeps what is being read where it is, as the older ones come in above it", async () => {
    laidOutInRows();
    const { pages, whole } = chat();
    answer(pages);
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "asked-t11");
      const box = boxOf(host)!;
      moves(box, 5_200);
      moves(box, 4_000);
      await isAsked();
      // Read on a little further while it is on its way: where they are then is where they stay.
      moves(box, 3_350);
      const before = framed(host, "asked-t28")!.getBoundingClientRect().top;
      asked[0]!.answer(whole);
      await shows(host, "asked-t1");
      // Ten turns came in, two messages each.
      expect(box.scrollTop).toBe(3_350 + 20 * 100);
      expect(framed(host, "asked-t28")!.getBoundingClientRect().top).toBe(before);
    });
  });

  test("says it when they cannot be read, and reads them when asked again", async () => {
    const { pages, whole } = chat();
    answer(pages);
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t40");
      goesUp(host);
      await isAsked();
      asked[0]!.answer({ error: "no" }, 500);
      // Once more by itself, and then it is the reader's to say.
      await isAsked(2);
      asked[1]!.answer({ error: "no" }, 500);
      await eventually(() => older(host)?.dataset.older === "failed", 2_000, "said that it could not be");
      expect(older(host)!.textContent).toBe("Older messages could not be read.Try again");
      goesUp(host);
      expect(asked).toHaveLength(2);
      older(host)!.querySelector("button")!.click();
      await isAsked(3);
      asked[2]!.answer(whole);
      await shows(host, "asked-t1");
      expect(older(host)).toBeNull();
    });
  });

  test("a line that answers an older message goes to it once it is read, and the end does not take the reader back", async () => {
    const gone = laidOutInRows();
    const quoted: QuotedMessage[] = [{ id: "asked-t65", name: "Mira", text: "question 65" }, { id: "nowhere", text: "never said" }];
    const { pages, whole } = chat([...some(1, 99), nth(100, { quoted })]);
    answer(pages);
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t100");
      const box = boxOf(host)!;
      moves(box, 5_200);
      const [toOlder, toNowhere] = [...framed(host, "asked-t100")!.querySelectorAll<HTMLElement>("button[data-quoted]")] as [HTMLElement, HTMLElement];
      toOlder.click();
      await eventually(() => toOlder.getAttribute("aria-busy") === "true", 2_000, "the pressed line shows that it is on its way");
      await isAsked();
      asked[0]!.answer(whole);
      await eventually(() => gone.length > 0 && !toOlder.hasAttribute("aria-busy"), 2_000, "gone to it, and the line at rest again");
      expect([gone, framed(host, "asked-t65")!.hasAttribute("data-lit")]).toEqual([["asked-t65"], true]);
      // Further down than the view stood when it was pressed, and up from the end all the same.
      WatchedGrowth.grow(contentOf(box)!);
      expect(box.scrollTop).toBe(128 * 100 - 350);
      toNowhere.click();
      await eventually(() => body().textContent!.includes("That message is not on this page any more."), 2_000, "said that it is gone");
      expect(asked).toHaveLength(1);
    });
  });

  test("reads them at once where what is new to its reader begins before the newest part, and the line stands over it", async () => {
    dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { "agent:nouva": at(5) + 2_000 }, groups: 0 }));
    const { pages, whole } = chat();
    answer(pages);
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t40");
      await isAsked();
      asked[0]!.answer(whole);
      await eventually(() => body().textContent!.includes("35 new messages"), 2_000, "the line, with the count of all that came");
      const text = host.textContent!;
      expect(text.indexOf("answer 5")).toBeLessThan(text.indexOf("35 new messages"));
      expect(text.indexOf("35 new messages")).toBeLessThan(text.indexOf("answer 6"));
    });
  });

  test("does not ask for them where what is new to its reader is all there", async () => {
    dom.localStorage.setItem("nouride-chat-seen", JSON.stringify({ since: NOW - 30 * 86_400_000, rows: { "agent:nouva": at(20) + 2_000 }, groups: 0 }));
    const { pages, whole } = chat();
    answer(pages);
    await renderPage("/chat/ses_1", async (host, app) => {
      await eventually(() => body().textContent!.includes("20 new messages"), 4_000, "the line");
      await goesOn(host, app, whole);
      expect([asked.length, older(host)?.dataset.older]).toEqual([0, "more"]);
    });
  });

  test("reads them where the newest do not fill the screen: nobody can go up in what does not scroll", async () => {
    const tall = (height: number) =>
      onClass(dom.window.HTMLElement.prototype, {
        get scrollHeight() {
          return height;
        },
        get clientHeight() {
          return 800;
        },
      });
    const { pages, whole } = chat();
    answer(pages);
    restores.push(tall(1_700));
    await renderPage("/chat/ses_1", async (host, app) => {
      await goesOn(host, app, whole);
      expect([asked.length, older(host)?.dataset.older]).toEqual([0, "more"]);
    });
    restores.pop()!();
    restores.push(tall(1_500));
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t40");
      await isAsked();
    });
  });

  test("opened again, or another one opened after it, begins with its newest part", async () => {
    const { pages, whole } = chat();
    answer({ ...pages, "/sessions/ses_2/turns": ok({ ...whole, session: { ...whole.session, id: "ses_2", chatId: "web-2" }, turns: [exchange("other", "elsewhere", "another chat", { sessionId: "ses_2" })] }), "/sessions/ses_2/live": ok({ turn: null, jobs: [] }) });
    await renderPage("/chat/ses_1", async (host, app) => {
      await shows(host, "t40");
      goesUp(host);
      await isAsked();
      asked[0]!.answer(whole);
      await shows(host, "asked-t1");
      app.navigate("/chat/ses_2");
      await shows(host, "other");
      app.navigate("/chat/ses_1");
      await shows(host, "asked-t11");
      expect([drawn(host)[0], older(host)?.dataset.older]).toEqual(["asked-t11", "more"]);
      // What was read of it is still here.
      goesUp(host);
      await shows(host, "asked-t1");
      expect(asked).toHaveLength(1);
    });
  });

  test("as turns go on ending, the older part is read again before the newest has moved on past it", async () => {
    const { pages, whole } = chat();
    answer(pages);
    await renderPage("/chat/ses_1", async (host, app) => {
      await shows(host, "t40");
      goesUp(host);
      await isAsked();
      asked[0]!.answer(whole);
      await shows(host, "asked-t1");
      const goesOn = (last: number) => app.queryClient.setQueryData(["transcript", "ses_1"], { ...whole, turns: some(last - 29, last), more: at(last - 29) });
      goesOn(60);
      await shows(host, "t60");
      expect(drawn(host)[0]).toBe("asked-t1");
      expect(asked).toHaveLength(1);
      goesOn(61);
      await isAsked(2);
      asked[1]!.answer({ ...whole, turns: some(1, 61) });
      await eventually(() => drawn(host).length === 122, 2_000, "all sixty-one, each once");
    });
  });
});

describe("a conversation that is all there", () => {
  test("has nothing over it, and asks for nothing as its reader goes up", async () => {
    answer(chat(some(1, 30)).pages);
    await renderPage("/chat/ses_1", async (host) => {
      await shows(host, "t30", "asked-t1");
      goesUp(host);
      await eventually(() => host.querySelector('button[aria-label^="Go to the newest message"]') !== null, 2_000, "gone up");
      expect([older(host), asked.length]).toEqual([null, 0]);
    });
  });
});

describe("a room", () => {
  const MESSAGES = Array.from({ length: 40 }, (_, i) => line(`m${i + 1}`, `said ${i + 1}`, { at: at(i + 1) }));
  const TURNS = MESSAGES.map((message, i) => answered(`r${i + 1}`, "nix", `replied ${i + 1}`, { startedAt: message.at + 1, endedAt: message.at + 2, messageId: message.id }));
  const PIN = { id: "m2", name: "Mira", text: "said 2", at: NOW };

  function pages(more: Partial<Parameters<typeof roomPages>[0]> = {}) {
    const all = roomPages({ messages: MESSAGES, turns: TURNS, ...more });
    const whole = transcriptOf(all, "/rooms/room_1/turns");
    return { whole, pages: { ...all, "/rooms/room_1/turns?limit=30&steps=fold": ok({ ...whole, turns: TURNS.slice(10), messages: MESSAGES.slice(10), more: MESSAGES[10]!.at }) } };
  }

  test("has its older messages and its older turns read together, by the room", async () => {
    const room = pages();
    answer(room.pages);
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "m11", "r40");
      expect(framed(host, "m10")).toBeNull();
      goesUp(host);
      await isAsked();
      expect(asked[0]!.path).toBe("/rooms/room_1/turns");
      asked[0]!.answer(room.whole);
      await shows(host, "m1", "r1");
      expect(drawn(host)).toEqual(MESSAGES.flatMap((message, i) => [message.id, `r${i + 1}`]));
    });
  });

  test("a pin of an older message goes to it once it is read; of one that is not there, it is read where it is pinned", async () => {
    const shown: string[] = [];
    restores.push(onClass(dom.window.HTMLElement.prototype, { scrollIntoView() { shown.push(this.dataset.message ?? ""); } }));
    const room = pages({ pins: [PIN, { ...PIN, id: "gone", text: "a long time ago, and all of it" }] });
    answer(room.pages);
    await renderPage("/chat/room/room_1", async (host) => {
      await shows(host, "r40");
      const press = (words: string) => [...host.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent?.includes(words));
      [...host.querySelectorAll<HTMLElement>("button")].find((button) => /^Pins/.test(button.textContent ?? ""))!.click();
      await eventually(() => press("said 2") !== undefined && press("a long time ago") !== undefined, 2_000, "the pins");
      shown.length = 0;
      press("said 2")!.click();
      await isAsked();
      asked[0]!.answer(room.whole);
      await eventually(() => shown.includes("m2"), 2_000, "gone to it");
      press("a long time ago")!.click();
      await eventually(() => press("a long time ago")!.querySelector(".whitespace-pre-wrap") !== null, 2_000, "read where it is");
    });
  });
});

test("a group on a chat app begins where every agent's side has begun, and is whole once each side is read", async () => {
  const messages = Array.from({ length: 40 }, (_, i) => line(`m${i + 1}`, `said ${i + 1}`, { at: at(i + 1), gatewayId: "telegram:nix" }));
  const reply = (agentId: string, n: number) => answered(`${agentId}-${n}`, agentId, `${agentId} on ${n}.`, { chatId: "-100", sessionId: `ses_${agentId}`, startedAt: at(n) + 1, endedAt: at(n) + 2 });
  const base = groupPages({ messages, turns: [] });
  const group = (base["/chat-list"]!.body as { groups: Record<string, unknown>[] }).groups[0]!;
  const sides = { nix: { turns: [reply("nix", 3), reply("nix", 35)], from: 11 }, nouva: { turns: [reply("nouva", 21), reply("nouva", 36)], from: 21 } };
  const whole = (agent: keyof typeof sides): Transcript => ({ ...transcriptOf(base, "/sessions/ses_g/turns"), room: null, messages: agent === "nix" ? messages : [], turns: agent === "nix" ? sides.nix.turns : [reply("nouva", 12), ...sides.nouva.turns] });
  const newest = (agent: keyof typeof sides) => {
    const { from, turns } = sides[agent];
    return ok({ ...whole(agent), messages: whole(agent).messages!.filter((one) => one.at >= at(from)), turns: turns.filter((turn) => turn.startedAt >= at(from)), more: at(from) });
  };
  answer({
    ...base,
    "/chat-list": ok({ agents: [], rooms: [], gone: [], groups: [{ ...group, agents: ["nix", "nouva"], sessions: ["nix", "nouva"].map((agentId) => ({ agentId, sessionId: `ses_${agentId}`, gatewayId: `telegram:${agentId}` })) }] }),
    "/sessions/ses_nix/turns?limit=30&steps=fold": newest("nix"),
    "/sessions/ses_nouva/turns?limit=30&steps=fold": newest("nouva"),
  });
  const words = (host: HTMLElement) => contentOf(boxOf(host))!.textContent!;
  await renderPage("/chat/group/telegram/-100", async (host) => {
    // Nix's side goes back to the 11th line, and Nouva's only to the 21st: what was said between them has no answer of hers.
    await eventually(() => boxOf(host) !== null && words(host).includes("nouva on 36.") && words(host).includes("said 21"), 4_000, "the group, from the 21st line on");
    expect([words(host).includes("said 20"), older(host)?.dataset.older]).toEqual([false, "more"]);
    goesUp(host);
    await isAsked(2);
    for (const one of asked) one.answer(whole(one.path.includes("nix") ? "nix" : "nouva"));
    await eventually(() => words(host).includes("nix on 3."), 2_000, "all of it");
    expect([words(host).includes("said 1"), words(host).includes("nouva on 12."), older(host)]).toEqual([true, true, null]);
  });
});

test("a mission's page calls its turns by their numbers, so it draws none before it has them all", async () => {
  const mission = WIRE["/missions/msn_1"] as { sessionId: string };
  const turns = some(1, 40).map((turn) => ({ ...turn, sessionId: mission.sessionId }));
  const whole = { ...(chatPages({ turns })["/sessions/ses_1/turns"]!.body as Transcript) };
  answer({ [`/sessions/${mission.sessionId}/turns?limit=30&steps=fold`]: ok({ ...whole, turns: turns.slice(10), more: turns[10]!.startedAt }), [`/sessions/${mission.sessionId}/live`]: ok({ turn: null, jobs: [] }) });
  await renderPage("/missions/msn_1", async (host) => {
    await isAsked();
    await eventually(() => older(host)?.textContent === "Reading older turns", 2_000, "said that they are being read");
    expect(host.querySelector("[data-turns]")).toBeNull();
    asked[0]!.answer(whole);
    await eventually(() => host.querySelector("[data-turns]") !== null, 2_000, "the turns");
    expect(host.querySelector("[data-turns]")!.textContent).toContain("Turn 40");
    expect(host.querySelector("[data-turns]")!.textContent).toContain("Show 35 older turns");
  });
});

test("a file of an older turn opens beside its chat", async () => {
  const notes = { name: "notes.txt", mimeType: "text/plain", kind: "document", direction: "out" as const, bytes: 5, url: "turns/t2/files/0" };
  const { pages, whole } = chat([nth(1), nth(2, { attachments: [notes] }), ...some(3, 40)]);
  answer({ ...pages, "/sessions/ses_1/turns/t2/files/0": { status: 200, body: "an old note", type: "text/plain" } as { status: number; body: unknown } });
  const title = () => body().querySelector("[data-pane-title]")?.textContent;
  await renderPage("/chat/ses_1?pane=file:t2/0", async () => {
    await isAsked();
    expect(title()).toBe("Opening…");
    asked[0]!.answer(whole);
    await eventually(() => title() === "notes.txt", 3_000, "the file");
  });
  // And where it cannot be read, that is said, and not that the chat has no such file.
  asked = [];
  await renderPage("/chat/ses_1?pane=file:t2/0", async () => {
    await isAsked();
    asked[0]!.answer({ error: "no" }, 500);
    await isAsked(2);
    asked[1]!.answer({ error: "no" }, 500);
    await eventually(() => body().querySelector('[data-pane] [data-older="failed"]') !== null, 3_000, "said so");
    expect(title()).toBe("Not opened");
  });
});
