/**
 * The Effort chips in an agent's one "How it runs" form on the Brain tab: for an agent its own model answers, the level
 * its requests ask for in every chat. The level it is on is the one checked, "Default" names the install's; a level
 * picked and saved with the form's one Save is posted as the agent's own, "Default" as `default`. A viewer sees it and
 * cannot change it, a save the daemon refuses says why, and under a coding app's agent the folded form of Nouride's own
 * model offers none: its efforts are set with the app's models.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { eventually } from "./wait.ts";
import { useBorrowedGlobals } from "./borrowed-globals.ts";

const GLOBALS = ["window", "document", "navigator", "localStorage", "HTMLElement", "Element", "Node"] as const;
let dom: Window;
let realFetch: typeof fetch;

const borrow = useBorrowedGlobals();

beforeAll(() => {
  dom = new Window({ url: "http://localhost/dashboard/" });
  borrow(dom, GLOBALS);
  realFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Served {
  role?: "admin" | "viewer";
  external?: boolean;
  effort?: string | null;
  /** What a save answers: refused with this error, or saved. */
  refuse?: string;
  /** Held until it resolves: a save on its way. */
  gate?: Promise<void>;
}

function serve(options: Served = {}): { posted: { path: string; body: unknown }[] } {
  const posted: { path: string; body: unknown }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if (init?.method === "POST") {
      posted.push({ path, body: JSON.parse(String(init.body ?? "{}")) });
      await options.gate;
      return options.refuse ? json({ error: options.refuse }, 400) : json({ ok: true });
    }
    if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role: options.role ?? "admin" });
    if (path === "/api/control/status") {
      return json({
        gateways: [],
        agents: [{ id: "nova", displayName: "Nova", provider: "gate", model: "small", effort: options.effort === undefined ? "high" : options.effort, effortDefault: "medium", ...(options.external ? { external: { cli: "codex", profile: "default" } } : {}) }],
      });
    }
    if (path === "/api/control/agents/nova/cli") return json({ cli: "codex", profile: "default", permissions: "risky", model: null, models: [], effort: null, efforts: [], effortChoices: ["low", "medium", "high"], effortDefault: null, unavailable: null });
    if (path === "/api/control/agents/nova/cli/profiles") return json({ profiles: [{ name: "default", inUse: true, signedIn: true, reason: null }], separate: false, models: [] });
    if (path === "/api/control/external-clis") return json({ clis: [{ id: "codex", name: "Codex", installed: true, install: "", experimental: false }] });
    if (path === "/api/control/cli-accounts") return json({ clis: [] });
    if (path === "/api/control/providers") return json({ providers: [{ name: "gate" }] });
    return json({ ok: false, models: [] });
  }) as typeof fetch;
  return { posted };
}

async function mount(): Promise<{ host: HTMLElement; unmount: () => void }> {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { RouterProvider, createRootRoute, createRoute, createRouter, createMemoryHistory, Outlet } = await import("@tanstack/react-router");
  const { default: AgentBrainPage } = await import("@/modules/agents/brain.page");
  const { ToastProvider } = await import("@/commons/components/ui/toast");
  // A coding app's page links to the Models page: a router to hold the links.
  const routes = createRootRoute({ component: () => React.createElement(Outlet) });
  const page = createRoute({ getParentRoute: () => routes, path: "/", component: () => React.createElement(ToastProvider, null, React.createElement(AgentBrainPage, { agentId: "nova" })) });
  const router = createRouter({ routeTree: routes.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.appendChild(host as never);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root.render(React.createElement(QueryClientProvider, { client }, React.createElement(RouterProvider, { router } as never)));
  await eventually(() => host.querySelector("form[data-how-it-runs]") !== null, 2_000, "the Brain tab");
  // The chips are disabled until the viewer is known: a press before that does nothing, and a viewer's look as disabled too.
  await eventually(() => client.getQueryData(["me"]) !== undefined, 2_000, "who is looking");
  // What it drew from that answer: for an account that may write, the chips pressable (or, under a coding app's agent,
  // the line saying where its efforts are set); a viewer's stay disabled, so there is nothing more to wait for.
  if ((client.getQueryData(["me"]) as { role?: string }).role !== "viewer") {
    await eventually(() => levels(host).some((chip) => !chip.disabled) || host.querySelector("[data-own-efforts]") !== null, 2_000, "the page, drawn for who is looking");
  }
  return {
    host,
    unmount: () => {
      root.unmount();
      host.remove();
      client.clear();
    },
  };
}

const levels = (host: HTMLElement) => [...host.querySelectorAll('[data-effort-chips="Effort"] [role="radio"]')] as HTMLButtonElement[];
const level = (host: HTMLElement, text: string) => levels(host).find((entry) => entry.textContent?.trim() === text)!;
const checked = (host: HTMLElement) => levels(host).filter((entry) => entry.getAttribute("aria-checked") === "true").map((entry) => entry.textContent?.trim());
const saveButton = (host: HTMLElement) => [...host.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === "Save") as HTMLButtonElement;

describe("the Effort chips on the Brain tab", () => {
  test("checks the level it is on, names the install's default, and posts the level picked as its own", async () => {
    const { posted } = serve();
    const { host, unmount } = await mount();
    await eventually(() => levels(host).length > 0, 2_000, "the Effort choice");
    expect(levels(host).map((entry) => entry.textContent?.trim())).toEqual(["Default (medium)", "low", "medium", "high", "xhigh", "max"]);
    expect(checked(host)).toEqual(["high"]);
    // Nothing to save until another level is picked.
    expect(saveButton(host).disabled).toBe(true);
    level(host, "low").click();
    await eventually(() => checked(host)[0] === "low" && !saveButton(host).disabled, 2_000, "low picked");
    saveButton(host).click();
    await eventually(() => posted.length === 1, 2_000, "the save");
    expect(posted).toEqual([{ path: "/api/control/agents/nova/effort", body: { effort: "low" } }]);
    unmount();
  });

  test("a level picked while the save is on its way stays picked, and the next save sends it", async () => {
    let release = () => {};
    const served: Served = { gate: new Promise<void>((resolve) => (release = resolve)) };
    const { posted } = serve(served);
    const { host, unmount } = await mount();
    level(host, "low").click();
    await eventually(() => !saveButton(host).disabled, 2_000, "low picked");
    saveButton(host).click();
    await eventually(() => posted.length === 1, 2_000, "the save on its way");
    level(host, "max").click();
    await eventually(() => checked(host)[0] === "max", 2_000, "max picked meanwhile");
    served.effort = "low";
    release();
    await eventually(() => !saveButton(host).disabled, 2_000, "it landed, with something left to save");
    expect(checked(host)).toEqual(["max"]);
    saveButton(host).click();
    await eventually(() => posted.length === 2, 2_000, "the next save");
    expect(posted.map((post) => post.body)).toEqual([{ effort: "low" }, { effort: "max" }]);
    unmount();
  });

  test("Default is posted as `default`, and an agent with none of its own is on it", async () => {
    const { posted } = serve();
    const { host, unmount } = await mount();
    await eventually(() => levels(host).length > 0, 2_000, "the Effort choice");
    level(host, "Default (medium)").click();
    await eventually(() => !saveButton(host).disabled, 2_000, "Default picked");
    saveButton(host).click();
    await eventually(() => posted.length === 1, 2_000, "the save");
    expect(posted[0]!.body).toEqual({ effort: "default" });
    unmount();

    serve({ effort: null });
    const bare = await mount();
    await eventually(() => levels(bare.host).length > 0, 2_000, "the Effort choice");
    expect(checked(bare.host)).toEqual(["Default (medium)"]);
    bare.unmount();
  });

  test("a save the daemon refuses says why", async () => {
    serve({ refuse: "effort is one of low, medium, high, xhigh, max, default" });
    const { host, unmount } = await mount();
    await eventually(() => levels(host).length > 0, 2_000, "the Effort choice");
    level(host, "max").click();
    await eventually(() => !saveButton(host).disabled, 2_000, "max picked");
    saveButton(host).click();
    await eventually(() => (host.querySelector('[role="alert"]')?.textContent ?? "").includes("effort is one of"), 2_000, "the refusal");
    unmount();
  });

  test("a viewer sees the level and cannot change it", async () => {
    serve({ role: "viewer" });
    const { host, unmount } = await mount();
    await eventually(() => levels(host).length > 0, 2_000, "the Effort choice");
    expect(checked(host)).toEqual(["high"]);
    expect(levels(host).every((entry) => entry.disabled)).toBe(true);
    unmount();
  });

  test("under a coding app's agent the folded own-model form offers no effort chips, and says where they are set", async () => {
    serve({ external: true });
    const { host, unmount } = await mount();
    await eventually(() => host.querySelector("[data-own-efforts]") !== null, 2_000, "the line on its efforts");
    expect(host.querySelector("details[data-own-model] form[data-how-it-runs]")).not.toBeNull();
    expect(host.querySelector("details[data-own-model] [data-effort-chips]")).toBeNull();
    unmount();
  });
});
