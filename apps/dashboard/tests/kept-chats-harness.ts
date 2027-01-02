/**
 * A browser that keeps the chats it reads, opened as the app is: what was kept is put on the page first, and everything
 * the page reads is asked for at once (`main.tsx`). For the tests of what is kept (`mount-device-copy.test.ts`) and of
 * that one request (`mount-chat-open.test.ts`).
 */

import { afterEach, beforeEach } from "bun:test";
import type { ChatListPayload, ChatOpenPayload, ChatTurn, Transcript } from "@nouride/wire";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { fakeIndexedDb, type FakeIndexedDb } from "./fake-indexed-db.ts";
import { answer, dom, renderPage, useMountHarness, WIRE, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

const lent = borrowedGlobals();
export let browser: FakeIndexedDb;
let stop: (() => void) | undefined;
let near: typeof fetch;

/** The mounted pages' hooks, and a browser with nothing kept in it before each test. */
export function useKeptChats(): void {
  useMountHarness();
  beforeEach(async () => {
    browser = fakeIndexedDb();
    lent.borrow({ indexedDB: browser.indexedDB });
    (await import("@/commons/lib/device-store")).letGoOfStore();
    near = globalThis.fetch;
  });
  afterEach(() => {
    globalThis.fetch = near;
    stop?.();
    stop = undefined;
    lent.giveBack();
  });
}

export const ok = (body: unknown) => ({ status: 200, body });
export const TRANSCRIPT = WIRE["/sessions/ses_1/turns"] as Transcript;
const TURN = TRANSCRIPT.turns[0]!;
export const turn = (id: string, reply: string): ChatTurn => ({ ...TURN, id, prompt: `asked ${id}`, reply, startedAt: Date.now() - 60_000, endedAt: Date.now() - 55_000 });
export const transcript = (...turns: ChatTurn[]): Transcript => ({ ...TRANSCRIPT, turns });
export const NOTHING = { session: null, earlier: [], turns: [], events: [], room: null, messages: [] };
export const LIST: ChatListPayload = {
  gone: [],
  agents: [{ agentId: "nouva", sessionId: "ses_1", at: Date.now() - 55_000, last: { from: "agent", name: "nouva", text: "the last line" }, working: true, helpers: 2 }],
  rooms: [{ chatId: "room_1", title: "Launch", members: ["nouva"], at: Date.now() - 50_000, last: { from: "agent", name: "nouva", text: "in the room" }, working: false, untagged: "nouva" }],
  groups: [{ platform: "telegram", chatId: "-100", name: "Nouverse Office", agents: ["nouva"], sessions: [{ agentId: "nouva", sessionId: "ses_g1", gatewayId: "telegram:nouva" }], at: Date.now() - 40_000, working: false, people: 1 }],
};
export const ROOM = { gatewayId: "web:dashboard", chatId: "room_1", title: "Launch", createdAt: 1, untagged: "nouva", members: [{ agentId: "nouva", addedAt: 1 }] };
/** A mission that is over, and its conversation. */
const MISSION = WIRE["/missions/msn_1"] as { sessionId: string; mission: Record<string, unknown> };
export const READ = {
  "/missions/msn_1": ok({ ...MISSION, mission: { ...MISSION.mission, status: "stopped", seen: "ended", endedAt: Date.now() - 50_000 } }),
  [`/sessions/${MISSION.sessionId}/turns`]: ok({ ...transcript(turn("t5", "said in the mission")), session: { ...TRANSCRIPT.session, id: MISSION.sessionId, chatId: "mission-1" } }),
  [`/sessions/${MISSION.sessionId}/live`]: ok({ turn: null, jobs: [] }),
  "/chat-list": ok(LIST),
  "/sessions/ses_1/turns": ok(transcript(turn("t1", "kept words"))),
  "/sessions/ses_1/live": ok({ turn: null, jobs: [] }),
  "/sessions/ses_2/turns": ok({ ...transcript(turn("t2", "the other chat's words")), session: { ...TRANSCRIPT.session, id: "ses_2", chatId: "web-2" } }),
  "/sessions/ses_2/live": ok({ turn: null, jobs: [] }),
  "/sessions/ses_2/notes": ok(WIRE["/sessions/ses_1/notes"]),
  "/sessions/ses_g1/turns": ok({ ...transcript(turn("t3", "said in the group")), session: { ...TRANSCRIPT.session, id: "ses_g1", chatId: "-100", gatewayId: "telegram:nouva" } }),
  "/rooms/room_1": ok({ room: ROOM }),
  "/rooms/room_1/turns": ok({ ...NOTHING, room: ROOM, turns: [turn("t4", "answered in the room")] }),
  "/rooms/room_1/live": ok({ turns: [], jobs: [] }),
};

export const SHAPE = '[aria-busy="true"][aria-label="loading"]';
/** Whether a loading shape was drawn at all since the page was opened, for however short a time. */
export let shapeDrawn = false;
export const forgetShape = (): void => void (shapeDrawn = false);
/** What was put on the page from this browser before it was drawn, of what every page of Chats is drawn with. */
export let put: unknown[] = [];
/**
 * The page opened in this browser as `main.tsx` opens it: what was kept is put on it first, and the rest asked for at once.
 * `between`: what happens in the browser after that, before the page is drawn.
 */
export async function open(path: string, interact: (host: HTMLElement, app: MountedApp) => Promise<void>, between?: () => Promise<void>): Promise<void> {
  const { drawFromDevice, keepOnDevice } = await import("@/commons/lib/device-copy");
  const { openWithPage } = await import("@/commons/lib/chat-open");
  // A page of its own, with nothing of the last one's memory: what it knows it has from the browser.
  stop?.();
  (await import("@/commons/lib/answers")).forgetAnswers();
  shapeDrawn = false;
  const watch = new MutationObserver((changes) => {
    for (const node of changes.flatMap((change) => [...change.addedNodes])) if (node.nodeType === 1) shapeDrawn ||= (node as Element).matches(SHAPE) || (node as Element).querySelector(SHAPE) !== null;
  });
  watch.observe(dom.document.body as unknown as Node, { childList: true, subtree: true });
  try {
    await renderPage(path, interact, async (queryClient) => {
      stop = keepOnDevice(queryClient);
      await drawFromDevice(queryClient, `/dashboard${path}`);
      openWithPage(`/dashboard${path}`, queryClient);
      put = ["status", "approvals", "access"].filter((name) => queryClient.getQueryData([name]) !== undefined);
      await between?.();
    });
  } finally {
    watch.disconnect();
  }
}
/** Opened once near its Nouride and read, so that this browser keeps it. */
export const readOnce = (path: string, words: string) =>
  open(path, async () => {
    answer(READ);
    await eventually(() => browser.found().includes(words) && browser.rows("page").length === 2, 3_000, "what was read, kept");
  });
export const before = async (path = "/chat/ses_1", words = "kept words") => {
  answer(READ);
  await readOnce(path, words);
};

/** Nothing crosses the link until `arrives`: a page far from its Nouride, whose questions are on their way. */
export function farAway(): { arrives: () => void; asked: string[]; queries: string[]; opens: Opened[] } {
  const asked: string[] = [];
  const queries: string[] = [];
  const opens: Opened[] = [];
  let arrives = () => {};
  const crossed = new Promise<void>((resolve) => (arrives = resolve));
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const { pathname, search, searchParams } = new URL(String(input instanceof Request ? input.url : input), "http://localhost");
    asked.push(pathname);
    queries.push(search);
    await crossed;
    const answered = await near(input, init);
    if (pathname === "/api/control/chat/open") opens.push({ since: new Map(searchParams.get("since")!.split(",").map((part) => part.split(".") as [string, string | undefined])), answer: (await answered.clone().json()) as ChatOpenPayload });
    return answered;
  }) as typeof fetch;
  return { arrives, asked, queries, opens };
}
/** One opening's request (`/chat/open`): each part it named, with the mark it had of it, and what it was answered. */
export interface Opened {
  since: Map<string, string | undefined>;
  answer: ChatOpenPayload;
}

export function looked(state: "hidden" | "visible"): void {
  Object.defineProperty(dom.document, "visibilityState", { value: state, configurable: true });
  Object.defineProperty(dom.document, "hidden", { value: state === "hidden", configurable: true });
  dom.document.dispatchEvent(new dom.Event("visibilitychange"));
}
/** The page put away, which is the last it is told: what it read and had not written down yet is written now. */
export async function putAway(): Promise<void> {
  looked("hidden");
  Object.defineProperty(dom.document, "visibilityState", { value: "visible", configurable: true });
  Object.defineProperty(dom.document, "hidden", { value: false, configurable: true });
  await browser.quiet();
}
/** From here on the page's timers of half a second and more never end, as on a phone that stops a page once it is put away. */
export function stopsLongTimers(): void {
  const { setTimeout: later } = globalThis;
  lent.borrow({ setTimeout: ((run: () => void, ms = 0) => later(run, ms < 500 ? ms : 60_000)) as typeof setTimeout });
}
/** Another tab is looked at, and then this one again, each of them drawn. */
export async function lookedAtAgain(): Promise<void> {
  const { flushSync } = await import("react-dom");
  flushSync(() => looked("hidden"));
  flushSync(() => looked("visible"));
}

/** Once the page has asked for nothing for a while: what it was going to ask for has been asked. */
export async function calm(app: MountedApp): Promise<void> {
  let still = 0;
  await eventually(() => (still = app.queryClient.isFetching() === 0 ? still + 1 : 0) > 5, 3_000, "a page that asks for nothing more");
}

export const line = (host: HTMLElement) => host.querySelector("[data-chat-status], [data-from-device]")?.textContent ?? "";
export const says = (host: HTMLElement, words: string) => (host.textContent ?? "").includes(words);
export const box = (host: HTMLElement) => host.querySelector("textarea") !== null;
