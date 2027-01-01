/**
 * `memory_analyze` — counts a search answers badly — `docs/SPEC.md` §12.3.
 *
 * "What have we talked about most this month", "when did Bali come up", "how often do we work on the
 * homelab, by week", "which agent did I talk to most". Structured intents only, never free text: the
 * model turns a question into arguments, and this answers from the index, deterministically, over the
 * episodes the audience may see (`EpisodeFilter.scope`).
 */

import type { Person } from "@nouride/shared";
import type { MemoryAnalyticsPort, Period } from "./memory-analytics.store.ts";
import type { EpisodeFilter } from "./episode-filter.ts";
import { identitiesOf } from "./people.ts";
import { normalizeTag } from "./tags.ts";

export type AnalyzeField = "tags" | "people";

export type AnalyzeRequest =
  | { intent: "top"; field: AnalyzeField; limit?: number }
  | { intent: "dates"; field: AnalyzeField; value: string }
  | { intent: "count"; period: Period; field?: AnalyzeField; value?: string }
  | { intent: "activity" }
  | { intent: "importance"; field?: AnalyzeField; value?: string };

/** Case and `#` do not matter: `#Bali` and `bali` are one tag. */
function normal(value: string): string {
  return value.replace(/^#/, "").trim().toLowerCase();
}

/** What a value is looked up in: the merged tag names, and People. */
export interface AnalyzeNames {
  aliases: ReadonlyMap<string, string>;
  people: readonly Pick<Person, "key" | "name">[];
}

/** A value as the index holds it, and `unknown` when it was asked as a person and People has no such name. */
interface Sought {
  value: string;
  unknown?: string;
}

/**
 * A tag as it is filed, a person by their key. Looked for as typed, "Liburan Bali" missed `liburan-bali` and a full
 * name missed its key, and the answer said it never came up.
 */
export function sought(field: AnalyzeField, value: string, names: AnalyzeNames): Sought {
  return field === "tags" ? { value: normalizeTag(value, names.aliases) ?? normal(value) } : soughtPerson(value, names.people);
}

/** A person as the index holds them: by their key, whichever of their names was said. */
function soughtPerson(value: string, people: AnalyzeNames["people"]): Sought {
  // A platform id is how someone without a key is filed, its letters as the platform has them.
  if (value.includes(":")) return { value: value.trim() };
  const asked = normal(value);
  const only = (test: (person: AnalyzeNames["people"][number]) => boolean) => {
    const found = people.filter(test);
    return found.length === 1 ? found[0]!.key : undefined;
  };
  const key =
    only((person) => person.key === asked) ??
    only((person) => person.name.toLowerCase() === asked) ??
    only((person) => person.name.toLowerCase().split(/\s+/).includes(asked));
  return key ? { value: key } : { value: asked, unknown: value.trim() };
}

/** The people a search names, each by everything their conversations may be filed under. */
export function soughtPeople(names: readonly string[], people: readonly Person[]): string[] {
  return names.flatMap((name) => identitiesOf(people, soughtPerson(name, people).value));
}

function narrowed(filter: EpisodeFilter, field?: AnalyzeField, asked?: Sought): EpisodeFilter {
  if (!field || !asked) return filter;
  return field === "tags" ? { ...filter, tags: [asked.value] } : { ...filter, people: [asked.value] };
}

function about(field?: AnalyzeField, asked?: Sought): string {
  return field && asked ? ` about ${field === "tags" ? "#" : ""}${asked.value}` : "";
}

/** The answer as text a model reads — a few lines, never a table it has to parse. */
export function analyze(index: MemoryAnalyticsPort, filter: EpisodeFilter, request: AnalyzeRequest, span: string, names: AnalyzeNames): string {
  const field = "field" in request ? request.field : undefined;
  const asked = field && "value" in request && request.value ? sought(field, request.value, names) : undefined;
  // Still counted first: a conversation keeps the key of somebody since taken out of People.
  const nobody = asked?.unknown ? `Nobody called ${asked.unknown} is known here.` : null;
  switch (request.intent) {
    case "top": {
      const limit = Math.min(50, Math.max(1, Math.floor(request.limit ?? 10)));
      const top = request.field === "tags" ? index.topTags(filter, limit) : index.topPeople(filter, limit);
      if (top.length === 0) return `No ${request.field} recorded ${span} in what this chat may see.`;
      return [`Most frequent ${request.field} ${span} (conversations):`, ...top.map((row) => `- ${row.value}: ${row.n}`)].join("\n");
    }
    case "dates": {
      const days = index.countBy(narrowed(filter, field, asked), "day");
      if (days.length === 0) return nobody ?? `${asked?.value} did not come up ${span} in what this chat may see.`;
      return [`${asked?.value} came up on ${days.length} day(s) ${span}:`, ...days.map((row) => `- ${row.bucket}${row.n > 1 ? ` (${row.n} conversations)` : ""}`)].join("\n");
    }
    case "count": {
      const buckets = index.countBy(narrowed(filter, field, asked), request.period);
      if (buckets.length === 0 && nobody) return nobody;
      const total = buckets.reduce((sum, row) => sum + row.n, 0);
      return [`Conversations${about(field, asked)} per ${request.period} ${span}: ${total} in all.`, ...buckets.map((row) => `- ${row.bucket}: ${row.n}`)].join("\n");
    }
    case "activity": {
      const agents = index.byAgent(filter);
      if (agents.length === 0) return `No conversations ${span} in what this chat may see.`;
      return [`Conversations per agent ${span}:`, ...agents.map((row) => `- ${row.value}: ${row.n}`)].join("\n");
    }
    case "importance": {
      const result = index.importance(narrowed(filter, field, asked));
      if (result.n === 0 || result.average === null) return nobody ?? `No filed conversations${about(field, asked)} ${span}.`;
      return `Average importance${about(field, asked)} ${span}: ${result.average.toFixed(1)} of 5, over ${result.n} conversation(s); ${result.high} rated 4 or 5.`;
    }
  }
}
