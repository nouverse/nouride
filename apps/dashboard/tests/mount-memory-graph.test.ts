/**
 * The memory graph's page, mounted over the engine's own answers (`fixtures/wire.json`): what it shows of memory, as
 * a person asks it to.
 *
 * It showed the conversations, and the documents only laid over them; conversations could not be switched off, a
 * line's kind could not be, and what was switched off was the browser's own, so a view could not be sent. Each case
 * is one of the six things asked of it, read from what the page asks the daemon, what its legend and strip say, and
 * what its address holds.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { dom, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

/** Every look at the graph the page asked of the daemon, by its query. */
function watch(): { asked: string[]; restore: () => void } {
  const asked: string[] = [];
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost");
    if (url.pathname === "/api/control/memory/graph") asked.push(decodeURIComponent(url.search));
    return (before as typeof fetch)(input as RequestInfo, init);
  }) as typeof fetch;
  return { asked, restore: () => void (globalThis.fetch = before) };
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
  dom.localStorage.clear();
});
beforeEach(() => {
  dom.document.body.innerHTML = "";
});
const watching = () => {
  const watched = watch();
  restore = watched.restore;
  return watched.asked;
};

const body = () => dom.document.body as unknown as HTMLElement;
const said = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const tools = () => body().querySelector("[data-graph-tools]") as HTMLElement;
const legend = () => body().querySelector("[data-graph-legend]") as HTMLElement;
const stats = () => said(body().querySelector("[data-graph-stats]"));
const note = () => said(body().querySelector("[data-graph-note]"));
const shows = () => [...tools().querySelectorAll('[role="tablist"][aria-label="What to show"] [role="tab"]')] as HTMLElement[];
const chosen = () => said(shows().find((tab) => tab.getAttribute("aria-selected") === "true"));
const show = (label: string) => (shows().find((tab) => said(tab) === label) as HTMLElement).click();
const kind = (name: string) => legend().querySelector(`[data-kind="${name}"]`) as HTMLButtonElement | null;
const kindsShown = () => [...legend().querySelectorAll("[data-kind]")].map((chip) => chip.getAttribute("data-kind"));
const line = (name: string) => legend().querySelector(`[data-line="${name}"]`) as HTMLButtonElement | null;
/** The filters in the row, by what each is for. */
const filters = () => [...tools().querySelectorAll("[aria-label]")].map((one) => one.getAttribute("aria-label")).filter((label) => ["Agents", "People", "Tags", "Collections", "Range", "Conversations shown", "Documents shown"].includes(label ?? ""));
const drawn = () => eventually(() => legend() !== null && stats() !== "", 3_000, "the graph drawn");

/** A dot found by its words and selected, as Enter in the box selects the first match: its panel opens. */
async function select(words: string) {
  const find = tools().querySelector('input[placeholder="Find in the graph"]') as HTMLInputElement;
  type(find, words);
  find.dispatchEvent(new (dom as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await eventually(() => body().querySelector("aside") !== null, 2_000, `the panel of ${words}`);
  return body().querySelector("aside") as HTMLElement;
}

describe("what to show", () => {
  test("the conversations unless asked otherwise, and the documents alone asked of the daemon as that, with the filters a document has", async () => {
    const asked = watching();
    await renderPage("/memories/graph", async (_host, app) => {
      await drawn();
      expect(shows().map(said)).toEqual(["Conversations", "Documents", "Both"]);
      expect(chosen()).toBe("Conversations");
      expect(asked.at(-1)).toBe("?limit=300");
      expect(filters()).toEqual(["Agents", "People", "Tags", "Range", "Conversations shown"]);
      expect(kindsShown()).toEqual(["episode", "person", "tag", "agent"]);
      expect(stats()).toBe("4 conversations · 10 links");

      show("Documents");
      await eventually(() => asked.at(-1) === "?limit=300&show=documents", 2_000, "the documents asked for alone");
      await eventually(() => stats() === "4 documents · 11 links", 2_000, "the documents drawn");
      expect(chosen()).toBe("Documents");
      expect(app.search()).toEqual({ show: "documents" });
      // No agent, no person taking part and no day to narrow a document by: collections in their place.
      expect(filters()).toEqual(["Tags", "Collections", "Documents shown"]);
      expect(kindsShown()).toEqual(["person", "tag", "collection", "document"]);

      show("Both");
      await eventually(() => asked.at(-1) === "?limit=300&show=both", 2_000, "both asked for");
      await eventually(() => stats() === "4 conversations · 4 documents · 21 links", 2_000, "both drawn");
      expect(filters()).toEqual(["Agents", "People", "Tags", "Collections", "Range", "Conversations shown"]);
      expect(kindsShown()).toEqual(["episode", "person", "tag", "agent", "collection", "document"]);

      show("Conversations");
      await eventually(() => chosen() === "Conversations", 2_000, "the conversations again");
      expect(app.search()).toEqual({});
    });
  });

  test("a link from before the three views, which says `knowledge`, opens as both", async () => {
    const asked = watching();
    await renderPage("/memories/graph?knowledge=true", async () => {
      await drawn();
      expect(chosen()).toBe("Both");
      expect(asked.at(-1)).toBe("?limit=300&show=both");
    });
  });
});

describe("the legend", () => {
  test("every kind is a switch, conversations too: off, they are folded into lines, and the address says so", async () => {
    const asked = watching();
    await renderPage("/memories/graph", async (_host, app) => {
      await drawn();
      const conversations = kind("episode")!;
      expect([conversations.disabled, conversations.getAttribute("aria-pressed")]).toEqual([false, "true"]);
      const looks = asked.length;
      conversations.click();
      await eventually(() => kind("episode")!.getAttribute("aria-pressed") === "false", 2_000, "conversations off");
      expect(app.search()).toEqual({ hide: ["episode"] });
      // The strip counts what is drawn: no conversation, and the lines that now join people, tags and agents.
      expect(stats()).toMatch(/^0 conversations · \d+ links$/);
      expect(note()).toContain("With conversations off, a person, a tag and an agent are joined where they share one");
      // Switching a kind off asks the daemon nothing: the page does it with the answer it has.
      expect(asked).toHaveLength(looks);
      // The lines offered are the folded ones, and no line of a conversation's own.
      (legend().querySelector("[data-lines-open]") as HTMLElement).click();
      await eventually(() => line("shared") !== null, 2_000, "the lines listed");
      expect([...legend().querySelectorAll("[data-line]")].map((chip) => chip.getAttribute("data-line"))).toEqual(["shared"]);

      kind("episode")!.click();
      await eventually(() => kind("episode")!.getAttribute("aria-pressed") === "true", 2_000, "conversations on again");
      expect(app.search()).toEqual({});
      expect(stats()).toBe("4 conversations · 10 links");
    });
  });

  test("a line's kind is a switch: off, its lines go, the dots it alone held are counted as not drawn, and the address says so", async () => {
    await renderPage("/memories/graph", async (_host, app) => {
      await drawn();
      (legend().querySelector("[data-lines-open]") as HTMLElement).click();
      await eventually(() => line("tag") !== null, 2_000, "the lines listed");
      // Each in a person's words, with how many there are to draw.
      expect([...legend().querySelectorAll("[data-line]")].map((chip) => [said(chip).replace(/\d+$/, ""), Number(said(chip).match(/\d+$/)?.[0])])).toEqual([["Its agent", 4], ["Took part", 4], ["Tagged", 2]]);
      line("tag")!.click();
      await eventually(() => line("tag")!.getAttribute("aria-pressed") === "false", 2_000, "the tag lines off");
      expect(app.search()).toEqual({ lines: ["tag"] });
      expect(stats()).toBe("4 conversations · 8 links");
      expect(said(legend().querySelector("[data-lines-open]"))).toBe("Lines · 1 off");
      // The one tag was held by those lines alone.
      expect(note()).toContain("1 dot has no line left with what is switched off, and is not drawn.");
    });
  });

  test("what the address says is switched off is off as the page opens: a view sent is the view seen", async () => {
    await renderPage("/memories/graph?hide=%5B%22tag%22%5D&lines=%5B%22participant%22%5D", async () => {
      await drawn();
      expect(kind("tag")!.getAttribute("aria-pressed")).toBe("false");
      expect(kind("episode")!.getAttribute("aria-pressed")).toBe("true");
      expect(said(legend().querySelector("[data-lines-open]"))).toBe("Lines · 1 off");
    });
  });

  test("what a browser kept switched off before it was the address's is brought into the address once, and let go of there", async () => {
    dom.localStorage.setItem("nouride-memory-graph-hidden", JSON.stringify(["person", "planet"]));
    await renderPage("/memories/graph", async (_host, app) => {
      await drawn();
      await eventually(() => kind("person")!.getAttribute("aria-pressed") === "false", 2_000, "people off, as they were kept");
      expect(app.search()).toEqual({ hide: ["person"] });
      expect(dom.localStorage.getItem("nouride-memory-graph-hidden")).toBeNull();
    });
  });
});

describe("only this", () => {
  const lastAsked = (asked: string[]) => asked.at(-1) ?? "";

  test("on a document: asked of the daemon as that document, said in the row with the way back, and cleared", async () => {
    const asked = watching();
    await renderPage("/memories/graph?show=both", async (_host, app) => {
      await drawn();
      const panel = await select("wifi");
      expect(said(panel.querySelector("[data-panel-count]"))).toBe("Opened in 0 shown conversations");
      (panel.querySelector("[data-only-this]") as HTMLElement).click();
      await eventually(() => lastAsked(asked).includes("document=house/wifi.md"), 2_000, "the document asked for alone");
      expect(app.search()).toEqual({ show: "both", document: "house/wifi.md" });
      const only = tools().querySelector("[data-graph-only]") as HTMLElement;
      expect(said(only)).toStartWith("Only ");
      (only.querySelector("button") as HTMLElement).click();
      await eventually(() => tools().querySelector("[data-graph-only]") === null, 2_000, "every document again");
      expect(app.search()).toEqual({ show: "both" });
    });
  });

  test("on a collection: the one collection shown, as its filter", async () => {
    const asked = watching();
    await renderPage("/memories/graph?show=documents", async (_host, app) => {
      await drawn();
      const panel = await select("House");
      expect(said(panel.querySelector("[data-panel-count]"))).toMatch(/^Holds \d+ shown documents?$/);
      (panel.querySelector("[data-only-this]") as HTMLElement).click();
      await eventually(() => lastAsked(asked).includes("collection=house"), 2_000, "the collection asked for alone");
      expect(app.search()).toEqual({ show: "documents", collections: ["house"] });
    });
  });

  test("Clear lets go of the filters, and keeps what is shown and what is switched off", async () => {
    await renderPage("/memories/graph?show=both&collections=%5B%22house%22%5D&hide=%5B%22tag%22%5D", async (_host, app: MountedApp) => {
      await drawn();
      const clear = [...tools().querySelectorAll("button")].find((button) => said(button) === "Clear") as HTMLElement;
      clear.click();
      await eventually(() => !("collections" in app.search()), 2_000, "the filter let go of");
      expect(app.search()).toEqual({ show: "both", hide: ["tag"] });
    });
  });
});
