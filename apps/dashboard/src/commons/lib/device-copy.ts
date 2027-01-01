/**
 * The chats drawn from this device before the daemon is asked, and kept again as it answers.
 *
 * Far from its Nouride, a conversation read an hour ago opened on a skeleton until the whole of it had crossed the link
 * again. What a page reads is the same answers every time, so this browser keeps the last ones (`device-store.ts`) and
 * puts them where the page looks for them, its query cache, before the page is drawn. Each is stale by definition: the
 * page asks the daemon as it always did, and the answer takes the copy's place. So there is no second way to draw a
 * conversation, and nothing here decides what is true.
 *
 * Kept: what every page of Chats is drawn with, and each conversation as it is read. Drawn on Chats alone, where a line
 * says so until the daemon has answered (`FromDevice.tsx`): a list of things to decide, on a page of its own, is not
 * shown as it was some time ago. A conversation the daemon no longer has is dropped with its answer. All of it goes with
 * the session (`session.ts`, `sign-out.tsx`), and a person who wants none of it kept turns it off on My Account.
 */

import { hashKey, type QueryClient, type QueryKey } from "@tanstack/react-query";
import type { ChatListPayload, HealthPayload, Principal, Transcript } from "@nouride/wire";
import { keepNow, keptNow, isBoolean, useKept } from "@/commons/hooks/use-kept";
import { ApiError } from "./api.client";
import { bundleVersion } from "./bundle";
import { dropChat, emptyStore, keepChat, keepFrame, keepOf, letGoOfStore, readStore, takeStore, type Held, type KeptParts, type Wanted } from "./device-store";
import { accountIn, lastSession } from "./last-session";

/** A conversation as its page names it: one agent's by its session, a room by its chat. */
export interface ChatPlace {
  sessionId?: string | undefined;
  roomChatId?: string | undefined;
}

/** One answer of the daemon's: its name in the store, and where the page looks for it. */
interface Part {
  name: string;
  key: QueryKey;
}

/** What is drawn around a conversation: the list of chats, the agents, and what the menu counts. */
const FRAME: readonly Part[] = [
  { name: "status", key: ["status"] },
  { name: "chats", key: ["chat-list", "mine"] },
  { name: "approvals", key: ["approvals"] },
  { name: "access", key: ["access"] },
  { name: "gateways", key: ["gateways"] },
  { name: "drafts", key: ["skill-drafts"] },
  { name: "steps", key: ["automations", "waiting"] },
  { name: "missions", key: ["missions", "home"] },
  { name: "proposals", key: ["memory-proposals"] },
  { name: "knowledge", key: ["knowledge"] },
  { name: "health", key: ["health"] },
  { name: "commands", key: ["commands"] },
];

export const transcriptKey = ({ sessionId, roomChatId }: ChatPlace): QueryKey => (roomChatId ? ["transcript", "room", roomChatId] : ["transcript", sessionId]);

/** What a conversation is drawn from. */
function partsOf(place: ChatPlace): readonly Part[] {
  const transcript = { name: "transcript", key: transcriptKey(place) };
  if (place.roomChatId) return [transcript, { name: "room", key: ["rooms", place.roomChatId] }, { name: "pins", key: ["rooms", place.roomChatId, "pins"] }];
  return [transcript, { name: "notes", key: ["notes", place.sessionId] }, { name: "choices", key: ["chat-choices", place.sessionId] }, { name: "artifact", key: ["active-artifact", place.sessionId] }];
}

/** Its name in the store, or none for a chat not begun. */
function idOf({ sessionId, roomChatId }: ChatPlace): string | undefined {
  if (roomChatId) return `room ${roomChatId}`;
  return sessionId ? `session ${sessionId}` : undefined;
}

/** The conversation a transcript's key is of. */
function placeOf(key: QueryKey): ChatPlace | null {
  if (key[0] !== "transcript") return null;
  const [, first, second] = key;
  if (first === "room") return typeof second === "string" ? { roomChatId: second } : null;
  return typeof first === "string" ? { sessionId: first } : null;
}

/** What an address of Chats opens, by itself: nothing for one that names no conversation; null for any other page. */
function placeAt(pathname: string): ChatPlace | null {
  const parts = /^\/dashboard\/chat(?:\/([^/]+))?(?:\/([^/]+))?(?:\/[^/]+)?\/?$/.exec(pathname);
  if (!parts) return null;
  const [, first, second] = parts;
  try {
    if (first && !second) return { sessionId: decodeURIComponent(first) };
    return first === "room" && second ? { roomChatId: decodeURIComponent(second) } : {};
  } catch {
    return {};
  }
}

const KEEP_CHATS = "nouride-keep-chats";
/** Whether this browser keeps chats at all: yes, until the person says otherwise here (`useKeepsChats`). */
const keepsChats = (): boolean => keptNow(KEEP_CHATS, true, isBoolean);

/**
 * Whose the store is: the account, what it may open, and the dashboard that reads it. An admin opens everybody's chats,
 * so an account that is one no more does not find the copies of them it read while it was. And another version of the
 * dashboard may not read what this one was answered: after an update it begins with an empty store.
 */
const accountOf = (principal: Principal): string => `${bundleVersion() ?? ""} ${principal.kind} ${accountIn(principal)} ${principal.role}`;

/**
 * The longest a page waits for what this browser keeps, which answers in a few hundredths of a second. One that takes
 * longer is not waited for: the page is then drawn from the daemon, as it always was.
 */
const WAIT_MS = 400;

const inTime = <T>(reading: Promise<T>): Promise<T | undefined> => Promise.race([reading, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), WAIT_MS))]);

/** What this page has done with the store: the app's query client, what was drawn from it and when that was read. */
let client: QueryClient | null = null;
/** By a query's key as its cache has it: when the copy put there was read. */
const drawn = new Map<string, number>();
/** The conversations the store was asked for that it holds nothing of: not asked for again while the page is open. */
const notKept = new Set<string>();
let framed = false;

/** A copy says what was said, not what goes on: that an agent was at work as it was read is left out of the list. */
function stilled(name: string, data: unknown): unknown {
  if (name !== "chats") return data;
  const list = data as ChatListPayload;
  const still = <T extends { working: boolean }>(row: T): T => ({ ...row, working: false });
  return { ...list, agents: list.agents.map((row) => ({ ...still(row), helpers: 0 })), rooms: list.rooms.map(still), groups: list.groups.map(still) };
}

/**
 * Puts what was kept where the page looks for it, marked as stale whatever its age: a list the page otherwise reads once
 * (the slash commands) is asked for again too. What the page has read itself is newer, and stays.
 */
function draw(queryClient: QueryClient, parts: readonly Part[], kept: KeptParts | undefined): void {
  if (!kept) return;
  for (const { name, key } of parts) {
    const part = kept[name];
    if (!part || queryClient.getQueryData(key) !== undefined) continue;
    queryClient.setQueryData(key, stilled(name, part.data), { updatedAt: part.at });
    queryClient.getQueryCache().find({ queryKey: key, exact: true })?.invalidate();
    drawn.set(hashKey(key), part.at);
  }
}

const onPage = (queryClient: QueryClient, place: ChatPlace): boolean => queryClient.getQueryData(transcriptKey(place)) !== undefined;

/** What the page has nothing of yet, of these conversations and, for Chats, of what is around them. */
function wantedFor(queryClient: QueryClient, places: readonly ChatPlace[], frame: boolean): Wanted {
  const chats = places.filter((place) => !onPage(queryClient, place)).flatMap((place) => idOf(place) ?? []);
  return { frame: frame && !framed, chats: chats.filter((id) => !notKept.has(id)) };
}

function drawHeld(queryClient: QueryClient, places: readonly ChatPlace[], wanted: Wanted, held: Held | null | undefined): void {
  if (wanted.frame) {
    framed = true;
    draw(queryClient, FRAME, held?.frame);
  }
  for (const place of places) draw(queryClient, partsOf(place), held?.chats[idOf(place) ?? ""]);
  for (const id of wanted.chats) if (!held?.chats[id]) notKept.add(id);
}

/**
 * As the page opens, before it is drawn: the store is taken for the account that was signed in here last and did not
 * sign out (`last-session.ts`), as the layout itself is drawn, and on Chats the page is drawn from it.
 */
export async function drawFromDevice(queryClient: QueryClient, pathname: string): Promise<void> {
  const session = lastSession();
  if (!session || !keepsChats()) return;
  const place = placeAt(pathname);
  const wanted = place ? wantedFor(queryClient, [place], true) : { frame: false, chats: [] };
  const held = await inTime(takeStore(accountOf(session.principal), Date.now(), wanted));
  if (place && held !== undefined) drawHeld(queryClient, [place], wanted, held);
}

/** Whether these can be drawn now: the page has them, or this device has nothing of them, or keeps none. */
export const readyToDraw = (places: readonly ChatPlace[]): boolean => client === null || !keepsChats() || wantedFor(client, places, false).chats.length === 0;

/** What is opened after the page was, put on it from this device. `frame`: on Chats, with what is around a conversation. */
export async function fillFromDevice(places: readonly ChatPlace[], { frame = false } = {}): Promise<void> {
  const queryClient = client;
  if (!queryClient || !keepsChats()) return;
  const wanted = wantedFor(queryClient, places, frame);
  if (!wanted.frame && wanted.chats.length === 0) return;
  drawHeld(queryClient, places, wanted, await inTime(readStore(wanted)));
}

/** Whether a query holds what was put there from this device, which the daemon has not answered for since. */
const isCopy = (key: QueryKey, state: { data: unknown; dataUpdatedAt: number } | undefined): boolean => state?.data !== undefined && drawn.get(hashKey(key)) === state.dataUpdatedAt;

/**
 * Gone from Chats: what is around a conversation there is a list of its own elsewhere, of things to decide, with no line
 * to say how old it is. What is still a copy of it is taken off the page, which then waits for the daemon's answer.
 */
export function leaveCopies(queryClient: QueryClient): void {
  framed = false;
  for (const { key } of FRAME) if (isCopy(key, queryClient.getQueryState(key))) void queryClient.resetQueries({ queryKey: key, exact: true });
}

/** When what the page shows was read, while it is this device's copy, and whether it cannot be read again now. */
export interface CopyShown {
  at: number;
  away: boolean;
}

/** Of what these queries hold, what is still a copy: the oldest's time, and whether the daemon does not answer for one. */
export function copyShown(queryClient: QueryClient, keys: readonly QueryKey[]): CopyShown | null {
  const copies = keys.flatMap((key) => {
    const state = queryClient.getQueryState(key);
    return state && isCopy(key, state) ? [state] : [];
  });
  if (copies.length === 0) return null;
  const away = copies.some((state) => state.fetchFailureCount > 0 || state.status === "error" || state.fetchStatus === "paused");
  return { at: Math.min(...copies.map((state) => state.dataUpdatedAt)), away };
}

/** What the page has of these answers, as it read them. */
function held(queryClient: QueryClient, parts: readonly Part[]): KeptParts {
  const kept: KeptParts = {};
  for (const { name, key } of parts) {
    const state = queryClient.getQueryState(key);
    if (state?.data !== undefined) kept[name] = { data: state.data, at: state.dataUpdatedAt };
  }
  return kept;
}

/** What is kept of a conversation read just now: nothing of one the daemon does not have for this account any more. */
function keepPlace(queryClient: QueryClient, place: ChatPlace, id: string): void {
  const parts = held(queryClient, partsOf(place));
  const transcript = parts.transcript?.data as Transcript | undefined;
  if (!transcript) return;
  const empty = transcript.turns.length === 0 && transcript.earlier.length === 0 && (transcript.messages ?? []).length === 0;
  // Deleted, here or elsewhere, or not theirs to open: the daemon answers each as a conversation of nothing.
  if (!place.roomChatId && empty && transcript.session === null) void dropChat(id);
  // One whose first turn is still at work has nothing to draw yet either, and is no empty chat.
  else if (place.roomChatId || !empty) void keepChat(id, parts);
}

/** A conversation is written down this long after it was read, so that its small answers beside it are written with it. */
const SETTLE_MS = 500;

/**
 * Called once, with the app's query client: each conversation is kept as it is read, with what is around it as it stands,
 * and once more as the page is put away, which is the last a phone tells it. Answers how to stop.
 */
export function keepOnDevice(queryClient: QueryClient): () => void {
  client = queryClient;
  const read = new Map<string, ChatPlace>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    clearTimeout(timer);
    timer = undefined;
    if (keepsChats()) {
      void keepFrame(held(queryClient, FRAME));
      for (const [id, place] of read) keepPlace(queryClient, place, id);
    }
    read.clear();
  };
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    const { query } = event;
    const place = placeOf(query.queryKey);
    const id = place ? idOf(place) : undefined;
    if (event.type === "removed") {
      drawn.delete(query.queryHash);
      if (id) notKept.delete(id);
    }
    if (event.type !== "updated") return;
    // What was put there from this device says nothing new of itself.
    if (event.action.type === "success" && !event.action.manual) {
      const install = query.queryKey[0] === "health" ? (query.state.data as HealthPayload).install : undefined;
      if (install) void keepOf(install);
      if (place && id) {
        read.set(id, place);
        timer ??= setTimeout(write, SETTLE_MS);
      }
    }
    if (id && event.action.type === "error" && event.action.error instanceof ApiError && event.action.error.status === 404) void dropChat(id);
  });
  const away = () => {
    if (document.visibilityState !== "hidden") return;
    for (const query of queryClient.getQueryCache().findAll({ queryKey: ["transcript"], type: "active" })) {
      const place = placeOf(query.queryKey);
      const id = place ? idOf(place) : undefined;
      if (place && id) read.set(id, place);
    }
    write();
  };
  document.addEventListener("visibilitychange", away);
  return () => {
    unsubscribe();
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", away);
    letGoOfStore();
    client = null;
    drawn.clear();
    notKept.clear();
    framed = false;
  };
}

/** The daemon said who is signed in, to a question sent at `askedAt`: what is kept from here on is theirs. */
export function keepFor(principal: Principal, askedAt: number): void {
  if (keepsChats()) void takeStore(accountOf(principal), askedAt);
}

/** A conversation deleted on this page: gone from this device as well, and not when it is next asked for. */
export function forgetChat(place: ChatPlace): void {
  const id = idOf(place);
  if (id) void dropChat(id);
}

/** Nothing of the chats left on this device: signed out, a session that ended, or the keeping turned off. */
export async function forgetChats(): Promise<void> {
  await inTime(emptyStore());
}

/** Whether this browser keeps chats, and the choice: off, what it kept is gone at once. */
export function useKeepsChats(principal: Principal | null): [boolean, (on: boolean) => void] {
  const [on] = useKept(KEEP_CHATS, true, isBoolean);
  return [
    on,
    (next) => {
      keepNow(KEEP_CHATS, next);
      if (!next) void forgetChats();
      else if (principal) keepFor(principal, Date.now());
    },
  ];
}
