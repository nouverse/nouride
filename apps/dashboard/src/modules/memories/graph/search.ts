/**
 * The graph's view as it sits in the URL: what is shown, who, what, how far back, how many, and which kinds of dot
 * and of line are switched off. All of it in the address, so a view can be sent or kept: what was switched off used
 * to be the browser's alone. Anything unrecognised is dropped rather than refused, so a link with a key this build
 * does not know still opens.
 */

import type { GraphFilter, GraphNodeKind } from "@nouride/wire";
import { LINE_KINDS, type LineKind } from "./shown";

export type GraphRange = "30d" | "90d" | "1y" | "all";

/** Several of one kind match any of them; different kinds must all match. */
export interface GraphSearch {
  agents?: string[];
  people?: string[];
  tags?: string[];
  range?: GraphRange;
  limit?: number;
  /** What is shown: the documents alone, or both. Conversations where it is left out. */
  show?: "documents" | "both";
  /** Where documents are shown: only those of these collections. */
  collections?: string[];
  /** "Only this" on a document, as `<collection>/<path>`. */
  document?: string;
  /** The kinds of dot switched off in the legend. */
  hide?: GraphNodeKind[];
  /** The kinds of line switched off in the legend. */
  lines?: LineKind[];
}

export const NODE_KINDS: readonly GraphNodeKind[] = ["episode", "person", "tag", "agent", "collection", "document"];

export const RANGES: { value: GraphRange; label: string; days?: number }[] = [
  { value: "30d", label: "30 days", days: 30 },
  { value: "90d", label: "90 days", days: 90 },
  { value: "1y", label: "A year", days: 365 },
  { value: "all", label: "All time" },
];

/** Enough to see a shape, up to what a laptop lays out smoothly. The daemon caps it again. */
export const LIMITS = [150, 300, 600, 1000] as const;
export const DEFAULT_LIMIT = 300;
export const DEFAULT_RANGE: GraphRange = "all";

/** A list of non-blank strings, without repeats; empty is absent. */
function list(value: unknown): string[] | undefined {
  const out = new Set<string>();
  for (const item of Array.isArray(value) ? value : []) {
    if (typeof item === "string" && item.trim()) out.add(item.trim());
  }
  return out.size ? [...out] : undefined;
}

export function parseGraphSearch(search: Record<string, unknown>): GraphSearch {
  const range = RANGES.find((option) => option.value === search.range)?.value;
  const limit = LIMITS.find((option) => option === Number(search.limit));
  const agents = list(search.agents);
  const people = list(search.people);
  const tags = list(search.tags);
  // A link from before the three views says `knowledge`: the documents over the conversations, which is "both".
  const before = search.knowledge === true || search.knowledge === "true" || search.knowledge === "1";
  const show = search.show === "documents" || search.show === "both" ? search.show : before ? "both" : undefined;
  // Nothing of the documents is kept where none is shown: a filter that does nothing would still sit in the address.
  const collections = show ? list(search.collections) : undefined;
  const document = show && typeof search.document === "string" && search.document.includes("/") ? search.document : undefined;
  const hide = list(search.hide)?.filter((kind): kind is GraphNodeKind => (NODE_KINDS as readonly string[]).includes(kind));
  const lines = list(search.lines)?.filter((kind): kind is LineKind => (LINE_KINDS as readonly string[]).includes(kind));
  return {
    ...(agents ? { agents } : {}),
    ...(people ? { people } : {}),
    ...(tags ? { tags } : {}),
    ...(range && range !== DEFAULT_RANGE ? { range } : {}),
    ...(limit && limit !== DEFAULT_LIMIT ? { limit } : {}),
    ...(show ? { show } : {}),
    ...(collections ? { collections } : {}),
    ...(document ? { document } : {}),
    ...(hide?.length ? { hide } : {}),
    ...(lines?.length ? { lines } : {}),
  };
}

function daysAgo(days: number): string {
  const date = new Date(Date.now() - days * 86_400_000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * What the daemon is asked: the filter and what to show. Not what is switched off in the legend, which the page does
 * with the answer it has: a kind switched off and on again asks nothing.
 */
export function toFilter(search: GraphSearch): GraphFilter {
  const days = RANGES.find((option) => option.value === (search.range ?? DEFAULT_RANGE))?.days;
  // The documents have no agent, no person taking part and no day: with them alone, those are not asked.
  const conversations = search.show !== "documents";
  return {
    ...(conversations && search.agents?.length ? { agents: [...search.agents].sort() } : {}),
    ...(conversations && search.people?.length ? { people: [...search.people].sort() } : {}),
    ...(search.tags?.length ? { tags: [...search.tags].sort() } : {}),
    ...(conversations && days ? { since: daysAgo(days) } : {}),
    limit: search.limit ?? DEFAULT_LIMIT,
    ...(search.show ? { show: search.show } : {}),
    ...(search.show && search.collections?.length ? { collections: [...search.collections].sort() } : {}),
    ...(search.show && search.document ? { document: search.document } : {}),
  };
}
