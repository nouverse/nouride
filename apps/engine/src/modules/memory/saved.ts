/**
 * A conversation another tool saves — Claude Code, an editor, over MCP (`memory_save_conversation`).
 *
 * Condensed by the client's model to what is worth remembering, and kept in exactly the shape of every
 * other conversation here: its turns become the same entries a chat is cut into, and `episodesOf`
 * writes them — the same transcript lines (`HH:MM · Name`), the same split by day and size, the same
 * ids, a raw episode the nightly pass files like any other. The person is the token's; the replies
 * are the client's, under the agent it saved for, so recall finds it where it finds that agent's.
 *
 * A `session` makes it one conversation however often it is saved: saving again replaces what was
 * kept for that session, with whatever it had taught, and it is filed again that night.
 *
 * Its person's lines are the app's telling of what they said, and are marked as that (`writtenByApp`). A mission's own
 * record is kept the same way (`boot/missions.ts`), and is not.
 */

import { fileExistsSync } from "@nouride/runtime";
import type { Person } from "@nouride/shared";
import { episodesOf, THROUGH_AN_APP, type Entry } from "./cut.ts";
import { creatingEpisodes } from "./episodes.ts";
import { ensureStubs } from "./graph.ts";
import { deleteEpisodes } from "./maintain.ts";
import type { MemoryIndexPort } from "./memory-index.store.ts";
import type { MemoryMessagesPort } from "./memory-messages.store.ts";
import { localTime } from "@/commons/clock.ts";
import { memoryChatKey, MISSION_RECORD, SAVED_GATEWAY, writtenByApp } from "./access.ts";
import { ftsDoc } from "./terms.ts";
import type { MemoryStatePort } from "./memory-state.store.ts";
import type { MemoryVectorPort } from "./memory-vectors.store.ts";
import { nameOf } from "./people.ts";
import { slugOf, type Vault } from "./vault.ts";
import { writeEpisode } from "./write.ts";

/**
 * Characters a saved conversation may carry. Enough for the points of a long session; not enough to
 * paste one whole — a client that tries is told to condense.
 */
export const SAVED_MAX_CHARS = 12_000;

/** What says it was said longer ago than this is taken to have been said then: no clock is trusted further back. */
const LONGEST_AGO_MS = 40 * 24 * 60 * 60 * 1000;

/** When each turn was said, one after the other and never later than now. With no time of its own, it was now. */
function timesOf(turns: readonly SavedTurn[], now: number): number[] {
  let before = -Infinity;
  return turns.map(({ at = now }) => (before = Math.max(before + 1, now - LONGEST_AGO_MS, Math.min(at, now))));
}

/** The record of a mission an app drafted, and an app that is called "mission": neither is a mission's own (`writtenByApp`). */
export const APPS_MISSION = `${MISSION_RECORD}_app`;

/**
 * The app whose own session this chat is, by the name its replies carry, or undefined. No agent took part in one: it is
 * kept under the agent it was saved for, and told as that agent's it reads as work the agent did.
 */
export function sessionIn(chat: string): string | undefined {
  const [gateway, label] = chat.split(":");
  return gateway === SAVED_GATEWAY && label !== MISSION_RECORD && label !== APPS_MISSION ? label : undefined;
}

export interface SavedTurn {
  role: "user" | "assistant";
  text: string;
  /** When it was said, where who saves it knows: a session that reaches this install days later is filed under its day. */
  at?: number;
}

export interface SaveRequest {
  /** The token's person, by key. */
  person: string;
  /** The agent it is saved for. */
  agentId: string;
  /** The client, as its replies are named: `claude_code`. Absent for a mission's own record. */
  label?: string;
  session?: string;
  turns: readonly SavedTurn[];
}

export async function saveConversation(
  deps: { vault: Vault; index: MemoryIndexPort; messages: Pick<MemoryMessagesPort, "append" | "markCut" | "deleteEpisodes">; state: Pick<MemoryStatePort, "forget" | "recordChanges">; vectors?: MemoryVectorPort; people: readonly Person[]; timeZone: string; now: () => number; replaced: (episodes: readonly string[]) => void },
  request: SaveRequest,
): Promise<{ saved: string[]; replaced: number } | { refused: string }> {
  const turns = request.turns.map((turn) => ({ ...turn, text: turn.text.trim() })).filter((turn) => turn.text);
  if (!turns.some((turn) => turn.role === "user") || !turns.some((turn) => turn.role === "assistant")) {
    return { refused: "A conversation needs at least one user turn and one assistant turn." };
  }
  const size = turns.reduce((sum, turn) => sum + turn.text.length, 0);
  if (size > SAVED_MAX_CHARS) {
    return { refused: `That is ${size} characters; a saved conversation holds ${SAVED_MAX_CHARS}. Condense it to the points worth remembering, not the whole chat.` };
  }

  const session = request.session ? slugOf(request.session) : undefined;
  const label = request.label === MISSION_RECORD ? APPS_MISSION : (request.label ?? MISSION_RECORD);
  const chat = { gatewayId: SAVED_GATEWAY, chatId: session ? `${label}:${session}` : label };
  const key = memoryChatKey(chat.gatewayId, chat.chatId);
  const through = writtenByApp(key) ? THROUGH_AN_APP : "";
  const now = deps.now();
  const times = timesOf(turns, now);
  const entries: Entry[] = turns.map((turn, n) =>
    turn.role === "user"
      ? { at: times[n]!, who: request.person, name: `${nameOf(deps.people, request.person)}${through}`, agent: false, text: turn.text }
      : { at: times[n]!, who: request.agentId, name: label, agent: true, text: turn.text },
  );

  // Ids chosen and written in turn with every other writer of new episodes, so two saves at once — or a
  // save while a chat is cut — never pick the same one.
  return await creatingEpisodes(deps.vault, async () => {
    // Its person's own: two people's apps may share a name, and call a session the same.
    const before = session ? deps.index.episodes({ scope: { chat: key } }, 1_000).filter((episode) => episode.participants.includes(request.person)).map((episode) => episode.id) : [];
    await deleteEpisodes(deps, before);
    deps.replaced(before);

    // Into the archive as every conversation's words are, then filed: what memory reads a conversation back from.
    const kept = entries.map((entry, n) => {
      const row = deps.messages.append({ chat: key, gateway: chat.gatewayId, kind: "dm", day: localTime(entry.at, deps.timeZone).day, at: entry.at, sender: entry.who, agent: entry.agent, text: entry.text, source: `saved:${key}:${now}:${n}` }, ftsDoc({ body: entry.text }));
      return row === null ? entry : { ...entry, row };
    });
    const saved: string[] = [];
    for (const { episode, rows } of episodesOf({ chat, kind: "dm", entries: kept, timeZone: deps.timeZone, taken: (id) => fileExistsSync(deps.vault.episode(id)) })) {
      await writeEpisode(deps, episode);
      await ensureStubs(deps.vault, episode);
      deps.messages.markCut(rows, episode.id);
      saved.push(episode.id);
    }
    return { saved, replaced: before.length };
  });
}
