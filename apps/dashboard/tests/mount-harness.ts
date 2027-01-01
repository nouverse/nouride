/**
 * Mounting the dashboard's pages in a test: a DOM, the app's own router and query client, and `fetch` answered from the
 * engine's own route answers (`fixtures/wire.json`) or a test's (`answer`). Split out of `mount.test.ts` when it outgrew
 * its budget (0.8.0), so a page's cases can live in a file of their own — each calls `useMountHarness()` once.
 */

import { afterAll, afterEach, beforeAll } from "bun:test";
import { Window } from "happy-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { generateRouteTree } from "../scripts/routes.ts";
import { asABrowser, borrowedGlobals, rendersSettled } from "./borrowed-globals.ts";
import { eventually, sleep } from "./wait.ts";

/** Routes' answers the engine wrote (`fixtures/wire.json`), by path. */
export const WIRE = JSON.parse(readFileSync(join(import.meta.dir, "fixtures", "wire.json"), "utf8")) as Record<string, unknown>;

/** Every global a React render touches. Assigned before anything imports React. */
const DOM_GLOBALS = [
  "window",
  "document",
  "navigator",
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "HTMLElement",
  "Element",
  "Node",
  "Event",
  "CustomEvent",
  "MutationObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "DOMParser",
  "Image",
  "matchMedia",
  "ResizeObserver",
] as const;

export let dom: Window;
/** The DOM's globals, lent to the file that mounts and taken back as it ends. */
const lent = borrowedGlobals();
/** Bun's own `fetch`, kept so the stub can be taken back off rather than deleted. */
let realFetch: typeof fetch;

/**
 * What the daemon would answer, by path.
 *
 * Signed in as an admin on a finished install, because that is the state in which every page is
 * reachable — a viewer or an unfinished setup would redirect and this would test the login screen
 * twenty-eight times.
 */
export const RESPONSES: Record<string, unknown> = {
  /**
   * Every route below as the daemon's own routes answer it — the account, the status, setup, settings, providers,
   * the skills hub, MCP tokens, people, memory in each of its views, a conversation — written by the engine's
   * `tests/contracts/dashboard-wire.test.ts` over an install wired as the daemon wires it, which fails when a route
   * answers otherwise. Not hand-written from the wire types (`@nouride/wire`), which agree with any fixture written
   * from them.
   */
  ...WIRE,
  /** The daemon's own answer, up for a day: written as one that began this second, it had read whatever a page saved. */
  "/health": { ...(WIRE["/health"] as object), uptime: 86_400 },
  /**
   * Hand-written, and for good: the update check. Its answer comes from the update plugin (`nouride-update`),
   * which only a built daemon loads, and from the release channel; the engine's tests reach neither, and its install
   * half is this machine's. `tests/web/update-routes.test.ts` holds the route's own shape. A newer release on offer, so
   * the Update page builds its install card and the download it would start — without this it drew "Could not reach
   * the daemon" and nothing under it, which a mount passes just as happily.
   */
  /**
   * Hand-written, and for good: the System page's readings are this machine's own (its memory, its disk, the files in
   * its data folder), so no fixture written from one machine holds on another. The routes' own shapes and words are
   * the engine's `tests/web/system-routes.test.ts`. A container held to 6 GB on a larger machine, with a group for
   * the agents' commands, and a small data folder with one of each thing Files shows.
   */
  "/system": {
    version: "0.8.36",
    uptimeSeconds: 3 * 3600 + 120,
    cores: 4,
    memory: { daemonBytes: 412 * 1024 ** 2, commands: { usedBytes: 1228 * 1024 ** 2, maxBytes: 4608 * 1024 ** 2 }, usedBytes: 2.1 * 1024 ** 3, totalBytes: 6 * 1024 ** 3, limited: true, machineBytes: 8 * 1024 ** 3 },
    disk: { totalBytes: 100 * 1024 ** 3, freeBytes: 64 * 1024 ** 3 },
    folder: "/srv/nouride/.nouride",
  },
  "/system/folder-sizes": {
    state: "ready",
    measuredAt: Date.now() - 3 * 60_000,
    totalBytes: 32 * 1024 ** 3,
    entries: [
      { name: "workspace", kind: "folder", bytes: 20 * 1024 ** 3 },
      { name: "attachments", kind: "folder", bytes: 9 * 1024 ** 3 },
      { name: "data", kind: "folder", bytes: 2.5 * 1024 ** 3 },
      { name: "config.toml", kind: "file", bytes: 8 * 1024 },
    ],
  },
  "/system/files": {
    path: "",
    more: 0,
    leftOut: true,
    entries: [
      { name: "data", path: "data", kind: "folder", sizeBytes: null, modifiedAt: Date.now() - 60_000 },
      { name: "workspace", path: "workspace", kind: "folder", sizeBytes: null, modifiedAt: Date.now() - 3 * 86_400_000 },
      { name: "config.toml", path: "config.toml", kind: "file", sizeBytes: 7231, modifiedAt: Date.now() - 5 * 3_600_000 },
    ],
  },
  "/system/files?path=data": {
    path: "data",
    more: 0,
    leftOut: true,
    entries: [{ name: "nouride.db", path: "data/nouride.db", kind: "file", sizeBytes: 87 * 1024 ** 2, modifiedAt: Date.now() - 30_000, closed: "database" }],
  },
  // The Workspace views, each held to its folder (`root`): before the folder's own answer, which any `path=workspace`
  // would otherwise take.
  "/system/files/workspace": { path: "workspace" },
  "/system/files?path=workspace&root=workspace": {
    path: "workspace",
    more: 0,
    leftOut: false,
    entries: [
      { name: "private", path: "workspace/private", kind: "folder", sizeBytes: null, modifiedAt: Date.now() - 60_000 },
      { name: "shared", path: "workspace/shared", kind: "folder", sizeBytes: null, modifiedAt: Date.now() - 3_600_000 },
    ],
  },
  "/system/files?path=workspace/private/nouva&root=workspace/private/nouva": {
    path: "workspace/private/nouva",
    more: 0,
    leftOut: false,
    entries: [{ name: "plan.md", path: "workspace/private/nouva/plan.md", kind: "file", sizeBytes: 2048, modifiedAt: Date.now() - 7_200_000, removable: true }],
  },
  "/system/files?path=workspace": {
    path: "workspace",
    more: 1200,
    leftOut: false,
    entries: [
      { name: "shots", path: "workspace/shots", kind: "folder", sizeBytes: null, modifiedAt: Date.now() - 86_400_000, removable: true },
      { name: "notes.md", path: "workspace/notes.md", kind: "file", sizeBytes: 2048, modifiedAt: Date.now() - 7_200_000, removable: true },
      { name: "run.sh", path: "workspace/run.sh", kind: "file", sizeBytes: 120, modifiedAt: Date.now() - 7_200_000, removable: true },
      { name: "shot.png", path: "workspace/shot.png", kind: "file", sizeBytes: 300 * 1024, modifiedAt: Date.now() - 7_200_000, removable: true },
    ],
  },
  "/system/files?path=workspace/notes.md": { path: "workspace/notes.md", entries: [], more: 0, leftOut: false, file: { name: "notes.md", path: "workspace/notes.md", kind: "file", sizeBytes: 2048, modifiedAt: Date.now() - 7_200_000, removable: true } },
  // Asked before a download, of any file: it would be handed over.
  "/system/files/download": { ok: true },
  "/system/files/weigh?path=workspace/shots": { entry: { name: "shots", path: "workspace/shots", kind: "folder", sizeBytes: null, modifiedAt: Date.now() - 86_400_000, removable: true }, files: 1204, more: false, bytes: 3.2 * 1024 ** 3 },
  "/system/files/weigh?path=workspace/notes.md": { entry: { name: "notes.md", path: "workspace/notes.md", kind: "file", sizeBytes: 2048, modifiedAt: Date.now() - 7_200_000, removable: true }, files: 1, more: false, bytes: 2048 },
  "/system/files/read?path=workspace/notes.md": {
    entry: { name: "notes.md", path: "workspace/notes.md", kind: "file", sizeBytes: 2048, modifiedAt: Date.now() - 7_200_000 },
    kind: "text",
    text: "# Deploy notes\n\nThe key is [hidden: GitHub token].\n",
    truncated: false,
    masked: true,
  },
  /**
   * Hand-written: export and import. What the routes answer is this machine's own (the room on its disk, the size of
   * its database as it stands), which no fixture written on another machine would hold.
   */
  "/transfer": { export: { state: "none" }, upload: null, imported: null, restarts: true, failed: null, staged: false, held: false, secrets: 4 },
  "/transfer/plan": {
    parts: { config: { files: 3, bytes: 4096 }, agents: { files: 12, bytes: 20_480 }, memory: { files: 40, bytes: 204_800 }, attachments: { files: 2, bytes: 1024 } },
    database: 5 * 1024 * 1024, folders: { files: 310, bytes: 80 * 1024 * 1024 }, bytes: 5 * 1024 * 1024 + 230_400, unread: 0, named: 12, secrets: 4, freeBytes: 20 * 1024 ** 3,
  },
  /**
   * Hand-written: an artifact's guest links. What a link would carry is the files of a folder on this machine, and a
   * link is a row the daemon made; the route's own answer is the engine's `tests/web/artifact-share.test.ts`. A page
   * with no link yet, on a server with no public address.
   */
  "/artifacts/shares": { publicUrl: null, days: [1, 7, 14], goes: { files: [{ path: "index.html", bytes: 2048 }], bytes: 2048, left: [] }, links: [] },
  "/update": {
    supported: true,
    install: { version: "0.7.9", edition: "basic", installDir: "/opt/nouride", supervisor: "systemd", compiled: true, platform: "linux", arch: "x64", musl: false },
    download: { status: "idle", received: 0, total: null, tag: null, artifact: null, error: null },
    check: {
      current: "0.7.9", latest: "0.7.10", newer: true, publishedAt: null, notesUrl: null,
      plan: { can: true, from: "0.7.9", to: "0.7.10", artifact: "nouride-linux-x64.tar.gz" },
    },
  },
};

/** Anything not named above answers with an empty collection of the right shape. */
const EMPTY: Record<string, unknown> = {
  agents: [],
  // Carries the id the pending sender above arrived on, so the card's agent lookup resolves and the
  // `Details` link is built rather than skipped.
  gateways: [{ id: "telegram:nouva", platform: "telegram", name: "nouva", agent: "nouva", enabled: true }],
  providers: [],
  sessions: [],
  rooms: [],
  webhooks: [],
  jobs: [],
  runs: [],
  users: [],
  people: [],
  skills: [],
  proposals: [],
  entries: [],
  /**
   * One pending draft, for the same reason the sender list below carries one: Overview's alert strip
   * renders *nothing* per queue that is empty, so `[]` mounts the component without running the
   * branch that builds the row and its router link.
   */
  pending: [
    {
      id: "d1",
      createdAt: 0,
      agentId: "nouva",
      gatewayId: null,
      chatId: null,
      triggerKind: "user_request",
      triggerReason: "asked twice",
      name: "deploy-notes",
      description: "How this box is deployed",
      requires: "",
      body: "# Deploy\n",
      target: null,
      files: [],
      carries: [],
      model: null,
      status: "pending",
      decidedAt: null,
      decidedBy: null,
      publishedPath: null,
    },
  ],
  turns: [],
  messages: [],
  files: [],
  models: [],
  drafts: [],
  windows: { sessions: 30, audit: 30, logs: 14 },
  items: [],
  total: 0,
  /**
   * Fields three pages reach into without tolerating their absence, and the daemon always sends.
   *
   * All three were found by this test failing on its own thin fixture, and none of them is a live
   * bug — `/access`, `/logs/stored` and `/policy/spend` build every one of these unconditionally,
   * so they are part of the contract rather than something the daemon may omit.
   *
   * They are worth naming anyway, because the shape of the fragility is the same in all three:
   * `access.data.senders.filter(…)`, `head.span.oldest`, and `spent.toFixed(4)` behind a
   * `spent === null` check that an absent field walks straight past. The wire types declare each
   * field required, so TypeScript is satisfied and a thin response is a crash. That is the argument
   * for this fixture answering *plausibly* rather than answering `{}`: a page that would break on a
   * real response has to fail here, and a page that only breaks on a response the daemon cannot
   * produce must not.
   */
  /**
   * One pending sender, not an empty list.
   *
   * Overview's pending-pairings card renders *nothing* when the queue is empty, so a fixture of `[]`
   * mounts the page without ever running the card — and the card is the half that can throw. Its row
   * builds a router `Link` from a gateway lookup, which fails at render rather than at type-check.
   */
  senders: [
    {
      gatewayId: "telegram:nouva",
      senderId: "5550001111",
      senderName: "A Stranger",
      status: "pending",
      code: "ABC-234",
      told: true,
      chatId: "1",
      requestedAt: 0,
      expiresAt: null,
      resolvedAt: null,
      resolvedBy: null,
    },
  ],
  allowlist: [],
  mode: "pair",
  editable: true,
  components: [],
  span: { oldest: null, newest: null },
  retentionDays: 14,
  maxDailyCostUsd: 0,
  maxDailyTokens: 0,
  alertThresholdPct: 80,
  spentTodayUsd: null,
  unpricedRequests: 0,
};

/** Per-test answers that win over `RESPONSES`, cleared after every test. */
/** What the daemon answers 404 for where the thing asked is not there, unless a test says it is: a page that names no sources. */
const NOT_THERE: Record<string, { error: string; plain: string }> = {
  "/artifacts/sources": { error: "no sources", plain: "This artifact names no sources." },
};

/**
 * Hand-written: the address Preview's frame loads (`POST /artifacts/view`). A new one at each ask, as the daemon makes
 * it, ending in the page asked for, so a test can tell a frame loaded again from one left as it was. The route's own
 * answer is the engine's `tests/web/artifacts.test.ts`.
 */
let views = 0;
function viewAddress(init: RequestInit): { src: string } {
  const { path } = JSON.parse(String(init.body)) as { path: string };
  views += 1;
  return { src: `/artifact/${views.toString(16).padStart(64, "0")}/${path.slice(path.lastIndexOf("/") + 1)}` };
}
/**
 * Hand-written: what the daemon tells of a page no test answered for (`GET /artifacts/about`): an HTML page with no
 * title, alone in its artifact. What the page is drawn as is the daemon's to say, so a page is not drawn without it.
 */
function aboutPage(query: URLSearchParams): unknown {
  const path = query.get("path") ?? "";
  return { ok: true, title: null, kind: "html", bytes: 0, pages: [{ path, kind: "html" }], sha256: "", picture: null };
}
/**
 * One piece of work as its own page is answered (`GET /jobs/:id`), from the list there is: a wide Helpers opens the first
 * by itself, so a test of the list alone is asked for it too. Answered with no job in it, the page broke once that was
 * in, and such a test passed only where it had read the list before.
 */
function jobPage(bare: string): unknown {
  const id = /^\/jobs\/([^/]+)$/.exec(bare)?.[1];
  const { jobs } = (overrides["/jobs"]?.body ?? RESPONSES["/jobs"] ?? {}) as { jobs?: { id: string }[] };
  const job = id === undefined ? undefined : jobs?.find((one) => one.id === decodeURIComponent(id));
  return job ? { job, steps: [] } : undefined;
}
/** What a page asked Preview's frame address with, oldest first, from the POSTs a test recorded. */
export const viewsAsked = (posts: { path: string; body: unknown }[]) => posts.filter((post) => post.path === "/artifacts/view").map((post) => post.body as { agent: string; path: string; channel: string });

/** `hold`: never answered — the page as it is while a request is on its way. */
/** `type`: an answer that is a file, its `body` sent as it is under that type, where every other is JSON. */
export const overrides: Record<string, { status: number; body: unknown; hold?: boolean; type?: string }> = {};

/** This test's answers, replacing the last ones whole: one object every test file reads, so it is never reassigned. */
export function answer(next: typeof overrides): void {
  for (const path of Object.keys(overrides)) delete overrides[path];
  Object.assign(overrides, next);
}

/** What the pages' canvases were asked to draw, call by call — `fillText` with its label, say. */
export let painted: { method: string; args: unknown[] }[] = [];

/** A stand-in 2D context: properties are kept, every method is recorded and does nothing. */
function imageData(width: number, height: number): { width: number; height: number; data: Uint8ClampedArray } {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

function context2d(canvas: unknown): unknown {
  const state: Record<string, unknown> = { canvas };
  return new Proxy(state, {
    get(target, key) {
      if (typeof key !== "string") return undefined;
      if (key in target) return target[key];
      return (...args: unknown[]) => {
        painted.push({ method: key, args });
        if (key === "measureText") return { width: String(args[0] ?? "").length * 6 };
        // The Office paints its cats pixel by pixel (0.8.1). The stub is installed on happy-dom's canvas for every test
        // file after this one, so without real pixels the Office's own tests failed — but only when run after this.
        if (key === "createImageData") return imageData(Number(args[0]), Number(args[1]));
        return undefined;
      };
    },
    set(target, key, value) {
      target[String(key)] = value;
      return true;
    },
  });
}

function install(): void {
  // A desktop's window: wide enough for a page's panel beside its own column (`useDesktop`), as most are read.
  dom = new Window({ url: "http://localhost/dashboard/", width: 1440, height: 900 });
  const globals = globalThis as unknown as Record<string, unknown>;
  const source = dom as unknown as Record<string, unknown>;
  lent.borrow(dom, DOM_GLOBALS);

  /**
   * `scrollTo`, which happy-dom does not implement and the router calls on every navigation: on the window itself as it
   * is on `globalThis`, which has it with the window.
   *
   * A no-op rather than a fixture: the assertion here is that a page runs, and a router restoring
   * scroll position has nothing to do with that. Left unstubbed it fails every single page with
   * `ReferenceError: scrollTo is not defined`, which is a loud way of testing happy-dom.
   */
  source.scrollTo = () => {};

  /**
   * The document in standards mode, as the dashboard's own is (`index.html` starts with `<!doctype html>`). happy-dom
   * does not say a mode at all, and KaTeX, reading that as quirks mode, refuses to typeset any formula.
   */
  Object.defineProperty(dom.document, "compatMode", { value: "CSS1Compat", configurable: true });

  /**
   * A 2D context for `<canvas>`, which happy-dom answers with `null`.
   *
   * The memory graph draws on one, and its engine (`ui-graph`) takes the context as given: against `null` the page
   * threw on its first frame, so no test drew it at all. This one does nothing but write down what was drawn, and
   * measures text at six pixels a character, which is all the label layout asks of it. `createImageData` hands back
   * real pixels, which the Office's cats are painted into.
   */
  lent.stub((source.HTMLCanvasElement as { prototype: object }).prototype, {
    getContext(kind: string) {
      return kind === "2d" ? context2d(this) : null;
    },
  });

  /**
   * Only the control API is answered. Everything else goes to the real `fetch`.
   *
   * Bun runs every test file in one process, so a blanket stub is not scoped to this file — and one
   * was not: `cli-setup.test.ts` starts a real HTTP server and probes it for a model list, and with
   * everything intercepted it failed two hundred tests later with "an api key is required". That
   * reads as a bug in the setup wizard and was a stub answering a request it knew nothing about.
   *
   * Narrow by path rather than only cleaned up afterwards, because the cleanup is the second line of
   * defence and this is the first.
   */
  realFetch = globalThis.fetch;
  globals.fetch = (input: unknown, init?: unknown): Promise<Response> => {
    const url = String(typeof input === "string" ? input : (input as Request).url);
    const { pathname } = new URL(url, "http://localhost");
    /**
     * `/api/health` as well as `/api/control`, and the omission was not harmless.
     *
     * Overview asks for health first and renders "Engine unreachable" without it. That path is not
     * under `/api/control`, so it fell through to the real `fetch`, failed against a daemon that is
     * not running, and the home page rendered its error box — which is not a React error and is not
     * an empty string, so this test passed on it. The most-looked-at page in the app had its body
     * mounted by nothing, and the `"/health"` fixture below was dead code nothing could reach.
     */
    if (!pathname.startsWith("/api/control") && pathname !== "/api/health") {
      return realFetch(input as RequestInfo, init as RequestInit);
    }

    const bare = pathname === "/api/health" ? "/health" : pathname.replace(/^\/api\/control/, "");
    // A fixture asked with a query (`/memory/graph?show=both`) answers a request whose query holds those values; the
    // bare path answers the rest. A name given more than once (`on=a&on=b`) is held to all its values, in any order and
    // none more: the first alone let a request through that sent another connection beside the one asked for.
    const query = new URL(url, "http://localhost").searchParams;
    const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((value, i) => value === [...b].sort()[i]);
    const withQuery = (table: Record<string, unknown>) =>
      Object.keys(table).find((key) => {
        if (!key.startsWith(`${bare}?`)) return false;
        const wanted = new URLSearchParams(key.slice(bare.length + 1));
        return [...new Set(wanted.keys())].every((name) => same(query.getAll(name), wanted.getAll(name)));
      });
    const path = withQuery(overrides) ?? withQuery(RESPONSES) ?? bare;
    // Overrides first, so a test can put the app in a state the shared fixture does not describe —
    // signed *out*, which is the only state in which the login page is the page that renders.
    const override = overrides[path] ?? overrides[bare];
    if (override?.hold) return new Promise<Response>(() => {});
    if (override?.type) {
      const bytes = typeof override.body === "string" ? new TextEncoder().encode(override.body) : (override.body as Uint8Array);
      return Promise.resolve(new Response(bytes as unknown as BodyInit, { status: override.status, headers: { "content-type": override.type, "content-length": String(bytes.length) } }));
    }
    if (override) {
      return Promise.resolve(
        new Response(JSON.stringify(sinceCursor(bare, query, override.body)), {
          status: override.status,
          headers: { "content-type": "application/json" },
        }),
      );
    }
    if (bare === "/artifacts/view") return Promise.resolve(new Response(JSON.stringify(viewAddress(init as RequestInit)), { status: 200, headers: { "content-type": "application/json" } }));
    if (bare === "/artifacts/about") return Promise.resolve(new Response(JSON.stringify(aboutPage(query)), { status: 200, headers: { "content-type": "application/json" } }));
    const absent = NOT_THERE[bare];
    if (absent) return Promise.resolve(new Response(JSON.stringify(absent), { status: 404, headers: { "content-type": "application/json" } }));
    const body = sinceCursor(bare, query, RESPONSES[path] ?? jobPage(bare) ?? EMPTY);
    return Promise.resolve(
      new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }),
    );
  };
}

/**
 * A session's live turn as the daemon answers it, a test's own answer too: asked again about the same turn, only the
 * steps after the cursor. The whole list each time doubled the steps on the poll after the first, and a test that read
 * the line late — on a slow machine — counted six steps where the turn had three.
 */
function sinceCursor(bare: string, query: URLSearchParams, body: unknown): unknown {
  const turn = (body as { turn?: { id: string; steps: { seq: number }[] } | null } | null)?.turn;
  if (!/^\/sessions\/[^/]+\/live$/.test(bare) || !turn || query.get("turn") !== turn.id) return body;
  const after = Number(query.get("after") ?? 0);
  return { ...(body as object), turn: { ...turn, steps: turn.steps.filter((step) => step.seq > after) } };
}

/**
 * Errors React swallows into its own logging, collected.
 *
 * A render that throws inside a component does not reject the promise this test awaits — React
 * catches it, logs it and renders nothing. So an assertion on the returned tree alone would pass on
 * a page that crashed. `console.error` is where the evidence goes.
 */
export let errors: string[] = [];
const realError = console.error;

/**
 * The harness's hooks, registered by each file that mounts pages: the DOM and the stubbed `fetch` installed before its
 * first test and taken back off after its last, and each test's answers, errors and drawings cleared after it.
 */
export function useMountHarness(): void {
  beforeAll(async () => {
    // The route tree is generated and gitignored: written here from `src/routes`, so a fresh clone has one and a route
    // added since the last build is in it.
    await generateRouteTree();
    install();
    await asABrowser();
  });

  afterEach(async () => {
    console.error = realError;
    errors = [];
    answer({});
    painted = [];
    // Each test is a browser nothing was kept in: a group pinned or an automation left unsaved by one test would be
    // there for the next, in this file or another.
    (globalThis as { localStorage?: Storage }).localStorage?.clear();
    // What a test saved does not wait for a restart in the next one, nor does a restart it followed, in this file or
    // another. Imported here, as the pages are: the dashboard's modules are loaded once the browser's globals are in place.
    (await import("@/commons/lib/restart")).forgetRestart();
    // Nor does a change an agent wrote, or one a test answered, wait for the next test's page: both are the whole
    // browser's, and a change is told from another by its id, which the tests give again and again.
    (await import("@/commons/lib/live-edit")).forgetLiveEdits();
    // Nor a file a test attached and did not send, held for its preview.
    (await import("@/commons/lib/draft-file")).dropDrafts();
    // Nor a new build's bar (`shell-worker.ts`): up once, it stood over every page after it, in every file.
    (await import("@/commons/lib/shell-worker")).forgetNewBuild();
    // Nor a cat, which is drawn once and kept: the next file may draw on a canvas of its own (`pixel-canvas.ts`), and
    // was handed the picture this one's had never put a pixel in.
    (await import("@/commons/cat/sprite")).forgetSprites();
  });

  afterAll(async () => {
    /**
     * React first, then the globals.
     *
     * `root.unmount()` schedules work rather than finishing it, and the scheduler's callback reads
     * `window.event`. Tearing the globals down without waiting produced `ReferenceError: window is
     * not defined` as an "unhandled error between tests" — attributed to no test, from a stack inside
     * `react-dom`, at the top of a run that otherwise reported 3540 passing.
     */
    await rendersSettled();

    /**
     * Every global put on `globalThis` is taken back off.
     *
     * Bun runs test files in one process, so these are not scoped to this file — and `fetch` in
     * particular is not a harmless leak. Left installed it made `cli-setup.test.ts` fail two hundred
     * tests later with "an api key is required", which reads as a bug in the setup wizard and is a
     * stub answering `{}` to a request it knew nothing about.
     *
     * Each is put back as it was (`borrowed-globals.ts`), not deleted: `navigator`, `Event` and `CustomEvent` are
     * Bun's own as `fetch` is, and deleting them took them from every file after this one. Deleting `fetch` once left
     * `ReferenceError: fetch is not defined` two hundred tests later, the same leak wearing the opposite sign.
     */
    lent.giveBack();
    globalThis.fetch = realFetch;
    dom.close?.();
  });
}

/** Route paths as TanStack knows them, with parameters filled in with something plausible. */
export const PAGES: [name: string, path: string][] = [
  ["home", "/"],
  ["work", "/work"],
  ["settings", "/settings"],
  ["agents", "/agents"],
  ["agent settings", "/agents/settings"],
  ["agent files", "/agents/nouva"],
  ["agent brain", "/agents/nouva/brain"],
  ["agent connections", "/agents/nouva/gateways"],
  ["agent access", "/agents/nouva/access"],
  ["agent skills", "/agents/nouva/skills"],
  ["agent mcp", "/agents/nouva/mcp"],
  ["agent workspace", "/agents/nouva/workspace"],
  ["workspace", "/workspace"],
  ["workspace, a folder", "/workspace?path=workspace/private"],
  ["mcp library", "/mcp"],
  ["connected apps", "/connected-apps"],
  ["connected apps, which one", "/connected-apps/new"],
  ["connected apps, what a new one may do", "/connected-apps/new?app=zed"],
  ["a connected app", "/connected-apps/tok_1"],
  ["a connected app, its set-up", "/connected-apps/tok_1?step=setup"],
  ["web search", "/web-search"],
  ["secrets", "/secrets"],
  ["chat", "/chat"],
  // A conversation and a room are their own routes, each handing the page an id the index never does.
  ["chat, a conversation", "/chat/ses_1"],
  ["chat, a room", "/chat/room/room_1"],
  ["automations", "/automations"],
  ["automations, the webhooks", "/automations?start=webhook"],
  ["an automation", "/automations/cron_1"],
  ["a new automation", "/automations/new"],
  // The addresses Schedule and Webhooks had: each lands on Automations.
  ["schedule", "/schedule"],
  ["webhooks", "/webhooks"],
  ["skills", "/skills"],
  ["memories", "/memories"],
  ["memory graph", "/memories/graph"],
  ["models", "/models"],
  ["people", "/people"],
  ["groups", "/groups"],
  ["access", "/access"],
  ["access, denied", "/access?tab=denied"],
  ["access, blocked", "/access?tab=blocked"],
  ["access, history", "/access?tab=history&agent=nouva"],
  ["open agents", "/open-agents"],
  ["users", "/users"],
  ["logs", "/logs"],
  ["system", "/system"],
  ["files", "/files"],
  ["files, a folder", "/files?path=workspace"],
  ["files, a file", "/files?path=workspace/notes.md"],
  ["a file's preview page", "/view?src=%2Fapi%2Fcontrol%2Fsessions%2Fses_1%2Fturns%2Fturn_1%2Ffiles%2F0&name=notes.md"],
  ["account", "/account"],
  ["box", "/box"],
  ["update", "/update"],
  ["license", "/license"],
  ["export and import", "/transfer"],
  // Where a first sign-in with a printed password lands; nothing redirects an admin away from it.
  ["welcome", "/welcome"],
  ["llm gateway", "/llm-gateway"],
  ["missions", "/missions"],
  ["missions, one agent's", "/missions?agent=nouva"],
  ["a mission", "/missions/msn_1"],
  ["login", "/login"],
];

/** What `interact` can reach besides the page: the cache, to refetch through, and where the router is now. */
export interface MountedApp {
  queryClient: import("@tanstack/react-query").QueryClient;
  location: () => string;
  /** The address's search parameters as the router holds them now: what a reload would read. */
  search: () => Record<string, unknown>;
  /** To another page, as a link to it goes. */
  navigate: (to: string) => void;
  /** The browser's Back and Forward, as the router's own history takes them. */
  back: () => void;
  forward: () => void;
}

/**
 * Mount the app at one route and return what it drew — after `interact`, when a test clicks through it. `before`: what the
 * page does with its query client before it is drawn, as `main.tsx` does (`mount-device-copy.test.ts`).
 */
export async function renderPage(path: string, interact?: (host: HTMLElement, app: MountedApp) => Promise<void>, before?: (queryClient: MountedApp["queryClient"]) => Promise<void>): Promise<string> {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { RouterProvider, createMemoryHistory } = await import("@tanstack/react-router");
  const { createAppRouter } = await import("@/router");
  const { ToastProvider } = await import("@/commons/components/ui/toast");

  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };

  // The app's own router, error and 404 pages included — not one assembled here that the app does not ship.
  const router = createAppRouter(createMemoryHistory({ initialEntries: [`/dashboard${path}`] }));

  // Retries off: a query that fails here should fail once and let the page render its error
  // state, not hold the test open for three backoffs.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });

  await before?.(queryClient);

  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const root = createRoot(host as unknown as HTMLElement);

  root.render(
    React.createElement(
      QueryClientProvider,
      { client: queryClient },
      React.createElement(
        ToastProvider,
        null,
        React.createElement(RouterProvider, { router }),
      ),
    ),
  );

  // Two ticks past the first paint: the gate resolves `/setup/state` and `/auth/me` before any
  // page renders at all, so a single flush only ever tests the loading spinner.
  await router.load();
  for (let i = 0; i < 8; i += 1) await sleep(10);
  try {
    if (interact) {
      await interact(host as unknown as HTMLElement, {
        queryClient,
        location: () => router.state.location.pathname,
        search: () => ({ ...router.state.location.search }),
        navigate: (to) => void router.navigate({ to }),
        back: () => router.history.back(),
        forward: () => router.history.forward(),
      });
    }
    return host.innerHTML;
  } finally {
    // Unmounted when a step throws too: a page left mounted went on asking its queries through the next tests' fetch,
    // and one failed knowledge test in CI failed ten restart tests in another file after it.
    root.unmount();
    host.remove();
  }
}

/** Pressing, typing and what a page posts — for a test that clicks through one. */
export const buttons = (host: HTMLElement) => [...host.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
export const press = (host: HTMLElement, label: string) => ([...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLElement).click();
export const type = (input: HTMLInputElement | HTMLTextAreaElement, text: string) => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, text);
  input.dispatchEvent(new (input.ownerDocument.defaultView as unknown as typeof globalThis).Event("input", { bubbles: true }));
};
/**
 * A dropdown (`SearchSelect`) by what it picks: what its button holds, its rows once opened, and a row picked. The list
 * is drawn on the page's body, over every card, so it is read there.
 */
export const dropdown = (host: HTMLElement, label: string) => {
  const button = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="listbox"]')].find((one) => one.getAttribute("aria-label")?.startsWith(`${label}: `));
  const rows = () => [...host.ownerDocument.body.querySelectorAll<HTMLElement>(`[role="listbox"][aria-label="${label}"] [role="option"] button`)];
  // Its words, which a picture may stand before (an agent's face).
  const named = (row: HTMLElement) => row.querySelector("span.truncate")?.textContent?.trim() ?? "";
  const open = async () => {
    // Its button is drawn with its page, which a pick that changes the address draws again: waited for, never assumed.
    // On a busy machine a second pick came before the page was back, and found no button to press.
    await eventually(() => rows().length > 0 || button() !== undefined, 2_000, `the ${label} button`);
    if (rows().length === 0) button()!.click();
    await eventually(() => rows().length > 0, 2_000, `the ${label} list`);
    return rows().map(named);
  };
  return {
    button,
    holds: () => button()?.getAttribute("aria-label")?.slice(label.length + 2) ?? null,
    open,
    pick: async (option: string) => {
      await open();
      rows().find((row) => named(row) === option)!.click();
    },
  };
};
/** Every POST the page sends from here on, by path, with its body — answered from `answers` where it names the path. */
export const recordPosts = (answers: Record<string, { status: number; body: unknown }> = {}) => {
  const posts: { path: string; body: unknown }[] = [];
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const url = String(typeof input === "string" ? input : (input as Request).url);
    if (init?.method !== "POST") return (spy as typeof fetch)(input as RequestInfo, init);
    const path = new URL(url, "http://localhost").pathname.replace(/^\/api\/control/, "");
    // An upload's form is recorded by the names of its files: what a test can say of one.
    const body = init.body instanceof FormData ? { files: init.body.getAll("files").map((file) => (file as File).name) } : init.body ? JSON.parse(String(init.body)) : null;
    posts.push({ path, body });
    const answer = answers[path];
    return answer ? Promise.resolve(new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } })) : (spy as typeof fetch)(input as RequestInfo, init);
  }) as typeof fetch;
  return { posts, restore: () => void (globalThis.fetch = spy) };
};
/** What was typed has reached React: the button it enables can be pressed. */
export const enabled = (host: HTMLElement, label: string) =>
  eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === label && !button.disabled), 2_000, `${label} enabled`);
