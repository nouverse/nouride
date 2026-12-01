/**
 * What of the graph is drawn: the daemon's answer, less the kinds of dot and of line a person switched off.
 *
 * Every kind can be switched off, conversations too. They were the one kind that could not, since everything joins
 * through them and hiding them left dots with nothing between. So with conversations off they are folded into lines:
 * a person, a tag and an agent that share a conversation are joined directly, the line heavier the more they share,
 * which is the question the graph could not answer before ("who talks about what").
 *
 * A dot left with no line once something is switched off is not drawn, and is counted: a canvas of unjoined dots says
 * nothing, and the count says they are there. A dot that never had a line is left as it was.
 *
 * Pure: the page keeps what is switched off in its address, and the canvas draws what this returns.
 */

import type { GraphLink, GraphNode, GraphNodeKind, MemoryGraph } from "@nouride/wire";

/** A line's kind as the daemon says it, or `shared`: two dots joined through the conversations they share. */
export type LineKind = GraphLink["kind"] | "shared";

export interface ShownLink {
  source: string;
  target: string;
  kind: LineKind;
  /** A `shared` line's: how many conversations the two share. */
  weight?: number;
}

export interface Shown {
  nodes: GraphNode[];
  links: ShownLink[];
  /** Dots that had a line and have none left, so are not drawn. */
  unlinked: number;
  /** How many lines of each kind there are to draw before any is switched off: the legend's counts, in its order. */
  lines: { kind: LineKind; count: number }[];
}

/** The kinds a conversation is folded between: the ones it joins. A document it opened is not one: it keeps its own lines. */
const FOLDED: readonly GraphNodeKind[] = ["person", "tag", "agent"];

/** The order the legend lists lines in: a conversation's own first, then the knowledge base's. */
export const LINE_KINDS: readonly LineKind[] = ["shared", "agent", "participant", "mention", "tag", "related", "opened", "collection", "link", "about", "similar"];

/** One key per pair, whichever way round. */
const pairOf = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

/**
 * The conversations folded into lines: for each one, every two of the people, tags and agents it joins, of different
 * kinds, are joined to each other, once for each conversation they share. A person and a tag, an agent and a person,
 * an agent and a tag: two tags of one conversation are not joined, or every busy day would be a knot of its tags.
 */
function folded(graph: MemoryGraph, byId: ReadonlyMap<string, GraphNode>): ShownLink[] {
  const held = new Map<string, string[]>();
  for (const link of graph.links) {
    const other = byId.get(link.target);
    if (byId.get(link.source)?.kind !== "episode" || !other || !FOLDED.includes(other.kind)) continue;
    const of = held.get(link.source);
    if (of) of.push(other.id);
    else held.set(link.source, [other.id]);
  }
  const shared = new Map<string, ShownLink>();
  for (const hubs of held.values()) {
    const each = [...new Set(hubs)];
    for (let a = 0; a < each.length; a += 1) {
      for (let b = a + 1; b < each.length; b += 1) {
        if (byId.get(each[a]!)!.kind === byId.get(each[b]!)!.kind) continue;
        const pair = pairOf(each[a]!, each[b]!);
        const there = shared.get(pair);
        if (there) there.weight! += 1;
        else shared.set(pair, { source: each[a]!, target: each[b]!, kind: "shared", weight: 1 });
      }
    }
  }
  return [...shared.values()];
}

export function shownOf(graph: MemoryGraph, hidden: ReadonlySet<GraphNodeKind>, hiddenLines: ReadonlySet<LineKind>): Shown {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const all: ShownLink[] = hidden.has("episode") ? [...graph.links, ...folded(graph, byId)] : graph.links;

  const counted = new Map<LineKind, number>();
  const had = new Set<string>();
  for (const link of graph.links) {
    had.add(link.source);
    had.add(link.target);
  }
  const links: ShownLink[] = [];
  for (const link of all) {
    const from = byId.get(link.source);
    const to = byId.get(link.target);
    if (!from || !to || hidden.has(from.kind) || hidden.has(to.kind)) continue;
    counted.set(link.kind, (counted.get(link.kind) ?? 0) + 1);
    if (!hiddenLines.has(link.kind)) links.push(link);
  }

  const joined = new Set<string>();
  for (const link of links) {
    joined.add(link.source);
    joined.add(link.target);
  }
  let unlinked = 0;
  const nodes = graph.nodes.filter((node) => {
    if (hidden.has(node.kind)) return false;
    if (joined.has(node.id) || !had.has(node.id)) return true;
    unlinked += 1;
    return false;
  });

  return { nodes, links, unlinked, lines: LINE_KINDS.flatMap((kind) => (counted.has(kind) ? [{ kind, count: counted.get(kind)! }] : [])) };
}

/** What the strip above the graph counts: of what is drawn, not of what the daemon answered. */
export function shownCounts(shown: Shown): { conversations: number; documents: number; links: number } {
  let conversations = 0;
  let documents = 0;
  for (const node of shown.nodes) {
    if (node.kind === "episode") conversations += 1;
    else if (node.kind === "document") documents += 1;
  }
  return { conversations, documents, links: shown.links.length };
}

/** A line through shared conversations: this much thicker for each doubling of how many, up to a width that still reads as a line. */
const SHARED_WIDTH = { base: 0.6, step: 0.55, most: 4 };

/** How thick a line through `weight` shared conversations is drawn, in pixels: one is a line like any other, many is plainly more. */
export function sharedWidth(weight: number): number {
  return Math.min(SHARED_WIDTH.most, SHARED_WIDTH.base + Math.log2(Math.max(1, weight)) * SHARED_WIDTH.step);
}
