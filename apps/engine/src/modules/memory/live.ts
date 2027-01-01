/**
 * The talk in no episode yet, read where it is: memory's archive (`memory-messages.store.ts`).
 *
 * A chat's talk becomes an episode when it is cut: by `/new`, by the local day's end, by the nightly pass. Until then
 * it is the archive's rows no cut has read, and here it is read as a conversation of its own: one chat's talk of one
 * day, under the id of its first row (`live-<row>`), which holds while it grows and still opens it once it is cut, as
 * the episode it was filed into. Kept to the same rule an episode is (`canSeeEpisode`): in a person's direct chat, the
 * chats they took part in, and nothing in a group but that group's own, which its conversation already holds.
 *
 * A turn's prompt names the newest few of other chats since yesterday (`LIVE_NAMED`), each by its first line; a search
 * finds every word of them, and of the talk no agent was part of, through the archive's own index (`archive-search.ts`).
 */

import { createLogger, type Person } from "@nouride/shared";
import { localTime, startOfLocalDay } from "@/commons/clock.ts";
import { canSeeEpisode, writtenByApp, type Audience } from "./access.ts";
import { type Cut, entriesOf, episodesOf, groupSlugFor, withoutStaleOpening } from "./cut.ts";
import type { Episode } from "./episode.ts";
import { indexedEpisode } from "./index-sync.ts";
import type { MemoryIndexPort } from "./memory-index.store.ts";
import type { MemoryMessagesPort, MessageRow } from "./memory-messages.store.ts";
import type { Recall } from "./recall.ts";
import type { SearchHit } from "./search.ts";

/** A day: what a prompt names of other chats begins at the start of the operator's day before this one. */
const DAY_MS = 24 * 60 * 60 * 1000;
/** Where the id of talk in no episode begins: never an episode's, whose ids begin with their day. */
export const LIVE_ID = "live-";
/** At most this many are named in a turn's prompt: the newest. A search and a read are not held to it. */
export const LIVE_NAMED = 4;
const log = createLogger("memory.live");

export interface LiveDeps {
  messages: Pick<MemoryMessagesPort, "uncutSince" | "uncut" | "get" | "span">;
  index: Pick<MemoryIndexPort, "groups">;
  people: readonly Person[];
  timeZone: string;
}

/** The chat a row's `<gatewayId>:<chatId>` names, by its gateway. */
const chatOf = (row: Pick<MessageRow, "chat" | "gateway">) => ({ gatewayId: row.gateway, chatId: row.chat.slice(row.gateway.length + 1) });

/** One chat's rows as a conversation: its pieces by day, each under the id of its first row. Agents and people both in it. */
function asConversations(deps: Pick<LiveDeps, "index" | "people" | "timeZone">, rows: readonly MessageRow[]): Cut[] {
  const first = rows[0];
  if (!first) return [];
  const chat = chatOf(first);
  const kind = rows.some((row) => row.kind === "group") ? "group" : "dm";
  const group = kind === "group" ? (deps.index.groups().get(first.chat) ?? groupSlugFor(chat.gatewayId, chat.chatId)) : undefined;
  return episodesOf({ chat, kind, entries: withoutStaleOpening(entriesOf(rows, deps.people)), timeZone: deps.timeZone, ...(group ? { group } : {}), taken: () => false }).map(({ episode, rows: ids }) => ({
    episode: { ...episode, id: `${LIVE_ID}${ids[0] ?? first.id}`, related: [] },
    rows: ids,
  }));
}

/**
 * The talk of other chats since yesterday no cut has read, that `audience` may see, other than its own chat's
 * (`exclude`), newest first. In a group, none: a group sees its own conversations only, and its own talk is in its
 * turn's history.
 */
export function liveEpisodes(deps: LiveDeps, audience: Audience, now: number, exclude?: string): Episode[] {
  if (audience.kind !== "dm") return [];
  // Yesterday's and today's, in the operator's days. A start that moves once a day keeps each conversation's first
  // piece, and its id, still.
  const since = startOfLocalDay(now - DAY_MS, deps.timeZone);
  const byChat = new Map<string, MessageRow[]>();
  for (const row of deps.messages.uncutSince(since)) {
    if (row.chat === exclude || row.chat === audience.chat) continue;
    byChat.set(row.chat, [...(byChat.get(row.chat) ?? []), row]);
  }
  const found: Episode[] = [];
  for (const [chat, rows] of byChat) {
    try {
      for (const { episode } of asConversations(deps, rows)) if (canSeeEpisode(episode, audience)) found.push(episode);
    } catch (err) {
      // One chat that cannot be read is left out, and the rest are read: recall runs on every turn.
      log.warn("another chat's talk could not be read for this turn", { chat, error: String(err) });
    }
  }
  // By when each began, newest first, never by its latest line: the prompt's memory block is cached, and an order that
  // moved with every message in another chat would have thrown that cache away each time.
  return found.sort((a, b) => Date.parse(b.started) - Date.parse(a.started));
}

/**
 * The talk in no episode that a `live-<row>` id names, whole, with its rows: the conversation that row is listed in, or,
 * where no agent took part, that row's chat on that row's day. The row filed since, the episode it was filed into, by its
 * id. Null when there is no such row.
 */
export function liveConversation(deps: LiveDeps, id: string): { episode: Episode; rows: MessageRow[] } | { filed: string } | null {
  const row = deps.messages.get(Number(id.slice(LIVE_ID.length)));
  if (!row) return null;
  if (row.episode) return { filed: row.episode };
  // Not by its day alone: a question asked before midnight and answered after it is one conversation, in the list and
  // once it is cut, and by the day it opened without its answer.
  const talk = row.cut ? [] : deps.messages.uncut(row.chat, Number.MAX_SAFE_INTEGER);
  const listed = asConversations(deps, talk).find((one) => one.rows.includes(row.id));
  if (listed) return { episode: listed.episode, rows: talk.filter((one) => listed.rows.includes(one.id)) };
  const rows = deps.messages.span(row.chat, row.day);
  const chat = chatOf(row);
  const kind = rows.some((one) => one.kind === "group") ? "group" : "dm";
  const entries = entriesOf(rows, deps.people);
  const start = localTime(rows[0]!.at, deps.timeZone);
  const group = kind === "group" ? (deps.index.groups().get(row.chat) ?? groupSlugFor(chat.gatewayId, chat.chatId)) : undefined;
  const episode: Episode = {
    id: `${LIVE_ID}${rows[0]!.id}`,
    status: "raw",
    kind,
    chat: row.chat,
    started: start.iso,
    ended: localTime(rows[rows.length - 1]!.at, deps.timeZone).iso,
    day: row.day,
    agents: [...new Set(entries.filter((entry) => entry.agent).map((entry) => entry.who))],
    people: [...new Set(entries.filter((entry) => !entry.agent).map((entry) => entry.who))],
    mentions: [],
    ...(group ? { group } : {}),
    tags: [],
    related: [],
    transcript: "",
  };
  return { episode, rows };
}

/** As the prompt's list of conversations not summarized yet names one (`Recall.waiting`): its first line, unread past it. */
export function asWaiting(episode: Episode, agentId: string, timeZone: string): Recall["waiting"][number] {
  const row = indexedEpisode(episode);
  return { id: row.id, day: row.day, time: localTime(row.startedAt, timeZone).time, agents: row.agents, preview: row.preview ?? "", theirs: row.agents.length > 0 && !row.agents.includes(agentId), ...(writtenByApp(row.chat) ? { app: true } : {}) };
}

/** Talk in no episode as a search's hit: when it began on the install's clock, and its group. */
export function liveHit(episode: Episode, timeZone: string, score = 1): Extract<SearchHit, { kind: "episode" }> {
  return { kind: "episode", episode: indexedEpisode(episode), score, unfiled: { time: localTime(Date.parse(episode.started), timeZone).time, ...(episode.group ? { group: episode.group } : {}) } };
}

/**
 * Asked with no words, every one of them within a search's dates, people and agents: the list of what was said
 * elsewhere since yesterday, newest first.
 */
export function liveListed(episodes: readonly Episode[], query: { since?: string; until?: string; people?: readonly string[]; agents?: readonly string[] }, timeZone: string): SearchHit[] {
  // The day it was last spoken in, not only the day it began: talk begun last night and gone on with today is today's too.
  const lastDay = (episode: Episode) => localTime(Date.parse(episode.ended), timeZone).day;
  return episodes
    .filter((episode) => (!query.since || lastDay(episode) >= query.since) && (!query.until || episode.day <= query.until))
    .filter((episode) => !query.people?.length || query.people.some((person) => episode.people.includes(person)))
    .filter((episode) => !query.agents?.length || query.agents.some((agent) => episode.agents.includes(agent)))
    .map((episode) => liveHit(episode, timeZone));
}
