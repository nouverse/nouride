/**
 * A room and a chat with one agent as the daemon answers for them, for the tests that open one: what its messages can do
 * and what the room's settings change. Hand-written over the engine's own answers (`WIRE`): which messages a room holds
 * is the test's to say.
 */

import type { ChatTurn, LiveTurn, OpenRoom, RoomMessage, RoomPin, RoomTopic, UntaggedAnswer } from "@nouride/wire";
import { WIRE } from "./mount-harness.ts";

type Pages = Record<string, { status: number; body: unknown }>;
export const ok = (body: unknown) => ({ status: 200, body });
export const NOW = Date.now();
const MINUTE = 60_000;
const DASHBOARD = "web:dashboard";

const STATUS = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const ME = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;

export const nameOf = (id: string): string => id[0]!.toUpperCase() + id.slice(1);
/** Who the page is signed in as: Mira. */
export const as = (role: "admin" | "operator" | "viewer") => ({ ...ME, role, user: { ...ME.user, id: "acc_mira", username: "mira", displayName: "Mira", role } });

/** What Mira said in the room, unless another is named. */
export const line = (id: string, text: string, more: Partial<RoomMessage> = {}): RoomMessage => ({ id, gatewayId: DASHBOARD, chatId: "room_1", senderId: "acc_mira", senderName: "Mira", text, at: NOW - 30 * MINUTE, ...more });
/** What an agent answered: in the room, unless the turn says where. */
export const answered = (id: string, agentId: string, reply: string, more: Partial<ChatTurn> = {}): ChatTurn => ({ id, agentId, chatId: "room_1", sessionId: `ses_${agentId}`, status: "done", prompt: "what the room was asked", reply, toolCalls: 0, startedAt: NOW - 29 * MINUTE, endedAt: NOW - 28 * MINUTE, durationMs: MINUTE, steps: [], ...more });
/** One exchange of the chat with one agent, `ses_1`. */
export const exchange = (id: string, prompt: string, reply: string, more: Partial<ChatTurn> = {}): ChatTurn => answered(id, "nouva", reply, { prompt, chatId: "web-1", sessionId: "ses_1", messageId: `asked-${id}`, senderName: "Mira", ...more });
export const atWork = (turn: ChatTurn): LiveTurn => ({ ...turn, status: "running", cursor: turn.steps.length });

interface Said {
  turns?: ChatTurn[];
  live?: LiveTurn[];
  me?: unknown;
}

interface InRoom extends Said {
  messages?: RoomMessage[];
  pins?: RoomPin[];
  members?: string[];
  /** Who answers there with no tag; null for nobody. */
  untagged?: string | null;
  /** What the rooms' rows in the chat list say of that instead; null where the reader's list has no such rows. */
  row?: UntaggedAnswer | null;
}

const shell = (me: unknown, members: string[]) => ({
  "/auth/me": ok(me),
  "/status": ok({ ...STATUS, orchestrator: "nouva", agents: members.map((id) => ({ ...STATUS.agents[0], id, displayName: nameOf(id), headline: null })) }),
});

/** The room at `/chat/room/room_1`, and beside it the topic `room_2` started in it. */
export function roomPages({ messages = [], turns = [], live = [], pins = [], members = ["nouva", "nix"], untagged = "nouva", row, me = as("admin") }: InRoom): Pages {
  const answers: UntaggedAnswer = untagged ? { untagged } : {};
  const opened = (chatId: string, title: string, topic?: RoomTopic): OpenRoom => ({ gatewayId: DASHBOARD, chatId, title, createdAt: NOW - 60 * MINUTE, ...answers, ...(topic ? { topic } : {}), members: members.map((agentId) => ({ agentId, addedAt: NOW - 60 * MINUTE })) });
  const rooms = [opened("room_1", "Launch"), opened("room_2", "Port permits", { of: "room_1", tag: "Research" })];
  return {
    ...shell(me, [...new Set(["nouva", "nix", "nexa", ...members])]),
    "/chat-list": ok({ agents: [], groups: [], gone: [], rooms: row === null ? [] : rooms.map(({ chatId, title, topic }) => ({ chatId, title, members, at: NOW - MINUTE, working: false, ...(row ?? answers), ...(topic ? { topic } : {}) })) }),
    ...Object.fromEntries(
      rooms.flatMap((room, at) => [
        [`/rooms/${room.chatId}`, ok({ room })],
        [`/rooms/${room.chatId}/live`, ok({ turns: at === 0 ? live : [], jobs: [] })],
        [`/rooms/${room.chatId}/turns`, ok({ session: null, room, earlier: [], events: [], turns: at === 0 ? turns : [], messages: at === 0 ? messages : [] })],
        [`/rooms/${room.chatId}/pins`, ok({ pins: at === 0 ? pins : [] })],
      ]),
    ),
  };
}

/** The chat at `/chat/ses_1`, with Nouva unless another is named. `on`: the chat app it is on, where it is only read here. */
export function chatPages({ turns = [], live = [], me = as("admin"), on, agentId = "nouva" }: Said & { on?: string; agentId?: string }): Pages {
  const session = { id: "ses_1", agentId, chatId: "web-1", gatewayId: on ?? DASHBOARD, updatedAt: NOW, writable: on === undefined };
  return {
    ...shell(me, ["nouva", "nix"]),
    "/chat-list": ok({ agents: [{ agentId: "nouva", sessionId: "ses_1", at: NOW, working: false, helpers: 0 }], rooms: [], groups: [], gone: [] }),
    "/sessions/ses_1/turns": ok({ session, room: null, earlier: [], events: [], messages: [], turns }),
    "/sessions/ses_1/live": ok({ turn: live[0] ?? null, jobs: [] }),
  };
}

/** The group "Office" on Telegram at `/chat/group/telegram/-100`, with Nix in it: read here, and answered there. */
export function groupPages({ messages = [], turns = [] }: Pick<Said, "turns"> & { messages?: RoomMessage[] }): Pages {
  const group = { platform: "telegram", chatId: "-100", name: "Office", agents: ["nix"], sessions: [{ agentId: "nix", sessionId: "ses_g", gatewayId: "telegram:nix" }], at: NOW, working: false, people: 1 };
  const pages = roomPages({ messages, turns });
  return { ...pages, "/chat-list": ok({ agents: [], rooms: [], gone: [], groups: [group] }), "/sessions/ses_g/turns": pages["/rooms/room_1/turns"]! };
}

/** Every write but a POST, which `recordPosts` has, each answered with what the test says. */
export function recordWrites(answers: Record<string, unknown>) {
  const writes: string[] = [];
  const under = globalThis.fetch;
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname.replace(/^\/api\/control/, "");
    const asked = `${init?.method ?? "GET"} ${path}`;
    if (!(asked in answers)) return under(input, init);
    writes.push(init?.body ? `${asked} ${String(init.body)}` : asked);
    return Promise.resolve(new Response(JSON.stringify(answers[asked]), { status: 200, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  return { writes, restore: () => void (globalThis.fetch = under) };
}
