/**
 * A search over memory's archive (`memory-messages.store.ts`): every word said, today's and last year's, in one index
 * and with no window. What it finds is shown as what it is: the conversation it was said in, by its id, with the
 * lines the words are in, each with its time and who said it.
 *
 * Who may see what does not change. The words are ranked already scoped to the audience, in the same SQL: a group
 * reads its own chat; a person's direct chat reads its own, the episodes they took part in, and the talk in no episode
 * they spoke in. Each conversation found is then read through the rule every other read goes through (`canSeeEpisode`,
 * the index's `where()`), with the search's dates, people and agents.
 */

import { localTime } from "@/commons/clock.ts";
import { canSeeEpisode, scopeOf, type Audience } from "./access.ts";
import { entriesOf } from "./cut.ts";
import type { Episode } from "./episode.ts";
import { LIVE_ID, liveConversation, liveHit, type LiveDeps } from "./live.ts";
import type { MemoryIndexPort } from "./memory-index.store.ts";
import type { MemoryMessagesPort, MessageRow } from "./memory-messages.store.ts";
import { identityOf } from "./people.ts";
import { episodeScore, type MatchedLine, type SearchHit } from "./search.ts";
import { ftsQuery, matchedLines } from "./terms.ts";

/** Rows ranked by their words, at most: the best few hundred messages of a household's hundreds of thousands. */
const CANDIDATES = 200;
/** Lines one conversation found shows, at most. */
const LINES = 3;

export interface ArchiveSearchDeps extends LiveDeps {
  messages: LiveDeps["messages"] & Pick<MemoryMessagesPort, "rank" | "rows" | "speakersOutsideEpisodes">;
  index: LiveDeps["index"] & Pick<MemoryIndexPort, "episodes">;
  now: number;
}

export interface ArchiveRequest {
  audience: Audience;
  /** The talk of other chats not cut yet, as this audience is listed it (`liveEpisodes`). */
  live: readonly Episode[];
  query: string;
  since?: string;
  until?: string;
  people?: readonly string[];
  agents?: readonly string[];
}

type EpisodeHit = Extract<SearchHit, { kind: "episode" }>;

/**
 * The talk in no episode a person spoke in, by chat and day: what their direct chat may read of it. Also the day a
 * conversation of theirs ended on: asked before midnight and answered after it, they may have said nothing that day.
 */
function spokenIn(deps: Pick<ArchiveSearchDeps, "messages" | "people" | "timeZone">, person: string, live: readonly Episode[]): { chat: string; day: string }[] {
  const spoke = deps.messages.speakersOutsideEpisodes().filter((said) => identityOf(deps.people, { gatewayId: said.gateway, senderId: said.sender }) === person);
  return [...spoke, ...live.map(({ chat, ended }) => ({ chat, day: localTime(Date.parse(ended), deps.timeZone).day }))];
}

/** The matched lines of a conversation's rows, best row first, with when and who: at most `LINES`. */
function linesOf(rows: readonly MessageRow[], query: string, deps: Pick<ArchiveSearchDeps, "people" | "timeZone">, day: string): MatchedLine[] {
  const out: MatchedLine[] = [];
  const entries = entriesOf(rows, deps.people);
  for (const [index, row] of rows.entries()) {
    const when = localTime(row.at, deps.timeZone);
    for (const text of matchedLines(row.text, query, LINES - out.length)) out.push({ time: when.day === day ? when.time : `${when.day} ${when.time}`, speaker: entries[index]!.name, text });
    if (out.length >= LINES) break;
  }
  return out;
}

/** The conversations the archive's words are in, best first, each with its matched lines. */
export function searchArchive(deps: ArchiveSearchDeps, request: ArchiveRequest): EpisodeHit[] {
  const match = ftsQuery(request.query);
  if (!match) return [];
  const { audience } = request;
  const scope = audience.kind === "dm" ? { chat: audience.chat, participant: audience.person, spans: spokenIn(deps, audience.person, request.live) } : { chat: audience.chat };
  const ranked = deps.messages.rank(match, scope, { ...(request.since ? { since: request.since } : {}), ...(request.until ? { until: request.until } : {}) }, CANDIDATES);
  if (ranked.length === 0) return [];
  const best = Math.max(...ranked.map((hit) => hit.score)) || 1;
  const order = new Map(ranked.map((hit, place) => [hit.id, place]));
  const scoreOf = new Map(ranked.map((hit) => [hit.id, hit.score]));
  // Each conversation's matched rows, best first: an episode by its id, talk in no episode by its chat and day.
  const groups = new Map<string, MessageRow[]>();
  for (const row of deps.messages.rows(ranked.map((hit) => hit.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!)) {
    const key = row.episode ?? `${row.chat} ${row.day}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const relevance = (rows: readonly MessageRow[]) => (scoreOf.get(rows[0]!.id) ?? 0) / best;

  const filed = [...groups.keys()].filter((key) => !key.includes(" "));
  const visible = deps.index.episodes(
    {
      scope: scopeOf(audience),
      ids: filed,
      ...(request.agents?.length ? { agents: request.agents } : {}),
      ...(request.people?.length ? { people: request.people } : {}),
      ...(request.since ? { since: request.since } : {}),
      ...(request.until ? { until: request.until } : {}),
    },
    filed.length,
  );
  const hits: EpisodeHit[] = visible.map((episode) => {
    const rows = groups.get(episode.id)!;
    return { kind: "episode", episode, score: episodeScore(relevance(rows), episode, deps.now), lines: linesOf(rows, request.query, deps, episode.day) };
  });

  // Talk in no episode, by the conversation it is listed in: one that runs past midnight is found on both its days.
  const unfiled = new Map<string, { episode: Episode; rows: MessageRow[] }>();
  for (const [key, rows] of groups) {
    if (!key.includes(" ")) continue;
    const found = liveConversation(deps, `${LIVE_ID}${rows[0]!.id}`);
    if (!found || "filed" in found) continue;
    const same = unfiled.get(found.episode.id);
    if (same) same.rows.push(...rows);
    else unfiled.set(found.episode.id, { episode: found.episode, rows });
  }
  for (const { episode, rows } of unfiled.values()) {
    if (!canSeeEpisode(episode, audience)) continue;
    if (request.people?.length && !request.people.some((person) => episode.people.includes(person))) continue;
    if (request.agents?.length && !request.agents.some((agent) => episode.agents.includes(agent))) continue;
    const hit = liveHit(episode, deps.timeZone);
    hits.push({ ...hit, score: episodeScore(relevance(rows), hit.episode, deps.now), lines: linesOf(rows, request.query, deps, episode.day) });
  }
  return hits.sort((a, b) => b.score - a.score);
}

/**
 * The index's hits with what the archive found: lines onto a conversation both found (or one of its pieces), and the
 * rest beside them — talk in no episode first, newer than anything filed, then by score. At most `limit`, or as many
 * as the index gave.
 */
export function withArchive(hits: readonly SearchHit[], archived: readonly EpisodeHit[], limit: number): SearchHit[] {
  const out = hits.map((hit) => ({ ...hit }));
  const unfiled: SearchHit[] = [];
  for (const found of archived) {
    const known = out.find((hit): hit is EpisodeHit => hit.kind === "episode" && (hit.episode.id === found.episode.id || (hit.parts?.includes(found.episode.id) ?? false)));
    if (known) known.lines ??= found.lines;
    else if (found.unfiled) unfiled.push(found);
    else out.push(found);
  }
  return [...unfiled, ...out.sort((a, b) => b.score - a.score)].slice(0, Math.max(hits.length, limit));
}
