/**
 * The shell's service worker (`src/shell-worker/worker.ts`), run against a fake of the worker's scope: what it keeps,
 * what it answers from the cache, and how it moves to another build. And the build step that writes it
 * (`apps/dashboard/scripts/shell-worker.ts`), whose `sw.js` is run the same way.
 *
 * A dashboard far from its Nouride took 4.8 s to its first paint at a 1000 ms round trip with the HTTP cache warm; the
 * worker answers the shell locally. What it must never do is run one build against another's files, or answer what
 * is not the shell (the API, the event stream).
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOf, CACHE_PREFIX, shellWorker, type BuildMessage, type ShellExtendableEvent, type ShellFetchEvent, type ShellScope, type ShellTapEvent } from "@/shell-worker/worker";
import { shellOf, withBuild, writeShellWorker } from "../scripts/shell-worker";

const ORIGIN = "https://nouride.example";
const page = (build: string | null) => `<!doctype html><html><head><meta charset="UTF-8" />${build ? `<meta name="nouride-build" content="${build}" />` : ""}</head></html>`;

/** A Cache Storage held in maps, keyed by path, as the worker keys it. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  const keyOf = (request: RequestInfo | URL) => new URL(typeof request === "string" ? request : request instanceof URL ? request.href : request.url, ORIGIN).pathname;
  const open = async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (request: RequestInfo | URL) => store.get(keyOf(request))?.clone(),
      put: async (request: RequestInfo | URL, response: Response) => void store.set(keyOf(request), response.clone()),
      addAll: async (paths: string[]) => {
        for (const path of paths) {
          const answer = await network(path);
          if (!answer.ok) throw new TypeError(`addAll: ${path} answered ${answer.status}`);
          store.set(keyOf(path), answer);
        }
      },
    } as unknown as Cache;
  };
  let network: (path: string) => Promise<Response> = async () => new Response("", { status: 404 });
  const caches = {
    open,
    has: async (name: string) => stores.has(name),
    match: async (request: RequestInfo | URL, options?: { cacheName?: string }) => stores.get(options?.cacheName ?? "")?.get(keyOf(request))?.clone(),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  } as unknown as CacheStorage;
  return { caches, stores, setNetwork: (fn: (path: string) => Promise<Response>) => void (network = fn) };
}

/** The server: the files of one build, and a log of what crossed the network. */
function rig(build: string) {
  const { caches, stores, setNetwork } = fakeCaches();
  const server = { build: build as string | null, files: new Map<string, string>([["/dashboard/theme-boot.js", "boot"], ["/dashboard/assets/index-A.js", "entry"], ["/dashboard/assets/page-A.js", "page"]]), down: false };
  const asked: string[] = [];
  const answer = async (path: string): Promise<Response> => {
    asked.push(path);
    if (server.down) throw new TypeError("Failed to fetch");
    if (path === "/dashboard/index.html" || !path.includes(".")) return new Response(page(server.build), { headers: { "content-type": "text/html" } });
    const body = server.files.get(path);
    return body === undefined ? new Response("Not found", { status: 404 }) : new Response(body);
  };
  setNetwork(answer);
  const listeners: Record<string, ((event: never) => void)[]> = {};
  const told: BuildMessage[] = [];
  const registration = { updates: 0, unregistered: false, update: async () => void (registration.updates += 1), unregister: async () => (registration.unregistered = true) };
  const tabs = { open: 1, focused: 0, opened: [] as string[] };
  const tab = { postMessage: (message: unknown) => void told.push(message as BuildMessage), focus: async () => void (tabs.focused += 1) };
  const scope: ShellScope = {
    addEventListener: ((type: string, listener: (event: never) => void) => void (listeners[type] ??= []).push(listener)) as ShellScope["addEventListener"],
    caches,
    clients: { claim: async () => undefined, matchAll: async () => Array.from({ length: tabs.open }, () => tab), openWindow: async (url) => void tabs.opened.push(url) },
    registration,
    location: { origin: ORIGIN },
    skipWaiting: async () => undefined,
    fetch: async (request) => answer(new URL(typeof request === "string" ? request : request.url, ORIGIN).pathname),
  };
  shellWorker(scope, build, ["index.html", "theme-boot.js", "assets/index-A.js"]);

  const lifecycle = async (type: "install" | "activate") => {
    const waits: Promise<unknown>[] = [];
    const event: ShellExtendableEvent = { waitUntil: (promise) => void waits.push(promise) };
    for (const listener of listeners[type] ?? []) listener(event as never);
    await Promise.all(waits);
  };
  /** A request through the worker: its answer, or null when the worker left it to the network. */
  const request = async (path: string, init: { mode?: RequestMode; method?: string } = {}) => {
    const waits: Promise<unknown>[] = [];
    let responded: Promise<Response> | null = null;
    const req = { url: new URL(path, ORIGIN).href, mode: init.mode ?? "cors", method: init.method ?? "GET" } as Request;
    const event: ShellFetchEvent = { request: req, respondWith: (response) => void (responded = response), waitUntil: (promise) => void waits.push(promise) };
    for (const listener of listeners.fetch ?? []) listener(event as never);
    const response = responded ? await (responded as Promise<Response>) : null;
    await Promise.all(waits);
    return response;
  };
  /** A tap on a notification the worker showed: whether it was taken down. */
  const tap = async (data: { page?: string } | null) => {
    const waits: Promise<unknown>[] = [];
    let closed = false;
    const event: ShellTapEvent = { notification: { data, close: () => void (closed = true) }, waitUntil: (promise) => void waits.push(promise) };
    for (const listener of listeners.notificationclick ?? []) listener(event as never);
    await Promise.all(waits);
    return closed;
  };
  return { server, asked, stores, told, tabs, registration, lifecycle, request, tap };
}

describe("installing", () => {
  test("keeps the shell under the build's own name, index.html asked past the HTTP cache", async () => {
    const r = rig("0.8.50-aaa");
    await r.lifecycle("install");
    expect([...r.stores.keys()]).toEqual([`${CACHE_PREFIX}0.8.50-aaa`]);
    expect([...(r.stores.get(`${CACHE_PREFIX}0.8.50-aaa`)?.keys() ?? [])].sort()).toEqual(["/dashboard/assets/index-A.js", "/dashboard/index.html", "/dashboard/theme-boot.js"]);
  });

  test("is refused when the server already answers another build: never a cache of one build's files under another's name", async () => {
    const r = rig("0.8.50-aaa");
    r.server.build = "0.8.50-bbb";
    await expect(r.lifecycle("install")).rejects.toThrow("0.8.50-bbb");
  });
});

describe("taking over", () => {
  test("drops every other build's cache, keeps its own, and tells the pages its build", async () => {
    const old = rig("0.8.49-old");
    await old.lifecycle("install");
    const r = rig("0.8.50-aaa");
    // Both workers share one Cache Storage in a browser: the old build's cache is copied in here.
    r.stores.set(`${CACHE_PREFIX}0.8.49-old`, old.stores.get(`${CACHE_PREFIX}0.8.49-old`) ?? new Map());
    r.stores.set("someone-elses", new Map());
    await r.lifecycle("install");
    await r.lifecycle("activate");
    expect([...r.stores.keys()].sort()).toEqual([`${CACHE_PREFIX}0.8.50-aaa`, "someone-elses"]);
    expect(r.told).toEqual([{ type: "nouride-build", build: "0.8.50-aaa" }]);
  });
});

describe("an opening of the dashboard", () => {
  test("is answered from the cache, whichever page it names, then index.html is asked for again", async () => {
    const r = rig("0.8.50-aaa");
    await r.lifecycle("install");
    r.asked.length = 0;
    r.server.down = true;
    // Answered while the network is down: nothing waited on it.
    const answer = await r.request("/dashboard/chat/abc?x=1", { mode: "navigate" });
    expect(buildOf((await answer?.text()) ?? "")).toBe("0.8.50-aaa");
    expect(r.asked).toEqual(["/dashboard/index.html"]);
    expect(r.registration.updates).toBe(0);
  });

  test("checked against another build asks for the new worker, and the next opening goes to the network", async () => {
    const r = rig("0.8.50-aaa");
    await r.lifecycle("install");
    r.server.build = "0.8.50-bbb";
    const first = await r.request("/dashboard/", { mode: "navigate" });
    expect(buildOf((await first?.text()) ?? "")).toBe("0.8.50-aaa");
    expect(r.registration.updates).toBe(1);
    const next = await r.request("/dashboard/", { mode: "navigate" });
    expect(buildOf((await next?.text()) ?? "")).toBe("0.8.50-bbb");
  });

  test("checked against a build with no worker takes the worker out, with its caches, and tells the pages", async () => {
    const r = rig("0.8.50-aaa");
    await r.lifecycle("install");
    r.server.build = null;
    await r.request("/dashboard/", { mode: "navigate" });
    expect(r.registration.unregistered).toBe(true);
    expect([...r.stores.keys()]).toEqual([]);
    expect(r.told).toEqual([{ type: "nouride-build", build: null }]);
  });
});

describe("the build's files", () => {
  test("come from the cache; a page's chunk is kept as it is first asked for", async () => {
    const r = rig("0.8.50-aaa");
    await r.lifecycle("install");
    r.asked.length = 0;
    expect(await (await r.request("/dashboard/assets/index-A.js"))?.text()).toBe("entry");
    expect(await (await r.request("/dashboard/assets/page-A.js"))?.text()).toBe("page");
    expect(await (await r.request("/dashboard/assets/page-A.js"))?.text()).toBe("page");
    expect(r.asked).toEqual(["/dashboard/assets/page-A.js"]);
  });

  test("one gone from the server means it moved on: the 404 goes to the page, and openings go to the network", async () => {
    const r = rig("0.8.50-aaa");
    await r.lifecycle("install");
    r.server.build = "0.8.50-bbb";
    r.server.files.delete("/dashboard/assets/page-A.js");
    expect((await r.request("/dashboard/assets/page-A.js"))?.status).toBe(404);
    expect(r.registration.updates).toBe(1);
    r.asked.length = 0;
    const next = await r.request("/dashboard/", { mode: "navigate" });
    expect(buildOf((await next?.text()) ?? "")).toBe("0.8.50-bbb");
    expect(r.asked).toEqual(["/dashboard/"]);
  });
});

test("a worker already replaced never makes its deleted cache again, answering what was in flight", async () => {
  const r = rig("0.8.50-aaa");
  await r.lifecycle("install");
  // The next build's worker took over and deleted this build's cache.
  r.stores.delete(`${CACHE_PREFIX}0.8.50-aaa`);
  expect(await (await r.request("/dashboard/assets/page-A.js"))?.text()).toBe("page");
  expect(buildOf((await (await r.request("/dashboard/", { mode: "navigate" }))?.text()) ?? "")).toBe("0.8.50-aaa");
  expect([...r.stores.keys()]).toEqual([]);
});

test("a tap on a notification goes to its page in the tab that is open, and opens one where none is", async () => {
  const r = rig("0.8.50-aaa");
  expect(await r.tap({ page: "/missions/msn_n" })).toBe(true);
  expect({ focused: r.tabs.focused, told: r.told as unknown[], opened: r.tabs.opened }).toEqual({ focused: 1, told: [{ type: "nouride-open", page: "/missions/msn_n" }], opened: [] });
  r.tabs.open = 0;
  await r.tap({ page: "/missions/msn_n" });
  expect(r.tabs.opened).toEqual(["/dashboard/missions/msn_n"]);
});

test("everything that is not the shell is left to the network: the API, the event stream, a write, another site", async () => {
  const r = rig("0.8.50-aaa");
  await r.lifecycle("install");
  for (const [path, init] of [
    ["/api/control/auth/me", {}],
    ["/api/control/events", {}],
    ["/dashboard/sw.js", {}],
    ["/dashboard/assets/index-A.js", { method: "POST" }],
    ["https://elsewhere.example/dashboard/assets/index-A.js", {}],
    ["/llm-gateway/", { mode: "navigate" }],
  ] as const) {
    expect(await r.request(path, init)).toBeNull();
  }
});

describe("the build step", () => {
  const html = '<!doctype html>\n<html><head>\n<meta charset="UTF-8" />\n<link rel="icon" href="/dashboard/favicon.png"\n/>\n<script src="/dashboard/theme-boot.js"></script>\n<script type="module" src="/dashboard/assets/index-A.js"></script>\n<link rel="modulepreload" href="/dashboard/assets/dep-B.js">\n</head></html>';
  const manifest = JSON.stringify({ icons: [{ src: "icons/icon-192.png" }] });

  test("names the build by the release, index.html's bytes and the worker's code, and lists what an opening needs", () => {
    const decided = shellOf(html, manifest, "0.8.50", "worker v1");
    expect(decided.build).toMatch(/^0\.8\.50-[0-9a-f]{12}$/);
    expect(shellOf(html.replace("index-A", "index-C"), manifest, "0.8.50", "worker v1").build).not.toBe(decided.build);
    // A worker changed alone is a new build too: its cache must not be another worker's.
    expect(shellOf(html, manifest, "0.8.50", "worker v2").build).not.toBe(decided.build);
    expect(decided.shell).toEqual(["index.html", "favicon.png", "theme-boot.js", "assets/index-A.js", "assets/dep-B.js", "icons/icon-192.png"]);
  });

  test("writes the build into index.html once, after the charset", () => {
    const named = withBuild(html, "0.8.50-abc");
    expect(buildOf(named)).toBe("0.8.50-abc");
    expect(named.indexOf("nouride-build")).toBeGreaterThan(named.indexOf("charset"));
    expect(() => withBuild(named, "again")).toThrow("already");
  });

  test("writes a classic worker that runs as written, with the build index.html names", async () => {
    const out = mkdtempSync(join(tmpdir(), "nouride-shell-worker-"));
    try {
      writeFileSync(join(out, "index.html"), html);
      writeFileSync(join(out, "manifest.webmanifest"), manifest);
      const decided = await writeShellWorker(out, "0.8.50");
      const script = readFileSync(join(out, "sw.js"), "utf8");
      expect(script).not.toMatch(/^\s*(export|import)\s/m);
      expect(buildOf(readFileSync(join(out, "index.html"), "utf8"))).toBe(decided.build);
      // Run as a browser runs it: one script, `self` its only way out.
      const seen: string[] = [];
      const self = { addEventListener: (type: string) => void seen.push(type), location: { origin: ORIGIN } };
      new Function("self", script)(self);
      expect(seen).toEqual(["install", "activate", "notificationclick", "fetch"]);
      expect(script).toContain(JSON.stringify(decided.shell));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
