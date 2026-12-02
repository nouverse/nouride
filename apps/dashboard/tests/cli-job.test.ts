/**
 * A coding CLI installed or updated from its card: for an admin, Install where it is not set up and Nouride installs it
 * itself, Update to a version where one is out, Go back after a failed check. The daemon runs it, and the card reads its
 * job: the step in plain words while it runs, the button held, the installer's lines under Details; a job running before
 * a reload picked up again; how it went when it ends, and the page's CLIs asked again. An update asks once, saying the
 * agents stop for a minute or two; an install asks nothing. Anyone but an admin reads the standing, with no button.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { CliAccountsView, CliJobView } from "@nouride/wire";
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

const mounted: { unmount(): void }[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) root.unmount();
  globalThis.fetch = realFetch;
  dom.document.body.innerHTML = "";
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const CLAUDE: CliAccountsView = { id: "claude-code", name: "Claude Code", installed: true, version: "0.95.0", package: "@agentclientprotocol/claude-agent-acp", standing: { standing: "update", offer: "0.100.0", brings: "2.1.331" }, install: "npm i -g", shared: true, canLogin: true, accounts: [], installs: true };
const GROK: CliAccountsView = { id: "grok", name: "Grok Build", installed: false, install: "nouride agents install grok", shared: false, canLogin: true, accounts: [], installs: true };
/** A CLI a person added, installed by a package manager: Nouride does not install it, the orchestrator is asked. */
const MINE: CliAccountsView = { id: "mine", name: "Mine", installed: false, install: "npm i -g mine-acp", shared: false, canLogin: false, accounts: [] };

const job = (over: Partial<CliJobView>): CliJobView => ({ cli: "grok", action: "install", phase: "installing", changed: true, output: [], lines: 0, startedAt: 0, ...over });

interface Daemon {
  /** Each read of a CLI's job answers the next of these, the last kept; none: no job. */
  jobs: Record<string, CliJobView[]>;
  posted: string[];
  reads: Record<string, number>;
}

async function mount(clis: CliAccountsView[], options: { role?: string; jobs?: Record<string, CliJobView[]>; started?: CliJobView } = {}): Promise<{ host: HTMLElement; daemon: Daemon }> {
  const daemon: Daemon = { jobs: options.jobs ?? {}, posted: [], reads: {} };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    daemon.reads[path] = (daemon.reads[path] ?? 0) + 1;
    if (init?.method === "POST") {
      daemon.posted.push(`${path} ${String(init.body ?? "")}`);
      const cli = path.split("/")[4]!;
      const now = options.started ?? job({ cli });
      daemon.jobs[cli] = [now, ...(daemon.jobs[cli] ?? [])];
      return json({ job: daemon.jobs[cli]!.length > 1 ? daemon.jobs[cli]!.shift() : now });
    }
    const asked = /^\/api\/control\/external-clis\/([^/]+)\/job$/.exec(path);
    if (asked) {
      const line = daemon.jobs[asked[1]!] ?? [];
      return json({ job: line.length > 1 ? line.shift() : (line[0] ?? null) });
    }
    if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role: options.role ?? "admin" });
    if (path === "/api/control/cli-accounts") return json({ clis });
    if (path === "/api/control/status") return json({ orchestrator: "nouva", agents: [{ id: "nouva", displayName: "Nouva" }], gateways: [] });
    return json({ error: "not found" }, 404);
  }) as typeof fetch;
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { RouterProvider, createRootRoute, createRoute, createRouter, createMemoryHistory, Outlet } = await import("@tanstack/react-router");
  const { CodingClis } = await import("@/modules/models/components/CodingClis");
  const root = createRootRoute({ component: () => React.createElement(Outlet) });
  const route = createRoute({ getParentRoute: () => root, path: "/", component: () => React.createElement(CodingClis) });
  const router = createRouter({ routeTree: root.addChildren([route]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.appendChild(host as never);
  const rendered = createRoot(host);
  mounted.push(rendered);
  rendered.render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, React.createElement(RouterProvider, { router } as never)));
  await eventually(() => (host.textContent ?? "").includes(clis[0]!.name), 3_000, "the cards");
  return { host, daemon };
}

const buttons = (host: HTMLElement) => [...host.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
const button = (host: HTMLElement, words: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === words) as HTMLButtonElement | undefined;
/** What a person reads without opening a Details. */
const plain = (host: HTMLElement) => {
  const copy = host.cloneNode(true) as HTMLElement;
  for (const details of copy.querySelectorAll("details")) details.remove();
  return (copy.textContent ?? "").replace(/\s+/g, " ");
};

describe("which button, for whom", () => {
  test("an admin: Install where Nouride installs it, Update to the version it brings where one is out; Ask only for a person's own CLI", async () => {
    const { host } = await mount([CLAUDE, GROK, MINE]);
    await eventually(() => buttons(host).includes("Install") && buttons(host).includes("Update to 2.1.331") && buttons(host).includes("Ask Nouva to set it up"), 3_000, "the buttons");
    expect(buttons(host).filter((words) => words === "Install")).toHaveLength(1);
    // The general ask in the explanation is everyone's; asking the orchestrator to set one up is only the person's own CLI's.
    expect(buttons(host).filter((words) => words.startsWith("Ask Nouva"))).toEqual(["Ask Nouva about coding CLIs", "Ask Nouva to set it up"]);
    // No command named outside Details.
    expect(plain(host)).not.toContain("nouride agents");
  });

  test("an operator reads the standing and presses nothing that installs or updates", async () => {
    const { host } = await mount([CLAUDE, GROK], { role: "operator" });
    await eventually(() => plain(host).includes("Claude Code 2.1.331 is out."), 3_000, "the standing");
    expect(buttons(host).some((words) => words === "Install" || words.startsWith("Update to") || words === "Uninstall" || words === "Ask Nouva to set it up")).toBe(false);
    expect(plain(host)).toContain("An admin of this server can install it here.");
  });
});

describe("an install", () => {
  test("pressed, it starts with no question; the step in plain words, the button held, the installer's lines under Details", async () => {
    const { host, daemon } = await mount([GROK], { started: job({ output: ["downloading grok"], lines: 1 }) });
    await eventually(() => button(host, "Install") !== undefined, 3_000, "Install");
    button(host, "Install")!.click();
    await eventually(() => daemon.posted.length === 1, 3_000, "the install started");
    expect(daemon.posted).toEqual(["/api/control/external-clis/grok/install {}"]);
    await eventually(() => plain(host).includes("Installing Grok Build."), 3_000, "the step");
    expect(button(host, "Install")!.disabled).toBe(true);
    // In the row's one Details, never a second one of the job's own.
    expect(host.querySelector('[data-cli-row="grok"] details [data-cli-job-log]')?.textContent).toContain("downloading grok");
    expect(host.querySelectorAll('[data-cli-row="grok"] details')).toHaveLength(1);
    expect(host.querySelector("dialog[open]")).toBeNull();
  });

  test("when it ends the CLIs are asked again, and the card says it is installed", async () => {
    const { host, daemon } = await mount([GROK], { jobs: { grok: [job({ phase: "installing" }), job({ phase: "checking" }), job({ phase: "done", version: "1.0.92" })] } });
    await eventually(() => plain(host).includes("Grok Build is installed. Sign in to it to use it."), 6_000, "the end");
    expect(daemon.reads["/api/control/cli-accounts"]).toBeGreaterThan(1);
  });
});

describe("an update", () => {
  test("asks once, saying its agents stop for a minute or two; Cancel starts nothing, Update starts it", async () => {
    const { host, daemon } = await mount([CLAUDE], { started: job({ cli: "claude-code", action: "update", phase: "waiting", to: "0.100.0" }) });
    await eventually(() => button(host, "Update to 2.1.331") !== undefined, 3_000, "Update");
    button(host, "Update to 2.1.331")!.click();
    await eventually(() => (host.querySelector("dialog")?.textContent ?? "").includes("Update Claude Code to 2.1.331?"), 3_000, "the question");
    expect(host.querySelector("dialog")!.textContent).toContain("Claude Code's agents stop for a minute or two while it installs");
    button(host, "Cancel")!.click();
    // Its words stay drawn under the closing dialog until the next question: shut is what says it is gone.
    await eventually(() => host.querySelector("dialog[open]") === null, 3_000, "the question gone");
    expect(daemon.posted).toEqual([]);
    button(host, "Update to 2.1.331")!.click();
    await eventually(() => button(host, "Update") !== undefined, 3_000, "the question again");
    button(host, "Update")!.click();
    await eventually(() => daemon.posted.length === 1, 3_000, "the update started");
    expect(daemon.posted).toEqual(["/api/control/external-clis/claude-code/update {}"]);
    await eventually(() => plain(host).includes("Waiting for Claude Code's agents to finish what they are doing."), 3_000, "the step");
  });

  test("a job running before a reload is picked up: its step shown and the button held, with nothing pressed", async () => {
    const { host, daemon } = await mount([CLAUDE], { jobs: { "claude-code": [job({ cli: "claude-code", action: "update", phase: "installing", to: "0.100.0" })] } });
    await eventually(() => plain(host).includes("Installing the new version of Claude Code."), 3_000, "the running job");
    expect(button(host, "Update to 2.1.331")!.disabled).toBe(true);
    expect(daemon.posted).toEqual([]);
  });

  test("a failed check says why in plain words and offers the way back, which sends the version before", async () => {
    const failed = job({ cli: "claude-code", action: "update", phase: "failed", to: "0.100.0", plain: "Claude Code 0.100.0 does not work with this Nouride, so its agents cannot answer. Go back to 0.95.0.", problem: "it no longer offers steering", wayBack: "0.95.0" });
    const { host, daemon } = await mount([{ ...CLAUDE, version: "0.100.0", standing: { standing: "current" } }], { jobs: { "claude-code": [failed] }, started: job({ cli: "claude-code", action: "update", phase: "waiting", to: "0.95.0" }) });
    await eventually(() => button(host, "Go back to 0.95.0") !== undefined, 3_000, "the way back");
    expect(plain(host)).toContain("does not work with this Nouride, so its agents cannot answer.");
    expect(plain(host)).not.toContain("steering");
    // Why, in the check's own words, in the row's one Details, which a failure opens: its sentence points there.
    const details = [...host.querySelectorAll('[data-cli-row="claude-code"] details')];
    expect(details).toHaveLength(1);
    expect(details[0]!.textContent).toContain("it no longer offers steering");
    expect(details[0]!.hasAttribute("open")).toBe(true);
    button(host, "Go back to 0.95.0")!.click();
    await eventually(() => button(host, "Go back") !== undefined, 3_000, "the question");
    button(host, "Go back")!.click();
    await eventually(() => daemon.posted.length === 1, 3_000, "the way back started");
    expect(daemon.posted).toEqual(['/api/control/external-clis/claude-code/update {"version":"0.95.0"}']);
  });

  test("a check that failed before the page opened offers the way back from the card too", async () => {
    const { host } = await mount([{ ...CLAUDE, version: "0.100.0", standing: { standing: "current" }, wayBack: "0.95.0" }]);
    await eventually(() => button(host, "Go back to 0.95.0") !== undefined, 3_000, "the way back");
    expect(buttons(host).some((words) => words.startsWith("Update to"))).toBe(false);
  });
});

describe("the Brain tab of an agent on a CLI that is not set up", () => {
  async function brainTab(role: string, now: CliJobView | null = null): Promise<{ host: HTMLElement; posted: string[] }> {
    const posted: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), "http://localhost").pathname;
      if (init?.method === "POST") return (posted.push(path), json({ job: job({}) }));
      if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role });
      if (path === "/api/control/agents/coder/cli") return json({ cli: "grok", profile: "default", permissions: "risky", model: null, models: [], effort: null, efforts: [], effortChoices: [], effortDefault: null, unavailable: "Grok Build is not installed on this machine", plain: null, wayBack: null, login: null });
      if (path === "/api/control/agents/coder/cli/profiles") return json({ profiles: [], separate: true, models: [] });
      if (path === "/api/control/status") return json({ orchestrator: "nouva", agents: [{ id: "coder", displayName: "Coder" }, { id: "nouva", displayName: "Nouva" }], gateways: [] });
      if (path === "/api/control/external-clis") return json({ room: { enough: true, bytes: 0, needs: 0 }, clis: [{ id: "grok", name: "Grok Build", command: "grok", installed: false, install: "nouride agents install grok", login: true, installs: true }] });
      if (path === "/api/control/external-clis/grok/job") return json({ job: now });
      return json({ error: "not found" }, 404);
    }) as typeof fetch;
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { RouterProvider, createRootRoute, createRoute, createRouter, createMemoryHistory, Outlet } = await import("@tanstack/react-router");
    const { ToastProvider } = await import("@/commons/components/ui/toast");
    const { default: AgentCliPage } = await import("@/modules/agents/cli.page");
    const routes = createRootRoute({ component: () => React.createElement(Outlet) });
    const page = createRoute({ getParentRoute: () => routes, path: "/", component: () => React.createElement(ToastProvider, null, React.createElement(AgentCliPage, { agentId: "coder" })) });
    const router = createRouter({ routeTree: routes.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/"] }) });
    const host = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.appendChild(host as never);
    const rendered = createRoot(host);
    mounted.push(rendered);
    rendered.render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, React.createElement(RouterProvider, { router } as never)));
    await eventually(() => (host.textContent ?? "").includes("Grok Build is not set up on this server yet."), 3_000, "the Brain tab");
    return { host, posted };
  }

  test("an admin installs it from there", async () => {
    const { host, posted } = await brainTab("admin");
    await eventually(() => button(host, "Install") !== undefined, 3_000, "Install");
    expect(buttons(host).some((words) => words.startsWith("Ask Nouva"))).toBe(false);
    button(host, "Install")!.click();
    await eventually(() => posted.length === 1, 3_000, "the install started");
    expect(posted).toEqual(["/api/control/external-clis/grok/install"]);
  });

  test("an operator is told an admin can, with no button", async () => {
    const { host } = await brainTab("operator");
    await eventually(() => plain(host).includes("An admin of this server can install it here."), 3_000, "the words");
    expect(button(host, "Install")).toBeUndefined();
  });

  test("an install that failed there: why in the tab's one Details, opened, with what the installer printed", async () => {
    const failed = job({ phase: "failed", plain: "The install did not finish. Nothing was set up for the agents.", problem: "Grok Build's installer did not finish (exit 1)", output: ["curl: (6) could not resolve host"], lines: 1 });
    const { host } = await brainTab("admin", failed);
    await eventually(() => plain(host).includes("The install did not finish."), 3_000, "the failure");
    const folds = [...host.querySelectorAll("details")].filter((one) => one.querySelector("summary")?.textContent === "Details");
    expect(folds).toHaveLength(1);
    expect(folds[0]!.hasAttribute("open")).toBe(true);
    expect([...folds[0]!.querySelectorAll("[data-cli-job-log] > *")].map((line) => line.textContent)).toEqual(["From the install:", "Grok Build's installer did not finish (exit 1)", "curl: (6) could not resolve host"]);
    // And the install command it had before, in the same one.
    expect(folds[0]!.textContent).toContain("nouride agents install grok");
  });
});
