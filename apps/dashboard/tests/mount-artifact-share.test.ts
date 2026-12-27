/**
 * An artifact's Share panel in the one side panel (`ArtifactSide`, `SharePanel`, `use-shares.ts`): what goes, how long,
 * the password and the address in that order, with the daemon's own numbers; Create link sends the chosen days and a
 * password only when one was typed, once however often it is pressed; the link made is shown with Copy (the whole
 * address), its end date and, for a link with a password, the line to send it apart; a refusal is said as it came and the
 * form keeps what was typed; with no public address the panel says so and Create link is off; the live
 * links are listed with their counts and Revoke asks once; a person who may only read sees no form and no Revoke.
 *
 * The daemon is a stand-in that answers these three routes and writes down what it was sent. happy-dom lays nothing out,
 * so the phone's widths and finger-sized targets are read from the classes that give them.
 */

import { afterEach, expect, test } from "bun:test";
import { createElement } from "react";
import type { ArtifactShareLink, ArtifactShares } from "@nouride/wire";
import { onClass } from "./borrowed-globals.ts";
import { answer, dom, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const PAGE = "artifacts/kasir/index.html";
const ENDS = Date.UTC(2026, 11, 23, 12);
const DAY = 24 * 60 * 60 * 1000;

const one = (selector: string) => dom.document.querySelector(selector) as unknown as HTMLElement | null;
const all = (selector: string) => [...dom.document.querySelectorAll(selector)] as unknown as HTMLElement[];
const words = (element: HTMLElement | null) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const button = (label: string) => all("button").find((element) => words(element) === label) as HTMLButtonElement | undefined;

const link = (id: string, over: Partial<ArtifactShareLink> = {}): ArtifactShareLink => ({
  id,
  url: `https://agents.example.com/s/artifacts/${id}`,
  createdAt: Date.now() - 3 * DAY,
  createdBy: "mira",
  expiresAt: ENDS,
  password: false,
  opened: 0,
  lastOpenedAt: null,
  files: 3,
  bytes: 9000,
  ...over,
});

const ANSWER: ArtifactShares = {
  publicUrl: "https://agents.example.com",
  days: [1, 7, 14],
  goes: {
    files: [
      { path: "data/menu.json", bytes: 300 },
      { path: "data/orders.csv", bytes: 42_000 },
      { path: "index.html", bytes: 5_120 },
      { path: "lib/app.js", bytes: 2_048 },
    ],
    bytes: 49_468,
    left: [{ path: "notes.pdf", why: "not a kind of file a page uses" }],
  },
  links: [],
};

interface Daemon {
  answer: ArtifactShares;
  posts: { path: string; body: Record<string, unknown> }[];
  /** A refusal for the next POST of a link. */
  refuse: { status: number; plain: string } | null;
  /** The POST of a link is held until this is called. */
  hold: (() => void) | null;
  failRead: boolean;
  reads: number;
}

const daemon = (over: Partial<ArtifactShares> = {}): Daemon => ({ answer: { ...ANSWER, ...over }, posts: [], refuse: null, hold: null, failRead: false, reads: 0 });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The panel drawn with the stand-in daemon answering its three routes. */
async function panel(d: Daemon, during: () => Promise<void>, props: { canWrite?: boolean } = {}): Promise<void> {
  const before = globalThis.fetch;
  let released: Promise<void> | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost");
    if (!url.pathname.startsWith("/api/control/artifacts/shares")) return before(input, init);
    const method = init?.method ?? "GET";
    if (method === "GET") {
      d.reads += 1;
      return d.failRead ? json({ error: "x", plain: "The links could not be read just now." }, 500) : json(d.answer);
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    d.posts.push({ path: url.pathname.replace("/api/control", ""), body });
    if (url.pathname.endsWith("/revoke")) {
      d.answer = { ...d.answer, links: d.answer.links.filter((one) => one.id !== body.id) };
      return json({ ok: true, link: null, note: "revoked", plain: "The link is revoked." });
    }
    if (d.hold) released = new Promise<void>((resolve) => (d.hold = resolve));
    if (released) await released;
    if (d.refuse) return json({ error: d.refuse.plain, plain: d.refuse.plain }, d.refuse.status);
    const made = link(`made${d.posts.length}`, { createdAt: Date.now(), password: typeof body.password === "string" });
    d.answer = { ...d.answer, links: [made, ...d.answer.links] };
    return json({ ok: true, link: made, note: "link made", plain: "The link is ready." });
  }) as typeof fetch;
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { RouterProvider, createRootRoute, createRoute, createRouter, createMemoryHistory, Outlet } = await import("@tanstack/react-router");
  const { SharePanel } = await import("@/commons/components/artifacts/SharePanel");
  const root = createRootRoute({ component: () => createElement(Outlet) });
  const home = createRoute({ getParentRoute: () => root, path: "/", component: () => createElement(SharePanel, { agentId: "nova", path: PAGE, runs: true, canWrite: props.canWrite ?? true, onClose: () => {} }) });
  const router = createRouter({ routeTree: root.addChildren([home]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const rendered = createRoot(host as unknown as HTMLElement);
  rendered.render(createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(RouterProvider, { router } as never)));
  try {
    await eventually(() => one("[data-artifact-side]") !== null && (one("[data-share-part]") !== null || one('[role="alert"]') !== null), 3_000, "the panel");
    await during();
  } finally {
    rendered.unmount();
    host.remove();
    globalThis.fetch = before;
  }
}

test("a reason many files share is said once: a check's pictures are one line, the first two named and the rest counted", async () => {
  const CHECKS = "written by a check of the page, not part of it";
  const it = daemon();
  const drawn = ["check.json", "index-desktop-1.png", "index-desktop-2.png", "index-desktop.png", "index-mobile.png"];
  it.answer = { ...ANSWER, goes: { ...ANSWER.goes, left: [...drawn.map((path) => ({ path, why: CHECKS })), { path: "notes.pdf", why: "not a kind of file a page uses" }, { path: "tool.exe", why: "not a kind of file a page uses" }] } };
  const seen = { lines: [] as string[], counted: "" };
  await panel(it, async () => {
    seen.lines = [...one("[data-share-left]")!.querySelectorAll("li")].map((line) => words(line));
    seen.counted = one("[data-left-files]")?.getAttribute("data-left-files") ?? "";
  });
  expect(seen.lines).toEqual([`check.json, index-desktop-1.png and 3 more: ${CHECKS}`, "notes.pdf: not a kind of file a page uses", "tool.exe: not a kind of file a page uses"]);
  expect(seen.counted).toBe("5");
});

test("the files that are not data are the page and what else: the page is never counted as another file of itself", async () => {
  const seen: string[] = [];
  for (const files of [[{ path: "index.html", bytes: 5_120 }], [{ path: "index.html", bytes: 5_120 }, { path: "lib/app.js", bytes: 2_048 }, { path: "second.html", bytes: 1_024 }]]) {
    const it = daemon();
    it.answer = { ...ANSWER, goes: { files, bytes: files.reduce((sum, file) => sum + file.bytes, 0), left: [] } };
    await panel(it, async () => void seen.push(words(one("[data-share-rest]"))));
  }
  expect(seen).toEqual(["The page, 5 KB.", "The page and 2 other files, 8 KB."]);
});

const field = () => one("#share-password") as HTMLInputElement;
const create = () => button("Create link")!;
const copiedTo = (copied: string[]) => {
  const view = dom as unknown as { isSecureContext: boolean; navigator: { clipboard?: unknown } };
  Object.defineProperty(view, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(view.navigator, "clipboard", { value: { writeText: async (text: string) => void copied.push(text) }, configurable: true });
};

test("the four parts, in order, with the daemon's own numbers: the data files with sizes, the others in one line, what stays and why", async () => {
  const seen = { parts: [] as string[], total: "", data: "", rest: "", left: "", address: "" };
  await panel(daemon(), async () => {
    seen.parts = all("[data-share-part]").map((element) => element.getAttribute("data-share-part")!);
    seen.total = words(one("[data-share-total]"));
    seen.data = words(one("[data-share-data]"));
    seen.rest = words(one("[data-share-rest]"));
    seen.left = words(one("[data-share-left]"));
    seen.address = words(one('[data-share-part="address"]'));
  });
  expect(seen.parts).toEqual(["goes", "days", "password", "address"]);
  expect(seen.total).toBe("4 files, 48 KB in all.");
  expect(seen.data).toBe("These data files go too. Anyone who has the link can read them.data/menu.json300 Bdata/orders.csv41 KB");
  expect(seen.rest).toBe("Besides them: the page and 1 other file, 7 KB.");
  expect(seen.left).toBe("These stay behindnotes.pdf: not a kind of file a page uses");
  expect(seen.address).toBe("The link will be at https://agents.example.com/s/artifacts/…, with its own code at the end.");
});

test("7 days are chosen first; Create sends the days as they stand and no password when none was typed", async () => {
  const d = daemon();
  const seen = { first: [] as string[], after: [] as string[] };
  await panel(d, async () => {
    seen.first = all('[role="radio"]').filter((element) => element.getAttribute("aria-checked") === "true").map(words);
    create().click();
    await eventually(() => d.posts.length === 1, 3_000, "the first link");
    (all('[role="radio"]').find((element) => words(element) === "14 days") as HTMLElement).click();
    await eventually(() => all('[role="radio"]').some((element) => element.getAttribute("aria-checked") === "true" && words(element) === "14 days"), 2_000, "14 days");
    create().click();
    await eventually(() => d.posts.length === 2, 3_000, "the second link");
    seen.after = all('[role="radio"]').map(words);
  });
  expect(seen.first).toEqual(["7 days"]);
  expect(seen.after).toEqual(["1 day", "7 days", "14 days"]);
  expect(d.posts).toEqual([
    { path: "/artifacts/shares", body: { agent: "nova", path: PAGE, days: 7 } },
    { path: "/artifacts/shares", body: { agent: "nova", path: PAGE, days: 14 } },
  ]);
});

test("a password typed is sent, then the field is cleared", async () => {
  const d = daemon();
  const seen = { before: "", after: "x" };
  await panel(d, async () => {
    type(field(), "senja-2026");
    seen.before = field().value;
    create().click();
    await eventually(() => d.posts.length === 1 && field().value === "", 3_000, "the field cleared");
    seen.after = field().value;
  });
  expect(seen).toEqual({ before: "senja-2026", after: "" });
  expect(d.posts[0]!.body).toEqual({ agent: "nova", path: PAGE, days: 7, password: "senja-2026" });
});

test("the password's field says its least length, and holds a shorter one back itself", async () => {
  const seen = { least: 0, most: 0, hint: "" };
  await panel(daemon(), async () => {
    seen.least = field().minLength;
    seen.most = field().maxLength;
    seen.hint = words(one('[data-share-part="password"] p'));
  });
  expect(seen).toEqual({ least: 8, most: 200, hint: "At least 8 characters. A guest types it before the page opens. Send the password apart from the link." });
});

test("Create link pressed twice at once sends once, and says what it is doing meanwhile", async () => {
  const d = daemon();
  d.hold = () => {};
  const seen = { label: "", disabled: false };
  await panel(d, async () => {
    const press1 = create();
    press1.click();
    press1.click();
    await eventually(() => d.posts.length >= 1 && button("Creating the link") !== undefined, 3_000, "the press");
    seen.label = words(one('button[type="submit"]'));
    seen.disabled = (one('button[type="submit"]') as HTMLButtonElement).disabled;
    d.hold!();
    await eventually(() => one('[data-share-part="made"]') !== null, 3_000, "the link");
  });
  expect(seen).toEqual({ label: "Creating the link", disabled: true });
  expect(d.posts).toHaveLength(1);
});

test("the link made is shown with Copy giving the whole address, its end date, and the password line only for a link with one", async () => {
  const d = daemon();
  const copied: string[] = [];
  const seen = { plainLink: "", withPassword: "", shown: "", copyLabel: "" };
  /** What was scrolled into view: the form is at the panel's end, and the link made is drawn above what it shows there. */
  const broughtUp: (string | null)[] = [];
  const restore = onClass(dom.window.HTMLElement.prototype, {
    scrollIntoView() {
      broughtUp.push(this.getAttribute("data-share-part"));
    },
  });
  await panel(d, async () => {
    copiedTo(copied);
    create().click();
    await eventually(() => one('[data-share-part="made"]') !== null, 3_000, "the link");
    await eventually(() => broughtUp.length === 1, 2_000, "the link brought into view");
    seen.plainLink = words(one('[data-share-part="made"]'));
    seen.shown = words(one("[data-share-made-url]"));
    (one('[data-share-part="made"] button') as HTMLButtonElement).click();
    await eventually(() => copied.length === 1, 2_000, "copied");
    type(field(), "senja-2026");
    create().click();
    await eventually(() => d.posts.length === 2 && words(one("[data-share-made-url]")).endsWith("made2"), 3_000, "the second link");
    seen.withPassword = words(one('[data-share-part="made"]'));
    await eventually(() => broughtUp.length === 2, 2_000, "the second link brought into view");
  });
  restore();
  // Each link made comes into view once: not again when the list under it is read anew.
  expect(broughtUp).toEqual(["made", "made"]);
  expect(copied).toEqual(["https://agents.example.com/s/artifacts/made1"]);
  expect(seen.shown).toBe("https://agents.example.com/s/artifacts/made1");
  expect(seen.plainLink).toContain("Ends Dec 23, 2026.");
  expect(seen.plainLink).not.toContain("Send the password apart");
  expect(seen.withPassword).toContain("Ends Dec 23, 2026. Send the password apart from the link.");
});

test("a refusal is said as it came, and the form keeps what was typed", async () => {
  const d = daemon();
  d.refuse = { status: 422, plain: "data/orders.csv holds a stored secret, so nothing was shared. Take it out of the artifact first." };
  const seen = { alert: "", password: "", chosen: "", made: false };
  await panel(d, async () => {
    (all('[role="radio"]').find((element) => words(element) === "1 day") as HTMLElement).click();
    type(field(), "keep-me-here");
    create().click();
    await eventually(() => one("[data-share-refusal]") !== null, 3_000, "the refusal");
    seen.alert = words(one("[data-share-refusal]"));
    seen.password = field().value;
    seen.chosen = all('[role="radio"]').filter((element) => element.getAttribute("aria-checked") === "true").map(words).join();
    seen.made = one('[data-share-part="made"]') !== null;
  });
  expect(seen).toEqual({ alert: d.refuse.plain, password: "keep-me-here", chosen: "1 day", made: false });
});

test("no public address: the panel says so, who can set one and where that is explained, and Create link is off", async () => {
  const d = daemon({ publicUrl: null });
  const seen = { address: "", href: "", off: false };
  await panel(d, async () => {
    seen.address = words(one('[data-share-part="address"]'));
    seen.href = one('[data-share-part="address"] a')?.getAttribute("href") ?? "";
    seen.off = create().disabled;
    create().click();
  });
  // The dashboard has no field for it: the sentence sends nobody to a page that has none, and the manual says how.
  expect(seen.address).toBe("This server has no public address yet, so a link would lead nowhere. Whoever runs the server can set one. How");
  expect(seen.href).toEndWith("/docs/manual/dashboard/#a-link-for-a-guest");
  expect(seen.off).toBe(true);
  expect(d.posts).toEqual([]);
});

test("two live links are listed with who made them, when it ends, the password and how often each was opened; the hook counts two", async () => {
  const d = daemon({ links: [link("aaaaaaaa1111", { password: true, opened: 0 }), link("bbbbbbbb2222", { opened: 3, createdBy: "gading" })] });
  const { useShares } = await import("@/commons/components/artifacts/use-shares");
  const seen = { rows: [] as string[], tails: [] as string[], copy: 0, probe: "" };
  const copied: string[] = [];
  await panel(d, async () => {
    seen.rows = all("[data-share-link]").map(words);
    seen.tails = all("[data-share-tail]").map(words);
    seen.copy = all("[data-share-link] button").filter((element) => words(element) === "Copy").length;
    copiedTo(copied);
    (all("[data-share-link] button").find((element) => words(element) === "Copy") as HTMLElement).click();
    await eventually(() => copied.length === 1, 2_000, "copied");
  });
  const Probe = () => {
    const shares = useShares("nova", PAGE);
    return createElement("p", { "data-probe": "" }, `${shares.loading ? "loading" : "read"} ${shares.live}`);
  };
  const before = globalThis.fetch;
  globalThis.fetch = (async () => json(d.answer)) as unknown as typeof fetch;
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const rendered = createRoot(host as unknown as HTMLElement);
  rendered.render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Probe)));
  try {
    await eventually(() => words(one("[data-probe]")).startsWith("read"), 3_000, "the hook");
    seen.probe = words(one("[data-probe]"));
  } finally {
    rendered.unmount();
    host.remove();
    globalThis.fetch = before;
  }
  expect(seen.rows).toEqual([
    "Made 3 days ago by mira…aaaa1111Ends Dec 23, 2026 · password · never openedCopyRevoke",
    "Made 3 days ago by gading…bbbb2222Ends Dec 23, 2026 · no password · opened 3 timesCopyRevoke",
  ]);
  expect(seen.copy).toBe(2);
  expect(copied).toEqual(["https://agents.example.com/s/artifacts/aaaaaaaa1111"]);
  expect(seen.probe).toBe("read 2");
});

test("Revoke asks once, in words that say what it does; Cancel sends nothing, Revoke sends the id and the row goes", async () => {
  const d = daemon({ links: [link("aaaaaaaa1111"), link("bbbbbbbb2222")] });
  const seen = { question: "", rows: [] as string[] };
  await panel(d, async () => {
    (all("[data-share-link] button").find((element) => words(element) === "Revoke") as HTMLElement).click();
    await eventually(() => words(one("dialog")).includes("Revoke this link?"), 3_000, "the question");
    seen.question = words(one("dialog .modal-box"));
    (all("dialog button").find((element) => words(element) === "Cancel") as HTMLElement).click();
    await eventually(() => one("dialog[open]") === null, 3_000, "the question gone");
    expect(d.posts).toEqual([]);
    expect(all("[data-share-link]")).toHaveLength(2);
    (all("[data-share-link] button").find((element) => words(element) === "Revoke") as HTMLElement).click();
    await eventually(() => one("dialog[open]") !== null, 3_000, "the question again");
    (all("dialog button").find((element) => words(element) === "Revoke") as HTMLElement).click();
    await eventually(() => d.posts.length === 1 && all("[data-share-link]").length === 1, 3_000, "the row gone");
    seen.rows = all("[data-share-link]").map((element) => element.getAttribute("data-share-link")!);
  });
  expect(seen.question).toContain("This link will open nothing. Its copy is removed.");
  expect(d.posts).toEqual([{ path: "/artifacts/shares/revoke", body: { id: "aaaaaaaa1111" } }]);
  expect(seen.rows).toEqual(["bbbbbbbb2222"]);
});

test("a person who may only read sees what goes and the live links, with no form and no Revoke", async () => {
  const d = daemon({ links: [link("aaaaaaaa1111")] });
  const seen = { parts: [] as string[], buttons: [] as string[], field: true };
  await panel(
    d,
    async () => {
      seen.parts = all("[data-share-part]").map((element) => element.getAttribute("data-share-part")!);
      seen.buttons = all("[data-artifact-side] button").filter((element) => !element.closest("dialog")).map(words).filter(Boolean);
      seen.field = one("#share-password") !== null;
    },
    { canWrite: false },
  );
  expect(seen.parts).toEqual(["goes", "links"]);
  expect(seen.buttons).toEqual(["Copy"]);
  expect(seen.field).toBe(false);
});

test("a failure to read is said in words with Try again, which reads again; it is never drawn as a panel with nothing to share", async () => {
  const d = daemon();
  d.failRead = true;
  const seen = { alert: "", parts: -1, reads: 0 };
  await panel(d, async () => {
    seen.alert = words(one('[role="alert"]'));
    seen.parts = all("[data-share-part]").length;
    d.failRead = false;
    button("Try again")!.click();
    await eventually(() => one('[data-share-part="goes"]') !== null, 3_000, "the panel after a retry");
    seen.reads = d.reads;
  });
  expect(seen.alert).toBe("The links could not be read just now.Try again");
  expect(seen.parts).toBe(0);
  expect(seen.reads).toBe(2);
});

test("a phone: nothing in the panel is wider than it, and every control is a finger's size", async () => {
  dom.happyDOM.setViewport({ width: 390, height: 844 });
  const d = daemon({ links: [link("aaaaaaaa1111", { password: true })] });
  const seen = { fixed: [] as string[], small: [] as string[] };
  await panel(d, async () => {
    const side = one("[data-artifact-side]")!;
    seen.fixed = [...side.querySelectorAll<HTMLElement>("*")].filter((element) => /(^| )(min-)?w-\[|(^| )w-(\d|px)/.test(element.getAttribute("class") ?? "")).map((element) => element.getAttribute("class")!);
    // The eye that shows a password is `PasswordInput`'s own, shared with every password field on the dashboard.
    seen.small = [...side.querySelectorAll<HTMLElement>("button, input")].filter((element) => !element.closest("dialog"))
      .filter((element) => !/Show password|Hide password/.test(element.getAttribute("aria-label") ?? ""))
      .filter((element) => !/min-h-11|size-11/.test(element.className))
      .map((element) => `${element.tagName} ${words(element)}`);
  });
  expect(seen.fixed).toEqual([]);
  expect(seen.small).toEqual([]);
});

const SHARES = `/artifacts/shares?agent=nova&path=${encodeURIComponent(PAGE)}`;
const SOURCES = `/artifacts/sources?agent=nova&path=${encodeURIComponent(PAGE)}`;
const NAMED = { ok: true, problems: [], files: [{ path: "data/menu.json", rows: 2, columns: ["name"], bytes: 300, there: true }], calculations: [] };
const ok = (body: unknown) => ({ status: 200, body });

test("on the artifact's page: the bar's Share counts the live links and opens the panel beside the page, one panel at a time", async () => {
  answer({ [SHARES]: ok({ ...ANSWER, links: [link("aaa"), link("bbb", { password: true })] }), [SOURCES]: ok(NAMED) });
  const record = recordPosts({ "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }) });
  const seen = { label: "", pressed: [] as (string | null)[], titles: [] as string[], panels: [] as number[], form: false, links: 0, copy: "" };
  await renderPage(`/artifacts/nova/${PAGE}`, async (host) => {
    const share = () => host.querySelector("[data-share]") as HTMLButtonElement;
    const title = () => words(host.querySelector("[data-artifact-side] h2") as HTMLElement | null);
    await eventually(() => words(share()).startsWith("Shared") && host.querySelector("[data-sources]") !== null, 4_000, "the bar's Share and Sources");
    seen.label = words(share());
    seen.pressed.push(share().getAttribute("aria-pressed"));
    share().click();
    await eventually(() => host.querySelector('[data-share-part="links"]') !== null, 2_000, "the Share panel");
    seen.pressed.push(share().getAttribute("aria-pressed"));
    seen.titles.push(title());
    seen.form = button("Create link") !== undefined;
    seen.links = host.querySelectorAll("[data-share-link]").length;
    seen.copy = words(host.querySelector("[data-share-copy]") as HTMLElement | null);
    expect((host.querySelector("[data-artifact-side]") as HTMLElement).parentElement).toBe(host.querySelector("[data-side-row]") as HTMLElement);
    // Sources takes its place: one panel, never two.
    (host.querySelector("[data-sources]") as HTMLButtonElement).click();
    await eventually(() => title() === "Sources", 2_000, "Sources in its place");
    seen.panels.push(host.querySelectorAll("[data-artifact-side]").length);
    seen.pressed.push(share().getAttribute("aria-pressed"));
    share().click();
    await eventually(() => title() === "Share", 2_000, "Share again");
    seen.panels.push(host.querySelectorAll("[data-artifact-side]").length);
    share().click();
    await eventually(() => host.querySelector("[data-artifact-side]") === null, 2_000, "closed by its own button in the bar");
    seen.pressed.push(share().getAttribute("aria-pressed"));
  });
  record.restore();
  expect(seen.label).toBe("Shared · 2");
  expect(seen.pressed).toEqual(["false", "true", "false", "false"]);
  expect(seen.titles).toEqual(["Share"]);
  expect(seen.panels).toEqual([1, 1]);
  expect(seen.form).toBe(true);
  expect(seen.links).toBe(2);
  // A page of HTML: its copy is said to run still.
  expect(seen.copy).toBe("A copy of this page as it is now. What you change after this is not in it. It still runs, and it fetches nothing from outside its own files.");
});

test("on the artifact's page: a link made in the panel is counted in the bar at once", async () => {
  const d = daemon({ links: [] });
  const record = recordPosts({ "/artifacts/ids": ok({ ok: true, given: 0, note: "", plain: "" }) });
  const seen = { before: "", after: "" };
  const spy = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost");
    if (!url.pathname.startsWith("/api/control/artifacts/shares")) return spy(input, init);
    if ((init?.method ?? "GET") === "GET") return json(d.answer);
    const made = link("made1", { createdAt: Date.now() });
    d.answer = { ...d.answer, links: [made] };
    return json({ ok: true, link: made, note: "link made", plain: "The link is ready." });
  }) as typeof fetch;
  try {
    await renderPage(`/artifacts/nova/${PAGE}`, async (host) => {
      const share = () => host.querySelector("[data-share]") as HTMLButtonElement;
      await eventually(() => host.querySelector("[data-share]") !== null, 4_000, "the bar's Share");
      seen.before = words(share());
      share().click();
      await eventually(() => button("Create link") !== undefined && !button("Create link")!.disabled, 2_000, "the form");
      button("Create link")!.click();
      await eventually(() => words(share()) !== "Share", 3_000, "the bar's count");
      seen.after = words(share());
    });
  } finally {
    globalThis.fetch = spy;
    record.restore();
  }
  expect(seen).toEqual({ before: "Share", after: "Shared · 1" });
});
