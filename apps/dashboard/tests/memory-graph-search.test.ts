/**
 * The memory graph's view in the URL: several of each kind, and the same choice in another order asking the daemon
 * for the same graph; what is shown (conversations, documents or both); and the kinds of dot and of line switched
 * off, which are the address's and not the browser's own, so a view can be sent.
 */

import { describe, expect, test } from "bun:test";
import { parseGraphSearch, toFilter } from "@/modules/memories/graph/search";

describe("parseGraphSearch", () => {
  test("reads several of each kind, without blanks or repeats", () => {
    expect(parseGraphSearch({ agents: ["nouva", "nix", "nouva", " "], tags: ["homelab"] })).toEqual({ agents: ["nouva", "nix"], tags: ["homelab"] });
  });

  test("reads only the list keys: the one-value form never shipped in a release", () => {
    // `?agent=` lived for under an hour on 2026-10-09 (7e21686b to b5b4c5ad), and v0.6.6, the first tag
    // with the graph, already had the lists. A key it does not know is dropped like any other.
    expect(parseGraphSearch({ agent: "nouva", person: "gading", tag: "homelab", agents: ["nix"] })).toEqual({ agents: ["nix"] });
  });

  test("drops what it does not know, and the defaults", () => {
    expect(parseGraphSearch({ agents: [], range: "all", limit: 300, colour: "red", tags: [3] })).toEqual({});
  });

  test("what is shown: documents or both as written, conversations where nothing or anything else is", () => {
    expect(parseGraphSearch({ show: "documents" })).toEqual({ show: "documents" });
    expect(parseGraphSearch({ show: "both" })).toEqual({ show: "both" });
    for (const other of ["conversations", "all", "", 1, undefined]) expect(parseGraphSearch({ show: other })).toEqual({});
  });

  test("a link from before the three views, which says `knowledge`, opens as both", () => {
    for (const on of [true, "true", "1"]) expect(parseGraphSearch({ knowledge: on })).toEqual({ show: "both" });
    for (const off of [false, "false", "0", "yes", undefined]) expect(parseGraphSearch({ knowledge: off })).toEqual({});
    // What the address says now wins over what it said then.
    expect(parseGraphSearch({ knowledge: true, show: "documents" })).toEqual({ show: "documents" });
  });

  test("collections and one document alone are kept only where documents are shown", () => {
    expect(parseGraphSearch({ show: "both", collections: ["homelab", "homelab", "net"], document: "homelab/proxmox/runbook.md" })).toEqual({ show: "both", collections: ["homelab", "net"], document: "homelab/proxmox/runbook.md" });
    expect(parseGraphSearch({ collections: ["homelab"], document: "homelab/runbook.md" })).toEqual({});
    // A document is a collection and a path: a word alone names none.
    expect(parseGraphSearch({ show: "documents", document: "runbook" })).toEqual({ show: "documents" });
  });

  test("the kinds of dot and of line switched off, each once, and none this build does not draw", () => {
    expect(parseGraphSearch({ hide: ["episode", "tag", "tag", "planet"], lines: ["tag", "shared", "wire"] })).toEqual({ hide: ["episode", "tag"], lines: ["tag", "shared"] });
    expect(parseGraphSearch({ hide: [], lines: ["wire"] })).toEqual({});
  });
});

describe("toFilter", () => {
  test("the same choice in another order is the same request", () => {
    expect(toFilter({ agents: ["nix", "nouva"] })).toEqual(toFilter({ agents: ["nouva", "nix"] }));
  });

  test("an empty kind is no filter at all", () => {
    expect(toFilter({ tags: [] })).toEqual({ limit: 300 });
  });

  test("what to show is asked only where it is not the conversations", () => {
    expect(toFilter({ show: "both" })).toEqual({ limit: 300, show: "both" });
    expect(toFilter({})).toEqual({ limit: 300 });
  });

  test("documents alone: no agent, person or day is asked, which a document has none of; tags and collections are", () => {
    expect(toFilter({ show: "documents", agents: ["nix"], people: ["sam"], range: "30d", tags: ["homelab"], collections: ["net", "homelab"], document: "net/diagram.md" })).toEqual({
      limit: 300,
      show: "documents",
      tags: ["homelab"],
      collections: ["homelab", "net"],
      document: "net/diagram.md",
    });
  });

  test("what is switched off in the legend is not asked of the daemon: the page does that with the answer it has", () => {
    expect(toFilter({ hide: ["episode"], lines: ["tag"] })).toEqual({ limit: 300 });
    expect(toFilter({ show: "both", hide: ["tag"] })).toEqual(toFilter({ show: "both" }));
  });
});
