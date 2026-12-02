/**
 * What the memory graph is asked to show: the conversations, the documents alone, or both; and the documents
 * narrowed to collections, to tags, and to one document with what a link joins it to and the conversations that
 * opened it.
 *
 * The documents could be laid over the conversations and not shown without them: every look read, sorted and cut the
 * conversations first. Each case is a way one of the three could be the wrong one, or a narrowing that narrows
 * nothing: documents alone that still read the vault, a collection's filter that leaves another collection's person
 * on the canvas, "Only this" on a document that shows every conversation.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Person } from "@nouride/shared";
import { buildKnowledgeLayer, layerAlone, type KnowledgeGraphInput, type MemoryFacets, type MemoryGraph } from "@/modules/memory/graph-view.ts";
import { MemoryIndexStore } from "@/modules/memory/memory-index.store.ts";
import { registerMemoryDocumentRoutes } from "@/modules/web/control/routes/memory-documents.ts";
import { GADING_DM, household, type Household } from "./fixture.ts";

const PEOPLE: Person[] = [{ key: "mum", ids: [], name: "Mum" }];
const doc = (collection: string, path: string, tags?: string[]) => ({ collection, path, title: path.replace(/\.md$/, ""), mtime: 1, ...(tags ? { tags } : {}) });

const input: KnowledgeGraphInput = {
  collections: [
    { id: "homelab", name: "Homelab", about: [] },
    { id: "mum", name: "Mum's health", about: ["mum"] },
  ],
  documents: [doc("homelab", "runbook.md", ["proxmox", "backup"]), doc("homelab", "diagram.md", ["network"]), doc("homelab", "wifi.md"), doc("mum", "lab.md", ["backup"])],
  // Written from either end: the runbook names the diagram, and the wifi page names the runbook.
  links: [
    ["homelab/runbook.md", "homelab/diagram.md"],
    ["homelab/wifi.md", "homelab/runbook.md"],
  ],
};
const documents = (graph: Pick<MemoryGraph, "nodes">) => graph.nodes.filter((node) => node.kind === "document").map((node) => node.id).sort();
const others = (graph: Pick<MemoryGraph, "nodes">) => graph.nodes.filter((node) => node.kind !== "document").map((node) => node.id).sort();

describe("the documents shown, narrowed", () => {
  test("to collections: theirs alone, and nothing another collection brought, its person among it", () => {
    const layer = buildKnowledgeLayer(input, 300, PEOPLE, { collections: ["homelab"] });
    expect(documents(layer)).toEqual(["d:homelab/diagram.md", "d:homelab/runbook.md", "d:homelab/wifi.md"]);
    expect(others(layer)).toEqual(["c:homelab", "t:backup", "t:network", "t:proxmox"]);
    // How many could be shown is of what was asked for, not of everything kept.
    expect(layer).toMatchObject({ documents: 3, total: 3 });
  });

  test("to tags: the documents that carry one of them", () => {
    const layer = buildKnowledgeLayer(input, 300, PEOPLE, { tags: ["backup"] });
    expect(documents(layer)).toEqual(["d:homelab/runbook.md", "d:mum/lab.md"]);
    expect(layer).toMatchObject({ documents: 2, total: 2 });
    // A document shown brings every tag of its own, the one asked for and its others.
    expect(others(layer)).toEqual(["c:homelab", "c:mum", "p:mum", "t:backup", "t:proxmox"]);
  });

  test("to both: a document must be of the collection and carry the tag", () => {
    expect(documents(buildKnowledgeLayer(input, 300, PEOPLE, { collections: ["mum"], tags: ["backup"] }))).toEqual(["d:mum/lab.md"]);
    expect(documents(buildKnowledgeLayer(input, 300, PEOPLE, { collections: ["mum"], tags: ["network"] }))).toEqual([]);
  });

  test("to one document: it, and the ones a link joins it to, whichever end wrote the link", () => {
    const layer = buildKnowledgeLayer(input, 300, PEOPLE, { document: "homelab/runbook.md" });
    expect(documents(layer)).toEqual(["d:homelab/diagram.md", "d:homelab/runbook.md", "d:homelab/wifi.md"]);
    // One nothing links: alone.
    expect(documents(buildKnowledgeLayer(input, 300, PEOPLE, { document: "mum/lab.md" }))).toEqual(["d:mum/lab.md"]);
    // One linked from one side only shows that side, not what its neighbour links on to.
    expect(documents(buildKnowledgeLayer(input, 300, PEOPLE, { document: "homelab/diagram.md" }))).toEqual(["d:homelab/diagram.md", "d:homelab/runbook.md"]);
  });

  test("with nothing asked, every document, as before", () => {
    expect(documents(buildKnowledgeLayer(input, 300, PEOPLE, {}))).toEqual(documents(buildKnowledgeLayer(input, 300, PEOPLE)));
    expect(documents(buildKnowledgeLayer(input, 300, PEOPLE, { collections: [], tags: [] }))).toHaveLength(4);
  });
});

describe("the documents alone, as a graph", () => {
  test("the layer's dots and lines, no conversation counted, and what the layer says of itself", () => {
    const layer = buildKnowledgeLayer(input, 300, PEOPLE);
    const alone = layerAlone(layer);
    expect(alone.nodes).toEqual(layer.nodes);
    expect(alone.links).toEqual(layer.links);
    expect(alone).toMatchObject({ episodes: 0, total: 0, knowledge: { documents: 4, total: 4, byMeaning: false } });
  });

  test("an empty graph where no knowledge base is kept, and nothing said of documents", () => {
    expect(layerAlone(null)).toEqual({ nodes: [], links: [], episodes: 0, total: 0 });
  });
});

describe("asked of the daemon", () => {
  const open: Household[] = [];
  afterEach(() => {
    for (const h of open.splice(0)) h.close();
  });

  /**
   * A household with two collections and two conversations, the later of which opened the runbook. The runbook names
   * the diagram; an archived collection names the runbook too, and is never shown.
   */
  async function kept() {
    const h = await household({
      source: (logs) => ({ ...logs, documentsOpenedBetween: (_gateway, _chat, after, until) => [{ at: later + 5_000, document: "homelab/runbook.md" }].filter((one) => one.at > after && one.at <= until) }),
    });
    open.push(h);
    var later = h.clock.now - 3_600_000;
    h.config.people.push({ key: "mum", ids: [], name: "Mum" });
    const put = (path: string, text: string) => {
      mkdirSync(join(h.knowledgeRoot, path, ".."), { recursive: true });
      writeFileSync(join(h.knowledgeRoot, path), text);
    };
    put("homelab/knowledge.toml", 'name = "Homelab"\nreaders = "everyone"\n');
    put("homelab/runbook.md", "---\ntags: [proxmox]\n---\n# Proxmox runbook\nBackups first: see [[Network diagram]].\n");
    put("homelab/net/diagram.md", "# Network diagram\nThe router.\n");
    put("mum/knowledge.toml", 'name = "Mum\'s health"\nabout = ["mum"]\n');
    put("mum/lab.md", "# Lab results\nBlood test in October.\n");
    put("old/knowledge.toml", 'name = "Old"\narchived = true\n');
    put("old/notes.md", "# Old notes\nSee [[Proxmox runbook]].\n");
    await h.memory.knowledge.sync();
    h.dm(GADING_DM, "nouva", "what is for dinner?", "Soup.", h.clock.now - 10 * 3_600_000);
    await h.memory.cut(GADING_DM.gatewayId, GADING_DM.chatId);
    h.dm(GADING_DM, "nouva", "when do the backups run?", "At two in the morning.", later);
    await h.memory.cut(GADING_DM.gatewayId, GADING_DM.chatId);
    const hono = new Hono<{ Variables: { principal: unknown } }>();
    hono.use("*", async (c, next) => {
      c.set("principal", { kind: "user", actor: "tester", role: "operator" });
      await next();
    });
    registerMemoryDocumentRoutes(hono as never, { memory: h.memory } as never);
    const ask = async (query: string) => await hono.request(`/memory/graph?${query}`);
    const graphOf = async (query: string) => (await (await ask(query)).json()) as MemoryGraph;
    return { h, hono, ask, graphOf };
  }
  const conversations = (graph: MemoryGraph) => graph.nodes.filter((node) => node.kind === "episode");

  test("documents alone: every document kept and no conversation, and the conversations are not read for it", async () => {
    const { graphOf } = await kept();
    const read = MemoryIndexStore.prototype.allEpisodes;
    const count = MemoryIndexStore.prototype.countEpisodes;
    let reads = 0;
    MemoryIndexStore.prototype.allEpisodes = function (this: MemoryIndexStore, ...args: Parameters<typeof read>) {
      reads += 1;
      return read.apply(this, args);
    };
    MemoryIndexStore.prototype.countEpisodes = function (this: MemoryIndexStore, ...args: Parameters<typeof count>) {
      reads += 1;
      return count.apply(this, args);
    };
    try {
      const graph = await graphOf("show=documents");
      expect(documents(graph)).toEqual(["d:homelab/net/diagram.md", "d:homelab/runbook.md", "d:mum/lab.md"]);
      expect(conversations(graph)).toEqual([]);
      expect(graph.nodes.some((node) => node.kind === "agent")).toBe(false);
      expect(graph).toMatchObject({ episodes: 0, total: 0, knowledge: { documents: 3, total: 3 } });
      expect(reads).toBe(0);
      // The same look with the conversations does read them: the count above is of something.
      await graphOf("show=both");
      expect(reads).toBeGreaterThan(0);
    } finally {
      MemoryIndexStore.prototype.allEpisodes = read;
      MemoryIndexStore.prototype.countEpisodes = count;
    }
  });

  test("both is the documents over the conversations, as a page from before asks it; conversations is neither's documents", async () => {
    const { graphOf } = await kept();
    const both = await graphOf("show=both");
    expect(conversations(both)).toHaveLength(2);
    expect(documents(both)).toHaveLength(3);
    expect(both.links.filter((link) => link.kind === "opened")).toHaveLength(1);
    expect(await graphOf("knowledge=1")).toEqual(both);
    for (const plain of [await graphOf(""), await graphOf("show=conversations")]) {
      expect(conversations(plain)).toHaveLength(2);
      expect(documents(plain)).toEqual([]);
      expect(plain.knowledge).toBeUndefined();
    }
  });

  test("a word that is none of the three is refused, naming them", async () => {
    const { ask } = await kept();
    const refused = await ask("show=everything");
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "show is conversations, documents or both" });
  });

  test("a collection named: its documents alone, and the conversations as they were", async () => {
    const { graphOf } = await kept();
    const graph = await graphOf("show=both&collection=mum");
    expect(documents(graph)).toEqual(["d:mum/lab.md"]);
    expect(graph.knowledge).toMatchObject({ documents: 1, total: 1 });
    expect(conversations(graph)).toHaveLength(2);
    // Two named: either's.
    expect(documents(await graphOf("show=documents&collection=mum&collection=homelab"))).toHaveLength(3);
  });

  test("a tag named reaches the documents: the ones that carry it", async () => {
    const { graphOf } = await kept();
    expect(documents(await graphOf("show=documents&tag=proxmox"))).toEqual(["d:homelab/runbook.md"]);
    expect(documents(await graphOf("show=documents&tag=nothing-has-this"))).toEqual([]);
  });

  test("one document alone: it with what a link joins it to, and of the conversations only the one that opened it", async () => {
    const { graphOf } = await kept();
    const graph = await graphOf("show=both&document=homelab/runbook.md");
    expect(documents(graph)).toEqual(["d:homelab/net/diagram.md", "d:homelab/runbook.md"]);
    const shown = conversations(graph);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.label).toContain("backups");
    expect(graph.links.filter((link) => link.kind === "opened")).toEqual([{ source: shown[0]!.id, target: "d:homelab/runbook.md", kind: "opened" }]);
    // A document no conversation opened: it, and no conversation at all.
    const lab = await graphOf("show=both&document=mum/lab.md");
    expect([documents(lab), conversations(lab)]).toEqual([["d:mum/lab.md"], []]);
  });

  test("what the graph can be narrowed by names each collection kept, with its documents, and none archived", async () => {
    const { hono } = await kept();
    const facets = (await (await hono.request("/memory/facets")).json()) as MemoryFacets;
    expect(facets.collections).toEqual([
      { value: "homelab", label: "Homelab", count: 2 },
      { value: "mum", label: "Mum's health", count: 1 },
    ]);
  });
});
