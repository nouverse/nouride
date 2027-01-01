/**
 * Which of the daemon's own small states name a chat, and what its new id makes of each (`boot/chat-moves.ts`).
 *
 * `daemon_state` is a table of documents, each of its own shape, so nothing about the table says what is in them. Every
 * state is in the list below: one added later does not compile until it says whether it names a chat.
 */

import type { StateName, StateRows } from "./daemon-state.store.ts";

/** One chat's move on its platform: the id it had, and the id it has. */
interface MovedChat {
  platform: string;
  from: string;
  to: string;
}

/** A state's value with the chat under its new id. What does not have the shape is as it was. */
type Moved = (value: unknown, move: MovedChat) => unknown;

/** By a coding CLI's conversation, `<agent>|<gateway>|<chat>` and what follows (`cliSessionKey`). Of two under both ids the newer stays. */
const byConversation: Moved = (value, { platform, from, to }) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const kept = value as Record<string, unknown>;
  const now = (key: string) => {
    const [agent, gateway, chat, ...rest] = key.split("|");
    return gateway?.startsWith(`${platform}:`) && chat === from ? [agent, gateway, to, ...rest].join("|") : key;
  };
  return Object.fromEntries(Object.entries(kept).flatMap(([key, one]) => (now(key) !== key && now(key) in kept ? [] : [[now(key), one]])));
};

/** What each value names as `{ gatewayId, chatId }`. */
const inValues: Moved = (value, { platform, from, to }) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const now = (one: unknown) => {
    const { gatewayId, chatId } = (one ?? {}) as { gatewayId?: unknown; chatId?: unknown };
    return typeof gatewayId === "string" && gatewayId.startsWith(`${platform}:`) && chatId === from ? { ...(one as object), chatId: to } : one;
  };
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, now(one)]));
};

/** A list of rooms, `<platform>:<chat>`. */
const inList: Moved = (value, { platform, from, to }) =>
  Array.isArray(value) ? [...new Set(value.map((room) => (room === `${platform}:${from}` ? `${platform}:${to}` : room)))] : value;

/** Every state, with what a chat's new id makes of it; null for one that names no chat. */
const NAMES_A_CHAT: Readonly<Record<StateName, Moved | null>> = {
  "external-sessions": byConversation,
  "external-instructions": byConversation,
  "cli-restart-cuts": byConversation,
  "cli-left-running": inValues,
  "groups-told-people": inList,
  "paused-agents": null,
  "spend-alerts": null,
  // Some alerts are kept by their chat: one of those may be said once more, which is all a cooldown is for.
  "alert-cooldowns": null,
  // By person.
  "morning-lines": null,
  "agents-seen": null,
  "external-versions": null,
  "external-models": null,
  "external-efforts": null,
  "cli-accounts": null,
  "cli-newest": null,
  "cli-account-limits": null,
  "cli-sign-ins": null,
  "model-windows": null,
  "public-models": null,
  "tag-tidy": null,
  "tools-by-name": null,
  "tools-shown": null,
  "first-sign-in-copies": null,
  "bot-profiles": null,
  "missions-alive": null,
  "mission-folders": null,
  "archive-filled": null,
  advisories: null,
  imported: null,
  "install-root": null,
  "files-moved": null,
};

/** Every state that names the chat, written with its new id. One that does not read is left for its reader to say so. */
export function moveChatInState(rows: StateRows, move: MovedChat): void {
  for (const [name, moved] of Object.entries(NAMES_A_CHAT) as [StateName, Moved | null][]) {
    const text = moved ? rows.get(name) : null;
    if (!moved || text === null) continue;
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      continue;
    }
    const next = JSON.stringify(moved(value, move));
    if (next !== JSON.stringify(value)) rows.set(name, next);
  }
}
