/**
 * Cutting a chat into episodes — `docs/SPEC.md` §12.2.
 *
 * An episode is a span of memory's archive (`memory-messages.store.ts`): the rows of one chat a cut reads, bounded by
 * `/new` or `/reset` in it, by the local day, and by the nightly pass. Made at once, with no model: nothing waits for a
 * pass to exist, and the summary is a layer the pass adds on top.
 *
 * Whole: a message is kept as it was said and an episode is as long as its day's talk. What one model call reads is the
 * pass's to split (`pass-split.ts`), never what is kept: the caps of 6,000 characters a message and 24,000 an episode
 * were once applied here, and the middle of a long message was gone from the only copy left once the turn log was swept.
 *
 * One cut can yield several episodes: a stretch is split at each local day it crosses. A piece with no agent in it
 * joins its neighbour, since an episode needs an agent taking part; a stretch with no person in it (a reminder firing
 * into an empty chat) is not an episode at all.
 */

import type { Person } from "@nouride/shared";
import { memoryChatKey, SAVED_GATEWAY, writtenByApp } from "./access.ts";
import { localTime } from "@/commons/clock.ts";
import type { Episode } from "./episode.ts";
import type { MessageRow } from "./memory-messages.store.ts";
import { identityOf, nameOf } from "./people.ts";
import { slugOf } from "./vault.ts";

export interface Entry {
  at: number;
  /** A person's identity, or an agent id when `agent` is set. */
  who: string;
  /** How the transcript names them. */
  name: string;
  agent: boolean;
  text: string;
  /** The archive row it is, where it is one. */
  row?: number;
}

/** After a person's name where an app wrote the line for them (`writtenByApp`). */
export const THROUGH_AN_APP = " (through an app)";

/**
 * Archive rows as a transcript's entries: a person by who they are now (`[[people]]`), an agent by its id. A line its
 * sender forwarded is under `<name> (forwarded)`: the words are somebody else's, passed on, and read as the sender's
 * own they were once taken for how the sender talks. A line an app wrote for them is under `<name> (through an app)`,
 * for the same reason.
 */
export function entriesOf(rows: readonly MessageRow[], people: readonly Person[]): Entry[] {
  return rows.map((row) => {
    // A saved conversation has its person by who they are, not by an account of theirs (`saved.ts`).
    const who = row.agent || row.gateway === SAVED_GATEWAY ? row.sender : identityOf(people, { gatewayId: row.gateway, senderId: row.sender });
    const name = row.agent ? row.sender : nameOf(people, who, row.name);
    const through = row.forwarded ? " (forwarded)" : !row.agent && writtenByApp(row.chat) ? THROUGH_AN_APP : "";
    return { at: row.at, who, name: `${name}${through}`, agent: row.agent, text: row.text, row: row.id };
  });
}

/** How long before an agent's first reply what people said still opens its conversation. */
export const OPENING_MS = 86_400_000;

/**
 * The entries without what people said more than a day before the first agent reply — talk in a group no agent was
 * part of, not the question the reply answers. A cut starts where the chat's latest episode ended, so a family group
 * whose agent was asked something once a month opened each episode with the month's talk; a cursor in the database
 * used to move past it each night.
 */
export function withoutStaleOpening(entries: readonly Entry[]): Entry[] {
  const first = entries.find((entry) => entry.agent);
  return first ? entries.filter((entry) => entry.at >= first.at - OPENING_MS) : [...entries];
}

function render(entries: readonly Entry[], timeZone: string): string {
  return `${entries.map((entry) => `${localTime(entry.at, timeZone).time} · ${entry.name}\n${entry.text}`).join("\n\n")}\n`;
}

/** Split at each local day, then fold pieces with no agent into their neighbour. Pure. */
function pieces(entries: readonly Entry[], timeZone: string): Entry[][] {
  const out: Entry[][] = [];
  let current: Entry[] = [];
  let day = "";
  for (const entry of entries) {
    const entryDay = localTime(entry.at, timeZone).day;
    if (current.length && entryDay !== day) {
      out.push(current);
      current = [];
    }
    current.push(entry);
    day = entryDay;
  }
  if (current.length) out.push(current);
  // A piece with no agent is a question still waiting for its answer: it goes with the piece after
  // it, and only the last one, with nothing after, stays with the piece before.
  const merged: Entry[][] = [];
  let waiting: Entry[] = [];
  for (const piece of out) {
    if (!piece.some((entry) => entry.agent)) {
      waiting.push(...piece);
      continue;
    }
    merged.push([...waiting, ...piece]);
    waiting = [];
  }
  if (waiting.length) {
    const last = merged[merged.length - 1];
    if (last) last.push(...waiting);
    else merged.push(waiting);
  }
  return merged;
}

/** One episode a cut writes, and the archive rows it is made of. */
export interface Cut {
  episode: Episode;
  rows: number[];
}

/** The episodes a cut writes: raw, one per piece, ids unique against `taken`. */
export function episodesOf(input: {
  chat: { gatewayId: string; chatId: string };
  kind: "dm" | "group";
  entries: readonly Entry[];
  timeZone: string;
  group?: string;
  taken: (id: string) => boolean;
}): Cut[] {
  const cuts: Cut[] = [];
  for (const piece of pieces(input.entries, input.timeZone)) {
    const agents = [...new Set(piece.filter((entry) => entry.agent).map((entry) => entry.who))];
    const people = [...new Set(piece.filter((entry) => !entry.agent).map((entry) => entry.who))];
    if (agents.length === 0 || people.length === 0) continue;
    const start = localTime(piece[0]!.at, input.timeZone);
    const end = localTime(piece[piece.length - 1]!.at, input.timeZone);
    const base = `${start.day}-${start.slug}-${slugOf(agents[0]!) ?? "agent"}`;
    let id = base;
    for (let n = 2; input.taken(id) || cuts.some((cut) => cut.episode.id === id); n += 1) id = `${base}-${n}`;
    cuts.push({
      episode: {
        id,
        status: "raw",
        kind: input.kind,
        chat: memoryChatKey(input.chat.gatewayId, input.chat.chatId),
        started: start.iso,
        ended: end.iso,
        day: start.day,
        agents,
        people,
        mentions: [],
        ...(input.kind === "group" && input.group ? { group: input.group } : {}),
        tags: [],
        related: [],
        transcript: render(piece, input.timeZone),
      },
      rows: piece.flatMap((entry) => (entry.row === undefined ? [] : [entry.row])),
    });
  }
  // Consecutive pieces of one cut are one conversation, split by day: say so.
  for (const [index, { episode }] of cuts.entries()) {
    episode.related = [cuts[index - 1]?.episode.id, cuts[index + 1]?.episode.id].filter((id): id is string => Boolean(id));
  }
  return cuts;
}

/** A readable group slug for a chat no stub names yet: `telegram-1001234567`. */
export function groupSlugFor(gatewayId: string, chatId: string): string {
  const platform = gatewayId.split(":")[0] ?? "chat";
  return slugOf(`${platform}-${chatId}`)?.slice(0, 48) ?? platform;
}
