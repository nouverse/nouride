/**
 * An artifact's Sources in the one side panel (`ArtifactSide`, `SourcesPanel`, `use-sources.ts`): the numbers on it are
 * the ones in `sources.json` and the data file, to the character, since the dashboard computes none; a file opened is
 * its first rows and the file's own count; a calculation opened is its `how` and outlines the figure it feeds; a
 * thing wrong is said in words and a file that is not there is no empty table; a page that names no sources counts
 * none; and on a phone the panel stands under the page with finger-sized targets and nothing that scrolls the page.
 *
 * happy-dom lays nothing out, so where the panel stands is read from the classes that put it there.
 */

import { afterEach, expect, test } from "bun:test";
import { createElement, type ReactElement } from "react";
import type { ArtifactSources } from "@nouride/wire";
import { answer, dom, recordPosts, renderPage, useMountHarness, viewsAsked } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const PAGE = "artifacts/report/index.html";
const SOURCES = `/artifacts/sources?agent=nova&path=${encodeURIComponent(PAGE)}`;
const ROWS = `/artifacts/sources/rows?agent=nova&path=${encodeURIComponent(PAGE)}&file=${encodeURIComponent("data/orders.csv")}`;
const ok = (body: unknown) => ({ status: 200, body });

const GOOD: ArtifactSources = {
  files: [
    { path: "data/orders.csv", rows: 612, columns: ["date", "receipt", "item", "qty", "price", "total"], bytes: 42_000, there: true },
    { path: "data/menu.json", rows: 4, columns: ["name", "price"], bytes: 300, there: true },
  ],
  calculations: [
    { id: "revenue", name: "Revenue", from: "data/orders.csv", rows: 612, result: "Rp 18.432.000", how: "SELECT SUM(total) FROM orders" },
    { id: "average", name: "Average per order", uses: ["revenue", "orders"], result: "Rp 30.118", how: "Revenue ÷ Orders\n= 18.432.000 ÷ 612\n= 30.117,6, rounded to Rp 30.118" },
    { id: "orders", name: "Orders", from: "data/orders.csv", rows: 612, result: "612", how: "SELECT COUNT(DISTINCT receipt) FROM orders" },
  ],
  problems: [],
};
const FIRST_ROWS = {
  columns: ["date", "receipt", "item", "qty", "price", "total"],
  rows: [["2026-12-01", "K-0001", "Kopi Susu Gula Aren", "2", "22.000", "44.000"], ["2026-12-01", "K-0001", "Croissant Mentega", "1", "21.000", "21.000"]],
  total: 612,
  shown: 2,
};

const one = (selector: string) => dom.document.querySelector(selector) as unknown as HTMLElement | null;
const all = (selector: string) => [...dom.document.querySelectorAll(selector)] as unknown as HTMLElement[];
const words = (element: HTMLElement | null) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const tab = (start: string) => all('[role="tab"]').find((one) => words(one).startsWith(start))!;

/** A React element drawn in a query client of its own, and unmounted after `during`. */
async function mount(element: (client: unknown) => ReactElement, during: () => Promise<void>): Promise<void> {
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const root = createRoot(host as unknown as HTMLElement);
  root.render(createElement(QueryClientProvider, { client }, element(client)));
  try {
    await during();
  } finally {
    root.unmount();
    host.remove();
  }
}

async function panel(outlined: (string | null)[], during: () => Promise<void>): Promise<void> {
  const { SourcesPanel } = await import("@/commons/components/artifacts/SourcesPanel");
  await mount(
    () => createElement(SourcesPanel, { agentId: "nova", path: PAGE, onOutline: (id: string | null) => outlined.push(id), onClose: () => outlined.push("closed") }),
    during,
  );
}

test("the panel's numbers are the file's, to the character: results, rows used, rows, columns and size", async () => {
  answer({ [SOURCES]: ok(GOOD) });
  const seen = { tabs: "", revenue: "", average: "", files: "", orders: "", menu: "" };
  await panel([], async () => {
    await eventually(() => all("[data-source-calculation]").length === 3, 3_000, "the calculations");
    seen.tabs = all('[role="tab"]').map(words).join("|");
    seen.revenue = words(one('[data-source-calculation="revenue"]'));
    seen.average = words(one('[data-source-calculation="average"]'));
    tab("Files").click();
    await eventually(() => all("[data-source-file]").length === 2, 2_000, "the files");
    seen.orders = words(one('[data-source-file="data/orders.csv"]'));
    seen.menu = words(one('[data-source-file="data/menu.json"]'));
  });
  expect(seen.tabs).toBe("Files · 2|Calculations · 3");
  expect(seen.revenue).toBe("ƒRevenuefrom orders.csv · 612 rowsRp 18.432.000");
  expect(seen.average).toBe("ƒAverage per orderRevenue and OrdersRp 30.118");
  expect(seen.orders).toBe("CSVdata/orders.csv612 rows · 6 columns · 41 KB");
  expect(seen.menu).toBe("JSONdata/menu.json4 rows · 2 columns · 300 B");
});

test("a file opened is its first rows and the file's own count; a file with a count that differs says both", async () => {
  answer({ [SOURCES]: ok(GOOD), [ROWS]: ok(FIRST_ROWS) });
  const seen = { head: "", cells: "", note: "", expanded: "" };
  await panel([], async () => {
    await eventually(() => tab("Files") !== undefined, 3_000, "the tabs");
    tab("Files").click();
    await eventually(() => one('[data-source-file="data/orders.csv"] button') !== null, 2_000, "the file");
    (one('[data-source-file="data/orders.csv"] button') as HTMLButtonElement).click();
    await eventually(() => one("[data-source-rows-note]") !== null, 3_000, "its rows");
    seen.expanded = one('[data-source-file="data/orders.csv"] button')!.getAttribute("aria-expanded") ?? "";
    seen.head = all("th").map(words).join("|");
    seen.cells = all("tbody tr").map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent).join(",")).join(" / ");
    seen.note = words(one("[data-source-rows-note]"));
  });
  expect(seen.expanded).toBe("true");
  expect(seen.head).toBe("date|receipt|item|qty|price|total");
  expect(seen.cells).toBe("2026-12-01,K-0001,Kopi Susu Gula Aren,2,22.000,44.000 / 2026-12-01,K-0001,Croissant Mentega,1,21.000,21.000");
  expect(seen.note).toBe("The first 2 of 612 rows.");

  answer({ [SOURCES]: ok(GOOD), [ROWS]: ok({ ...FIRST_ROWS, total: 610, shown: 2 }) });
  await panel([], async () => {
    await eventually(() => tab("Files") !== undefined, 3_000, "the tabs");
    tab("Files").click();
    await eventually(() => one('[data-source-file="data/orders.csv"] button') !== null, 2_000, "the file");
    (one('[data-source-file="data/orders.csv"] button') as HTMLButtonElement).click();
    await eventually(() => one("[data-source-rows-note]") !== null, 3_000, "its rows");
    seen.note = words(one("[data-source-rows-note]"));
  });
  expect(seen.note).toBe("The first 2 of 610 rows. The list of sources says 612 rows.");
});

test("a calculation opened shows its how worked through and outlines its figure; another moves the outline; closed, it is taken off", async () => {
  answer({ [SOURCES]: ok(GOOD) });
  const outlined: (string | null)[] = [];
  const seen = { how: "", used: "", closed: true, afterTab: [] as (string | null)[] };
  await panel(outlined, async () => {
    await eventually(() => one('[data-source-calculation="average"] button') !== null, 3_000, "the calculations");
    (one('[data-source-calculation="average"] button') as HTMLButtonElement).click();
    await eventually(() => one("[data-source-how]") !== null, 2_000, "its how");
    seen.how = one("[data-source-how]")!.textContent ?? "";
    seen.used = words(one('[data-source-calculation="average"]'));
    (one('[data-source-calculation="revenue"] button') as HTMLButtonElement).click();
    await eventually(() => words(one("[data-source-how]")) === "SELECT SUM(total) FROM orders", 2_000, "the other's how");
    (one('[data-source-calculation="revenue"] button') as HTMLButtonElement).click();
    await eventually(() => one("[data-source-how]") === null, 2_000, "closed");
    seen.closed = one("[data-source-how]") === null;
    (one('[data-source-calculation="orders"] button') as HTMLButtonElement).click();
    await eventually(() => one("[data-source-how]") !== null, 2_000, "a third");
    tab("Files").click();
    await eventually(() => one("[data-source-calculation]") === null, 2_000, "the files tab");
    seen.afterTab = [...outlined];
  });
  expect(seen.how).toBe("Revenue ÷ Orders\n= 18.432.000 ÷ 612\n= 30.117,6, rounded to Rp 30.118");
  expect(seen.used).toContain("From: Revenue and Orders");
  expect(seen.closed).toBe(true);
  expect(seen.afterTab).toEqual(["average", "revenue", null, "orders", null]);
});

test("leaving the panel with a figure outlined takes the outline off", async () => {
  answer({ [SOURCES]: ok(GOOD) });
  const outlined: (string | null)[] = [];
  await panel(outlined, async () => {
    await eventually(() => one('[data-source-calculation="revenue"] button') !== null, 3_000, "the calculations");
    (one('[data-source-calculation="revenue"] button') as HTMLButtonElement).click();
    await eventually(() => outlined.length === 1, 2_000, "outlined");
  });
  expect(outlined).toEqual(["revenue", null]);
});

test("a thing wrong is said at the top in words; a file that is not there is said and has no table to open", async () => {
  const wrong: ArtifactSources = {
    files: [{ path: "data/gone.csv", rows: 5, columns: ["a"], bytes: 0, there: false }],
    calculations: [],
    problems: ["data/gone.csv is named, but it is not in the artifact's folder.", "The calculation x uses y, which is not one of the calculations."],
  };
  answer({ [SOURCES]: ok(wrong) });
  const seen = { problems: "", file: "", buttons: -1, list: 0, empty: "" };
  await panel([], async () => {
    await eventually(() => one("[data-source-problems]") !== null, 3_000, "the problems");
    seen.problems = words(one("[data-source-problems]"));
    seen.list = all("[data-source-problems] li").length;
    seen.empty = words(one('[data-source-file], p[class*="text-base-content"]'));
    tab("Files").click();
    await eventually(() => one("[data-source-file]") !== null, 2_000, "the file");
    seen.file = words(one("[data-source-file]"));
    seen.buttons = all("[data-source-file] button").length;
  });
  expect(seen.problems).toBe("2 things are wrong in the list of sourcesdata/gone.csv is named, but it is not in the artifact's folder.The calculation x uses y, which is not one of the calculations.");
  expect(seen.list).toBe(2);
  expect(seen.file).toBe("CSVdata/gone.csvNamed in the list of sources, but not in the folder");
  expect(seen.buttons).toBe(0);
});

test("a page that names no sources: the panel says so, and the hook counts none and says it is not there", async () => {
  answer({ [SOURCES]: { status: 404, body: { error: "x", plain: "This artifact names no sources." } } });
  const { useSources } = await import("@/commons/components/artifacts/use-sources");
  const Probe = () => {
    const sources = useSources("nova", PAGE);
    return createElement("p", { "data-probe": "" }, `${sources.loading ? "loading" : "read"} ${sources.count} ${sources.present} ${sources.problems.length}`);
  };
  const seen = { probe: "", panel: "" };
  await mount(() => createElement(Probe), async () => {
    await eventually(() => words(one("[data-probe]")).startsWith("read"), 3_000, "the hook");
    seen.probe = words(one("[data-probe]"));
  });
  await panel([], async () => {
    await eventually(() => words(one("[data-artifact-side]")).includes("names no sources"), 3_000, "the line");
    seen.panel = words(one("[data-artifact-side]"));
    expect(all('[role="tab"]')).toHaveLength(0);
    // Nothing named is not a failure to read: nothing is raised for it.
    expect(all('[role="alert"]')).toHaveLength(0);
  });
  expect(seen.probe).toBe("read 0 false 0");
  expect(seen.panel).toContain("This artifact names no sources.");
});

test("the hook's count is the number of data files; a sources.json that is wrong is present though it counts none", async () => {
  const { useSources } = await import("@/commons/components/artifacts/use-sources");
  const Probe = () => {
    const sources = useSources("nova", PAGE);
    return createElement("p", { "data-probe": "" }, `${sources.loading ? "loading" : "read"} ${sources.count} ${sources.present} ${sources.problems.length}`);
  };
  const seen: string[] = [];
  answer({ [SOURCES]: ok(GOOD) });
  await mount(() => createElement(Probe), async () => {
    await eventually(() => words(one("[data-probe]")).startsWith("read"), 3_000, "the hook");
    seen.push(words(one("[data-probe]")));
  });
  answer({ [SOURCES]: ok({ files: [], calculations: [], problems: ["sources.json is not valid JSON."] }) });
  await mount(() => createElement(Probe), async () => {
    await eventually(() => words(one("[data-probe]")).startsWith("read"), 3_000, "the hook");
    seen.push(words(one("[data-probe]")));
  });
  expect(seen).toEqual(["read 2 true 0", "read 0 true 1"]);
});

test("a failure to read is said, not drawn as a page with no sources", async () => {
  answer({ [SOURCES]: { status: 500, body: { error: "boom", plain: "The sources could not be read just now." } } });
  const seen = { text: "" };
  await panel([], async () => {
    await eventually(() => one('[role="alert"]') !== null, 3_000, "the failure");
    seen.text = words(one("[data-artifact-side]"));
  });
  expect(seen.text).toContain("The sources could not be read just now.");
  expect(seen.text).not.toContain("names no sources");
});

test("the close button closes the panel it heads", async () => {
  answer({ [SOURCES]: ok(GOOD) });
  const outlined: (string | null)[] = [];
  await panel(outlined, async () => {
    await eventually(() => one("[data-artifact-side-close]") !== null, 3_000, "the close button");
    expect(one("[data-artifact-side-close]")!.getAttribute("aria-label")).toBe("Close Sources");
    (one("[data-artifact-side-close]") as HTMLButtonElement).click();
  });
  expect(outlined).toEqual(["closed"]);
});

test("a phone: the panel is the phone's one sheet, every target a finger's size, nothing to scroll the page sideways", async () => {
  dom.happyDOM.setViewport({ width: 390, height: 844 });
  answer({ [SOURCES]: ok(GOOD), [ROWS]: ok(FIRST_ROWS) });
  const seen = { sheet: false, title: "", close: "", body: "", tabs: "", rows: [] as string[], table: "" };
  await panel([], async () => {
    await eventually(() => one("[data-source-calculation]") !== null, 3_000, "the panel");
    const sheet = one("[data-artifact-side]")!.closest("[data-sheet]");
    seen.sheet = sheet !== null;
    seen.title = sheet?.querySelector("h2")?.textContent ?? "";
    seen.close = sheet?.querySelector('[aria-label="Close Sources"]:not([data-sheet-shade])')?.className ?? "";
    seen.body = one("[data-artifact-side]")!.className;
    seen.tabs = all('[role="tab"]').map((element) => element.className).join(" ");
    seen.rows = all("[data-source-calculation] button").map((element) => element.className);
    tab("Files").click();
    await eventually(() => one('[data-source-file="data/orders.csv"] button') !== null, 2_000, "the file");
    (one('[data-source-file="data/orders.csv"] button') as HTMLButtonElement).click();
    await eventually(() => one("table") !== null, 3_000, "the table");
    seen.table = one("table")!.parentElement!.className;
  });
  expect(seen.sheet).toBe(true);
  expect(seen.title).toBe("Sources");
  expect(seen.close).toContain("size-11");
  // What it holds scrolls inside the sheet, which stops short of the window's top.
  expect(seen.body).toContain("overflow-y-auto");
  expect(seen.body).not.toMatch(/(^| )w-\[/);
  // 36 px, pressed over the bar's own 4 px on both sides too: 44.
  expect(seen.tabs).toContain("by-finger:h-9");
  expect(seen.tabs).toContain("after:-inset-y-1");
  for (const row of seen.rows) expect(row).toContain("min-h-14");
  // A wide table scrolls in its own box, never the page.
  expect(seen.table).toContain("overflow-x-auto");
});

/** What the frame's window was posted, from the page's side: the frame's own script is not run here. */
function heardByFrame(frame: HTMLIFrameElement): Record<string, unknown>[] {
  const heard: Record<string, unknown>[] = [];
  (frame.contentWindow as unknown as { postMessage: (data: Record<string, unknown>) => void }).postMessage = (data) => void heard.push(data);
  return heard;
}

test("on the artifact's page: Sources is in the bar with its count, opens the one panel beside the page, and a calculation chosen is outlined in the frame", async () => {
  answer({ [SOURCES]: ok(GOOD), [`/artifacts/check?agent=nova&path=${encodeURIComponent(PAGE)}`]: ok({ ok: true, textElements: 3, findings: [], note: "0", plain: "" }) });
  const record = recordPosts({ "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }) });
  const seen = { label: "", pressed: [] as (string | null)[], row: "", outlined: [] as Record<string, unknown>[], channel: "", after: 0 };
  await renderPage(`/artifacts/nova/${PAGE}`, async (host) => {
    await eventually(() => host.querySelector("[data-sources]") !== null, 4_000, "Sources in the bar");
    const button = () => host.querySelector("[data-sources]") as HTMLButtonElement;
    seen.label = words(button());
    seen.pressed.push(button().getAttribute("aria-pressed"));
    expect(host.querySelector("[data-artifact-side]")).toBeNull();
    const frame = host.querySelector("[data-artifact-frame]") as HTMLIFrameElement;
    seen.channel = viewsAsked(record.posts)[0]!.channel;
    seen.outlined = heardByFrame(frame);
    button().click();
    await eventually(() => host.querySelector("[data-artifact-side]") !== null, 2_000, "the panel");
    seen.pressed.push(button().getAttribute("aria-pressed"));
    // Beside the page in the same row, which stands as a column below a laptop's width.
    seen.row = (host.querySelector("[data-side-row]") as HTMLElement).className;
    expect((host.querySelector("[data-artifact-side]") as HTMLElement).parentElement).toBe(host.querySelector("[data-side-row]") as HTMLElement);
    tab("Calculations").click();
    await eventually(() => host.querySelector('[data-source-calculation="revenue"]') !== null, 2_000, "the calculations");
    (host.querySelector('[data-source-calculation="revenue"] button') as HTMLButtonElement).click();
    await eventually(() => seen.outlined.length === 1, 2_000, "the outline asked of the frame");
    (host.querySelector("[data-artifact-side-close]") as HTMLButtonElement).click();
    await eventually(() => host.querySelector("[data-artifact-side]") === null, 2_000, "the panel closed");
    seen.pressed.push(button().getAttribute("aria-pressed"));
    seen.after = seen.outlined.length;
  });
  record.restore();
  expect(seen.label).toBe("Sources · 2");
  expect(seen.pressed).toEqual(["false", "true", "false"]);
  expect(seen.row).toContain("max-lg:flex-col");
  expect(seen.channel).toMatch(/^[a-z0-9]{24}$/);
  expect(seen.outlined[0]).toEqual({ nrArtifact: seen.channel, kind: "outline", source: "revenue" });
  // Closed, the outline is taken off the page: the panel says so as it leaves.
  expect(seen.outlined.at(-1)).toEqual({ nrArtifact: seen.channel, kind: "outline", source: null });
  expect(seen.after).toBeGreaterThanOrEqual(2);
});

test("on the artifact's page: an artifact that names no sources has no Sources in the bar, and one whose file is wrong has it with no count", async () => {
  const check = { [`/artifacts/check?agent=nova&path=${encodeURIComponent(PAGE)}`]: ok({ ok: true, textElements: 3, findings: [], note: "0", plain: "" }) };
  answer({ ...check, [SOURCES]: { status: 404, body: { plain: "This artifact names no sources." } } });
  let record = recordPosts({ "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }) });
  let none = true;
  await renderPage(`/artifacts/nova/${PAGE}`, async (host) => {
    await eventually(() => host.querySelector("[data-artifact-frame]") !== null, 4_000, "the frame");
    await eventually(() => host.querySelector('[data-mode="edit"]:not([disabled])') !== null, 3_000, "the bar settled");
    none = host.querySelector("[data-sources]") === null;
  });
  record.restore();
  expect(none).toBe(true);

  answer({ ...check, [SOURCES]: ok({ files: [], calculations: [], problems: ["sources.json is not valid JSON."] }) });
  record = recordPosts({ "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }) });
  let label = "";
  let said = "";
  await renderPage(`/artifacts/nova/${PAGE}`, async (host) => {
    await eventually(() => host.querySelector("[data-sources]") !== null, 4_000, "Sources in the bar");
    label = words(host.querySelector("[data-sources]") as HTMLElement);
    (host.querySelector("[data-sources]") as HTMLButtonElement).click();
    await eventually(() => host.querySelector("[data-source-problems]") !== null, 2_000, "the problem said");
    said = words(host.querySelector("[data-source-problems]") as HTMLElement);
  });
  record.restore();
  expect(label).toBe("Sources");
  expect(said).toContain("sources.json is not valid JSON.");
});
