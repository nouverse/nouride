/**
 * What of the memory graph is drawn once kinds of dot and of line are switched off (`graph/shown.ts`).
 *
 * Conversations could not be switched off: everything joins through them, and hiding them left dots with nothing
 * between. Each case is what the page promises with them off, or with a line's kind off, or a way that promise could
 * be broken: a line drawn to a dot that is not there, two tags of one busy day knotted together, a pair counted once
 * for a conversation it shares twice over, a dot that never had a line taken for one that lost its own.
 */

import { describe, expect, test } from "bun:test";
import type { GraphLink, GraphNode, GraphNodeKind, MemoryGraph } from "@nouride/wire";
import { LINE_KINDS, sharedWidth, shownCounts, shownOf, type LineKind } from "@/modules/memories/graph/shown";

const node = (id: string, kind: GraphNodeKind): GraphNode => ({ id, kind, label: id, degree: 0 });
const link = (source: string, target: string, kind: GraphLink["kind"]): GraphLink => ({ source, target, kind });

/**
 * Three conversations. e1: Nix with Sam, tagged homelab and backup. e2: Nix with Sam again, tagged homelab, and Ann
 * is mentioned. e3: Nouva alone, no tag. e1 and e2 are related, and e2 opened a document that is in a collection.
 * A fourth, e4, has no line at all.
 */
const GRAPH: MemoryGraph = {
  nodes: [
    node("e:1", "episode"), node("e:2", "episode"), node("e:3", "episode"), node("e:4", "episode"),
    node("a:nix", "agent"), node("a:nouva", "agent"),
    node("p:sam", "person"), node("p:ann", "person"),
    node("t:homelab", "tag"), node("t:backup", "tag"),
    node("c:docs", "collection"), node("d:docs/runbook.md", "document"),
  ],
  links: [
    link("e:1", "a:nix", "agent"), link("e:1", "p:sam", "participant"), link("e:1", "t:homelab", "tag"), link("e:1", "t:backup", "tag"),
    link("e:2", "a:nix", "agent"), link("e:2", "p:sam", "participant"), link("e:2", "p:ann", "mention"), link("e:2", "t:homelab", "tag"),
    link("e:3", "a:nouva", "agent"),
    link("e:1", "e:2", "related"),
    link("e:2", "d:docs/runbook.md", "opened"),
    link("c:docs", "d:docs/runbook.md", "collection"),
  ],
  episodes: 4,
  total: 4,
};

const none = new Set<never>();
const kinds = (...list: GraphNodeKind[]) => new Set(list);
const lines = (...list: LineKind[]) => new Set(list);
const ids = (nodes: readonly GraphNode[]) => nodes.map((one) => one.id);
const pairs = (shown: ReturnType<typeof shownOf>, kind: LineKind) =>
  shown.links.filter((one) => one.kind === kind).map((one) => `${[one.source, one.target].sort().join(" ~ ")}${one.weight ? ` x${one.weight}` : ""}`).sort();

describe("with nothing switched off", () => {
  test("everything the daemon answered is drawn, a conversation with no line among it, and nothing is folded", () => {
    const shown = shownOf(GRAPH, none, none);
    expect(shown.nodes).toEqual(GRAPH.nodes);
    expect(shown.links).toEqual(GRAPH.links);
    expect(shown.unlinked).toBe(0);
    expect(pairs(shown, "shared")).toEqual([]);
    // The legend's lines: each kind there is, in the legend's order, with how many.
    expect(shown.lines).toEqual([
      { kind: "agent", count: 3 }, { kind: "participant", count: 2 }, { kind: "mention", count: 1 }, { kind: "tag", count: 3 },
      { kind: "related", count: 1 }, { kind: "opened", count: 1 }, { kind: "collection", count: 1 },
    ]);
    expect(shownCounts(shown)).toEqual({ conversations: 4, documents: 1, links: 12 });
  });
});

describe("a kind of dot switched off", () => {
  test("its dots and every line to one of them go, and a dot that has no line left goes with them, counted", () => {
    const shown = shownOf(GRAPH, kinds("agent"), none);
    expect(ids(shown.nodes)).not.toContain("a:nix");
    expect(shown.links.some((one) => one.kind === "agent")).toBe(false);
    // e3 was joined to its agent alone: it has no line left. e4 never had one, and stays.
    expect(ids(shown.nodes)).not.toContain("e:3");
    expect(ids(shown.nodes)).toContain("e:4");
    expect(shown.unlinked).toBe(1);
    // A line never ends at a dot that is not drawn.
    const drawn = new Set(ids(shown.nodes));
    for (const one of shown.links) expect([drawn.has(one.source), drawn.has(one.target)]).toEqual([true, true]);
    // The lines to the hidden kind are not offered in the legend: there is none to draw.
    expect(shown.lines.map((one) => one.kind)).not.toContain("agent");
  });

  test("the strip counts what is drawn", () => {
    expect(shownCounts(shownOf(GRAPH, kinds("document", "collection"), none))).toEqual({ conversations: 4, documents: 0, links: 10 });
  });
});

describe("conversations switched off", () => {
  test("a person, a tag and an agent that share a conversation are joined, the line as heavy as the conversations shared", () => {
    const shown = shownOf(GRAPH, kinds("episode"), none);
    expect(ids(shown.nodes).filter((id) => id.startsWith("e:"))).toEqual([]);
    expect(pairs(shown, "shared")).toEqual([
      // Nix and Sam, and Nix and homelab, in both conversations; the rest in one.
      "a:nix ~ p:ann x1",
      "a:nix ~ p:sam x2",
      "a:nix ~ t:backup x1",
      "a:nix ~ t:homelab x2",
      "p:ann ~ t:homelab x1",
      "p:sam ~ t:backup x1",
      "p:sam ~ t:homelab x2",
    ]);
    // Two of one kind are not joined: not the two tags of e1, nor Sam and Ann of e2.
    expect(pairs(shown, "shared").some((pair) => pair.startsWith("t:backup ~ t:homelab") || pair.startsWith("p:ann ~ p:sam"))).toBe(false);
    // No line of a conversation's own is left, and none to the document it opened.
    for (const kind of ["agent", "participant", "mention", "tag", "related", "opened"] as const) expect(pairs(shown, kind)).toEqual([]);
    // Nouva's one conversation joined it to nothing else: no line left, not drawn, counted.
    expect(ids(shown.nodes)).not.toContain("a:nouva");
    expect(shown.unlinked).toBe(1);
    // The document keeps its collection.
    expect(pairs(shown, "collection")).toEqual(["c:docs ~ d:docs/runbook.md"]);
    expect(shown.lines).toEqual([{ kind: "shared", count: 7 }, { kind: "collection", count: 1 }]);
    expect(shownCounts(shown)).toEqual({ conversations: 0, documents: 1, links: 8 });
  });

  test("a pair is counted once for each conversation, however many lines that conversation has to either", () => {
    // Sam both takes part in and is mentioned in one conversation: one conversation shared, not two.
    const twice: MemoryGraph = {
      nodes: [node("e:1", "episode"), node("p:sam", "person"), node("t:x", "tag")],
      links: [link("e:1", "p:sam", "participant"), link("e:1", "p:sam", "mention"), link("e:1", "t:x", "tag")],
      episodes: 1,
      total: 1,
    };
    expect(pairs(shownOf(twice, kinds("episode"), none), "shared")).toEqual(["p:sam ~ t:x x1"]);
  });

  test("with tags off as well, people and agents are joined all the same, and no line ends at a tag", () => {
    const shown = shownOf(GRAPH, kinds("episode", "tag"), none);
    expect(pairs(shown, "shared")).toEqual(["a:nix ~ p:ann x1", "a:nix ~ p:sam x2"]);
    expect(shown.lines).toEqual([{ kind: "shared", count: 2 }, { kind: "collection", count: 1 }]);
  });

  test("nothing is folded while conversations are shown", () => {
    expect(shownOf(GRAPH, kinds("tag"), none).lines.map((one) => one.kind)).not.toContain("shared");
  });
});

describe("a kind of line switched off", () => {
  test("its lines go, its dots stay where another line holds them, and the legend still offers it, with its count", () => {
    const shown = shownOf(GRAPH, none, lines("tag"));
    expect(pairs(shown, "tag")).toEqual([]);
    // The tags were held by their lines alone: no line left, not drawn, counted.
    expect(ids(shown.nodes)).not.toContain("t:homelab");
    expect(shown.unlinked).toBe(2);
    // Every conversation is still held by its agent.
    expect(ids(shown.nodes).filter((id) => id.startsWith("e:"))).toEqual(["e:1", "e:2", "e:3", "e:4"]);
    expect(shown.lines.find((one) => one.kind === "tag")).toEqual({ kind: "tag", count: 3 });
  });

  test("the folded lines are a kind of their own, switched off like any other", () => {
    const shown = shownOf(GRAPH, kinds("episode"), lines("shared"));
    expect(pairs(shown, "shared")).toEqual([]);
    expect(shown.lines[0]).toEqual({ kind: "shared", count: 7 });
    // Every person, tag and agent was held by those lines alone.
    expect(ids(shown.nodes)).toEqual(["c:docs", "d:docs/runbook.md"]);
    expect(shown.unlinked).toBe(6);
  });
});

describe("the legend's order of lines", () => {
  test("names every kind of line there is, each once", () => {
    const every: LineKind[] = ["agent", "participant", "mention", "tag", "related", "collection", "link", "about", "similar", "opened", "shared"];
    expect([...LINE_KINDS].sort()).toEqual([...every].sort());
  });
});

describe("how thick a line through shared conversations is drawn", () => {
  test("one conversation is a line like any other, each doubling is plainly thicker, and it stays a line", () => {
    expect(sharedWidth(1)).toBe(0.6);
    expect(sharedWidth(2)).toBeCloseTo(1.15, 5);
    expect(sharedWidth(8)).toBeCloseTo(2.25, 5);
    // Thicker with more, never thinner.
    for (let shared = 1; shared < 200; shared += 1) expect(sharedWidth(shared + 1)).toBeGreaterThanOrEqual(sharedWidth(shared));
    // A thousand shared is not a slab across the canvas.
    expect(sharedWidth(1_000)).toBe(4);
    // Nothing shared is not asked, and is not less than a line.
    expect(sharedWidth(0)).toBe(0.6);
  });
});
