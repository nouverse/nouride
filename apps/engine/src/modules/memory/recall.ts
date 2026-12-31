/**
 * What every prompt carries without being asked — `docs/SPEC.md` §12.3.
 *
 * - The profile of each known person in the chat — in a DM its person, in a group those speaking in
 *   it — as far as this audience may read it. 60 facts a person and 120 in all: in a big group everyone
 *   present gets the same share, in the order of their keys, whoever is speaking (below).
 * - `shared.md`, which every agent knows in every chat.
 * - The newest episode summaries this audience may see, each saying when it was another agent's, so
 *   an agent never claims a conversation it did not have.
 * - The conversations cut since the last pass — after `/new`, the one just left — by the first thing
 *   said in each, with the id `memory` opens. Without them a new session knew nothing of the
 *   last one until the night had filed it, unless the agent thought to search.
 *
 * - What is coming in the next week — a fact's `(on …)` date — and each person's open follow-ups,
 *   out of the profile and listed on their own so the fact cap never hides a promise. A fact whose
 *   `(until …)` day has passed is not shown at all (`fact-dates.ts`).
 *
 * **Off where a person asked** (`[memory] recall`, and a `[[people]]` entry's own over it): their facts are left out,
 * and a chat whose RECALL is off — a DM follows its person, a group the setting — carries no shared knowledge and no
 * conversations either. The pass still learns, and the tools still reach all of it.
 *
 * `memory` reaches the rest. Nothing here changes between a cut and the next — a `/new`, or
 * the nightly pass — except the day, once, at midnight, a fact written now, and in a group who has
 * been speaking lately; so it is a cached block of its own, after the harness (`llm/prompt/index.ts`).
 *
 * **What the one speaking brings along is not in this block.** In a group a person's own facts, said elsewhere, are
 * read on the turns they speak (`Recall.own`, `followsItsPerson`); they change with every change of speaker, so they
 * are worded with the line that says who is speaking, at the end of the prompt, and nothing above moves with them.
 *
 * **Never in the order people spoke.** It was: the speaker first and in full, the rest in the order
 * they appear in the room's last 30 messages. So in a group every turn whose speaker was not the last
 * one's rewrote these bytes, and everything the cache held behind them went with them. Measured on the
 * x64 test box over two weeks of `llm_usage`: the first call of a group turn after a change of speaker
 * had a median of 41% of its input cached (6 turns), against 73% when the same person spoke again (20)
 * and 96% in a DM (820). Profiles are in key order now, and each one's share depends only on how many
 * facts everyone present has, so a change of speaker changes nothing here. What that costs: in a group
 * of three or more with long profiles, the one speaking no longer gets theirs in full — `memory`
 * reaches the rest, and the harness says to search before saying you do not recall.
 */

import type { Person } from "@nouride/shared";
import { canSeeFact, followsItsPerson, scopeOf, writtenByApp, type Audience } from "./access.ts";
import { localTime } from "@/commons/clock.ts";
import { comingOn, FOLLOW_UPS, isOver } from "./fact-dates.ts";
import { toldMarks, type ToldMarks } from "./fact-marks.ts";
import type { IndexedFact, MemoryIndexPort } from "./memory-index.store.ts";
import { isKey, nameOf, recallOn } from "./people.ts";
import { oncePerMeaning } from "./same-fact.ts";
import { episodeDay, SHARED } from "./vault.ts";

export interface RecalledFact extends ToldMarks {
  section: string;
  text: string;
  /** The day it was learned, so a plan or a job search can be judged stale. None for a fact written by hand. */
  learned?: string;
}

export interface Recall {
  profiles: { name: string; facts: RecalledFact[] }[];
  shared: RecalledFact[];
  /** Dated facts falling in the next week, soonest first. */
  upcoming: ({ name: string | null; text: string; day: string } & ToldMarks)[];
  /** What each person here is waiting on, or asked to be reminded of. */
  followUps: ({ name: string; text: string; learned?: string } & ToldMarks)[];
  /** Filed and summarized, with the id `memory` opens — the prompt tells the model to open these. */
  recent: { id: string; day: string; time: string; agents: string[]; summary: string; theirs: boolean; app?: true }[];
  /** Cut and not filed yet: what was said first, and the id to read the rest. */
  waiting: { id: string; day: string; time: string; agents: string[]; preview: string; theirs: boolean; app?: true }[];
  /** The knowledge collections this agent may search in this chat (0.8.20), by name: what is in them is searched for. */
  knowledge?: { name: string; description: string; about?: string[] }[];
  /**
   * In a group, what the one speaking told an agent elsewhere: their own facts, which this group does not read, and
   * their own knowledge collections, by name. Theirs for this turn only, so it is never part of the cached block the
   * rest of this is.
   */
  own?: { name: string; facts: RecalledFact[]; collections?: { name: string; description: string; about?: string[] }[] };
}

/** Facts of one person shown per prompt — past it, `memory` finds the rest. */
const MAX_FACTS_PER_PERSON = 60;
/** Facts shown across everyone here — a group of fifteen would otherwise carry 900. */
const MAX_FACTS_IN_PROMPT = 120;
/** How far ahead a dated fact is brought up. */
const UPCOMING_DAYS = 7;
const MAX_FOLLOW_UPS = 10;

function learned(fact: IndexedFact): { learned?: string } {
  const day = episodeDay(fact.source);
  return day ? { learned: day } : {};
}

/** Each fact as it is recalled. `among`: every fact of its subject this chat may read, which its doubt is looked up in. */
const recalledAmong = (among: readonly IndexedFact[]) => (fact: IndexedFact): RecalledFact => ({ section: fact.section, text: fact.text, ...learned(fact), ...toldMarks(fact.subject, fact, among) });

/**
 * Whether a recall holds anything a prompt says: where it holds nothing the prompt has no recall section rather than
 * an empty one. What waits to be summarized counts: alone, it was dropped once, and with it what other chats said today.
 */
export function recallSaysAnything(recall: Recall): boolean {
  return Boolean(recall.profiles.length || recall.shared.length || recall.recent.length || recall.waiting.length || recall.knowledge?.length || recall.own);
}

export function recallFor(input: {
  index: MemoryIndexPort;
  people: readonly Person[];
  audience: Audience;
  agentId: string;
  recent: number;
  timeZone: string;
  now?: number;
  /** Facts' vectors by fact id, when search by meaning is on — what tells two facts that say the same thing apart. */
  vectors?: ReadonlyMap<string, Int8Array>;
  /** `[memory] recall`; absent is on, the default. */
  recall?: boolean;
  /** `[memory] private_in_groups`; absent is on, the default. */
  privateInGroups?: boolean;
  /** Other chats' talk not cut yet (`live.ts`), named first among what waits: read only where this chat's recall is on. */
  elsewhere?: () => Recall["waiting"];
}): Recall {
  const { index, audience } = input;
  const today = localTime(input.now ?? Date.now(), input.timeZone).day;
  const present = audience.kind === "dm" ? [audience.person] : audience.present;
  const settings = { memory: { recall: input.recall ?? true }, people: input.people };
  const chatOn = audience.kind === "dm" && isKey(audience.person) ? recallOn(settings, audience.person) : settings.memory.recall;
  // By key, whatever order the audience lists them in: the speaker first, then by who spoke last.
  const subjects = [...new Set(present.filter(isKey))].filter((subject) => recallOn(settings, subject)).sort();
  const facts = index.facts(subjects).filter((fact) => !isOver(fact.text, today));
  // Each meaning once: the same fact learned in several chats is a line for each (`same-fact.ts`).
  const readable = subjects.map((subject) => ({
    name: nameOf(input.people, subject),
    facts: oncePerMeaning(
      facts.filter((fact) => fact.subject === subject && canSeeFact(fact, subject, audience)),
      input.vectors,
    ),
  }));

  const known = readable.map((person) => ({ name: person.name, facts: person.facts.filter((fact) => fact.section !== FOLLOW_UPS) })).filter((profile) => profile.facts.length > 0);
  const shares = shareOut(
    known.map((profile) => profile.facts.length),
    MAX_FACTS_PER_PERSON,
    MAX_FACTS_IN_PROMPT,
  );
  const profiles = known.map((profile, i) => ({
    name: profile.name,
    facts: profile.facts.slice(0, shares[i]).map(recalledAmong(facts)),
  }));

  // Not collapsed: a shared fact is one line a person approved, and its twins are caught before they are (`proposals.ts`).
  const household = chatOn ? index.facts([SHARED]).filter((fact) => !isOver(fact.text, today)) : [];
  const shared = household.map(recalledAmong(household));

  const dated: Omit<Recall["upcoming"][number], "day">[] = [
    ...readable.flatMap((person) => person.facts.map((fact) => ({ name: person.name, text: fact.text, ...toldMarks(fact.subject, fact, facts) }))),
    ...household.map((fact) => ({ name: null, text: fact.text, ...toldMarks(SHARED, fact, household) })),
  ];
  const upcoming = dated
    .flatMap((fact) => {
      const day = comingOn(fact.text, today, UPCOMING_DAYS);
      return day ? [{ ...fact, day }] : [];
    })
    .sort((a, b) => a.day.localeCompare(b.day));

  const followUps = readable
    .flatMap((person) => person.facts.filter((fact) => fact.section === FOLLOW_UPS).map((fact) => ({ name: person.name, text: fact.text, ...learned(fact), ...toldMarks(fact.subject, fact, facts) })))
    .slice(0, MAX_FOLLOW_UPS);

  const recent =
    chatOn && input.recent > 0
      ? index
          .episodes({ scope: scopeOf(audience), statuses: ["summarized", "compacted"] }, input.recent)
          .filter((episode) => episode.summary)
          .map((episode) => ({
            id: episode.id,
            day: episode.day,
            time: localTime(episode.startedAt, input.timeZone).time,
            agents: episode.agents,
            summary: episode.summary!,
            theirs: episode.agents.length > 0 && !episode.agents.includes(input.agentId),
            ...(writtenByApp(episode.chat) ? { app: true as const } : {}),
          }))
      : [];

  const waiting =
    chatOn && input.recent > 0
      ? (input.elsewhere?.() ?? []).concat(index
          .episodes({ scope: scopeOf(audience), statuses: ["raw"] }, input.recent)
          .filter((episode) => episode.preview)
          .map((episode) => ({
            id: episode.id,
            day: episode.day,
            time: localTime(episode.startedAt, input.timeZone).time,
            agents: episode.agents,
            preview: episode.preview!,
            theirs: episode.agents.length > 0 && !episode.agents.includes(input.agentId),
            ...(writtenByApp(episode.chat) ? { app: true as const } : {}),
          })))
      : [];

  // `facts` are those of the people here whose facts go into prompts at all, so a speaker left out of them, or one the
  // install does not know, brings none.
  const speaker = audience.kind === "group" ? audience.speaker : undefined;
  const brought =
    speaker && (input.privateInGroups ?? true)
      ? oncePerMeaning(
          facts.filter((fact) => fact.subject === speaker && followsItsPerson(fact, speaker, audience)),
          input.vectors,
        ).slice(0, MAX_FACTS_PER_PERSON)
      : [];
  const own = brought.length > 0 ? { own: { name: nameOf(input.people, speaker!), facts: brought.map(recalledAmong(facts)) } } : {};

  return { profiles, shared, upcoming, followUps, recent, waiting, ...own };
}

/**
 * How many facts each profile shows: up to `each`, and `total` split evenly when that would pass it, a small profile's
 * unused share going to the others. No profile is first: the smallest are served first, and of two the same size the
 * later in key order takes what does not divide — so the shares follow from the sizes, never from who is speaking.
 */
function shareOut(sizes: readonly number[], each: number, total: number): number[] {
  const shares = sizes.map(() => 0);
  const order = sizes.map((size, i) => ({ size: Math.min(size, each), i })).sort((a, b) => a.size - b.size || a.i - b.i);
  let left = total;
  order.forEach(({ size, i }, n) => {
    shares[i] = Math.min(size, Math.floor(left / (order.length - n)));
    left -= shares[i]!;
  });
  return shares;
}
