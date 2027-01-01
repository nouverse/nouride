/**
 * The Coding CLIs as a list, one open at a time: five cards one under the other were a long page to scroll for the one a
 * person came for. Closed on arrival, each row says what there is to know at a glance; a link's CLI is the one open;
 * what is inside stays there while it is closed, so a sign-in goes on. One Details a CLI, with what its installer printed
 * in it, opened by itself when a job failed. And the Uninstall, for an admin, where Nouride installed the CLI: its
 * question names the agents that stop answering, and says the accounts are not what goes.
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
const on = (...names: string[]) => names.map((name) => ({ id: name.toLowerCase(), name, signedIn: true }));

const CLAUDE: CliAccountsView = {
  id: "claude-code", name: "Claude Code", maker: "Anthropic", installed: true, version: "0.113.0", package: "@agentclientprotocol/claude-agent-acp", install: "npm i -g", shared: true, canLogin: true, installs: true, uninstalls: true,
  parts: [{ kind: "cli", name: "Claude Code", version: "2.1.331" }, { kind: "connector", name: "@agentclientprotocol/claude-agent-acp", version: "0.113.0" }],
  standing: { standing: "current" },
  accounts: [{ name: "team", signedIn: true, agents: on("Nix", "Nox") }, { name: "spare", signedIn: false, agents: [] }],
};
const CODEX: CliAccountsView = { id: "codex", name: "Codex", maker: "OpenAI", installed: true, version: "2.5.0", package: "@agentclientprotocol/codex-acp", install: "npm i -g", shared: false, canLogin: true, installs: true, standing: { standing: "update", offer: "2.12.1" }, accounts: [{ name: "work", signedIn: true, agents: on("Kuro") }, { name: "home", signedIn: true, agents: [] }] };
const GROK: CliAccountsView = { id: "grok", name: "Grok Build", maker: "xAI", experimental: true, installed: false, install: "nouride agents install grok", shared: false, canLogin: true, accounts: [], installs: true };

const job = (over: Partial<CliJobView>): CliJobView => ({ cli: "claude-code", action: "update", phase: "installing", changed: true, output: [], lines: 0, startedAt: 0, ...over });

interface Daemon {
  jobs: Record<string, CliJobView[]>;
  posted: string[];
  reads: Record<string, number>;
  opened: (string | null)[];
}

/** `listed`: the CLIs as the daemon answers them, or a function read at each ask, for an answer that changes. */
async function mount(listed: CliAccountsView[] | (() => CliAccountsView[]), options: { role?: string; jobs?: Record<string, CliJobView[]>; started?: CliJobView; open?: string } = {}): Promise<{ host: HTMLElement; daemon: Daemon; askedAgainIn: () => unknown }> {
  const daemon: Daemon = { jobs: options.jobs ?? {}, posted: [], reads: {}, opened: [] };
  const now = () => (typeof listed === "function" ? listed() : listed);
  const clis = now();
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    daemon.reads[path] = (daemon.reads[path] ?? 0) + 1;
    const login = { running: true, output: "Open https://claude.example.test/x\n", links: ["https://claude.example.test/x"], exitCode: null, signedIn: false };
    if (path.endsWith("/login")) return (init?.method === "POST" && daemon.posted.push(`${path} ${String(init.body ?? "")}`), json({ ok: true, login }));
    if (init?.method === "POST") {
      daemon.posted.push(`${path} ${String(init.body ?? "")}`);
      const cli = path.split("/")[4]!;
      const now = options.started ?? job({ cli });
      daemon.jobs[cli] = [now, ...(daemon.jobs[cli] ?? [])];
      return json({ job: now });
    }
    const asked = /^\/api\/control\/external-clis\/([^/]+)\/job$/.exec(path);
    if (asked) {
      const line = daemon.jobs[asked[1]!] ?? [];
      return json({ job: line.length > 1 ? line.shift() : (line[0] ?? null) });
    }
    if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role: options.role ?? "admin" });
    if (path === "/api/control/cli-accounts") return json({ clis: now() });
    if (path === "/api/control/status") return json({ orchestrator: "nouva", agents: [{ id: "nouva", displayName: "Nouva" }], gateways: [] });
    if (path.endsWith("/use")) return json({ use: null, at: null });
    return json({ error: "not found" }, 404);
  }) as typeof fetch;
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { RouterProvider, createRootRoute, createRoute, createRouter, createMemoryHistory, Outlet } = await import("@tanstack/react-router");
  const { CodingClis } = await import("@/modules/models/components/CodingClis");
  // Its props are optional as a whole (a page may draw it with none), which `createElement` reads as no props at all.
  const List = CodingClis as (props: { open?: string | undefined; onOpen?: (cli: string | null) => void }) => ReturnType<typeof CodingClis>;
  const root = createRootRoute({ component: () => React.createElement(Outlet) });
  const route = createRoute({ getParentRoute: () => root, path: "/", component: () => React.createElement(List, { open: options.open, onOpen: (cli: string | null) => void daemon.opened.push(cli) }) });
  const router = createRouter({ routeTree: root.addChildren([route]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.appendChild(host as never);
  const rendered = createRoot(host);
  mounted.push(rendered);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  rendered.render(React.createElement(QueryClientProvider, { client }, React.createElement(RouterProvider, { router } as never)));
  await eventually(() => host.querySelectorAll("[data-cli-row]").length === clis.length, 3_000, "the rows");
  /** How soon the page will ask for the list again, as its query decides now: milliseconds, or false for not at all. */
  const askedAgainIn = () => {
    const query = client.getQueryCache().find({ queryKey: ["cli-accounts"] })!;
    const every = query.observers[0]!.options.refetchInterval;
    return typeof every === "function" ? every(query) : every;
  };
  return { host, daemon, askedAgainIn };
}

const row = (host: HTMLElement, id: string) => host.querySelector(`[data-cli-row="${id}"]`) as HTMLElement;
const head = (host: HTMLElement, id: string) => row(host, id).querySelector(":scope > button") as HTMLButtonElement;
const inside = (host: HTMLElement, id: string) => row(host, id).querySelector(":scope > div") as HTMLElement;
const openRows = (host: HTMLElement) => [...host.querySelectorAll("[data-cli-row]")].filter((one) => one.getAttribute("data-open") === "yes").map((one) => one.getAttribute("data-cli-row"));
const said = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
/** What a row says at its end while it is closed, each thing apart. */
const glance = (host: HTMLElement, id: string) => [...(row(host, id).querySelector("[data-cli-glance]")?.children ?? [])].map(said);
const button = (within: Element, words: string) => [...within.querySelectorAll("button")].find((one) => said(one) === words) as HTMLButtonElement | undefined;
/** The Details of a row, by its word: a running sign-in has a fold of its own, under another name. */
const details = (host: HTMLElement, id: string) => [...inside(host, id).querySelectorAll("details")].filter((one) => said(one.querySelector("summary")) === "Details");

describe("the list, one open at a time", () => {
  test("every row closed on arrival, what is inside there but not shown; opening one closes the one that was open, and a second press closes it", async () => {
    const { host, daemon } = await mount([CLAUDE, CODEX, GROK]);
    expect(openRows(host)).toEqual([]);
    expect([CLAUDE, CODEX, GROK].map((cli) => [head(host, cli.id).getAttribute("aria-expanded"), inside(host, cli.id).hasAttribute("hidden")])).toEqual([["false", true], ["false", true], ["false", true]]);
    // Its name, as its maker's: what a person looks for.
    expect([CLAUDE, CODEX, GROK].map((cli) => said(head(host, cli.id).querySelector("span.text-lg")))).toEqual(["Anthropic: Claude Code", "OpenAI: Codex", "xAI: Grok Build"]);
    // Each a heading still, as each CLI's card had one: found by whoever moves through a page by its headings.
    expect([...host.querySelectorAll('[data-cli-row] [role="heading"][aria-level="2"]')].map(said)).toEqual(["Anthropic: Claude Code", "OpenAI: Codex", "xAI: Grok Build"]);
    head(host, "claude-code").click();
    await eventually(() => openRows(host).join() === "claude-code", 2_000, "Claude Code open");
    expect([head(host, "claude-code").getAttribute("aria-expanded"), inside(host, "claude-code").hasAttribute("hidden")]).toEqual(["true", false]);
    expect(head(host, "claude-code").getAttribute("aria-controls")).toBe(inside(host, "claude-code").id);
    head(host, "grok").click();
    await eventually(() => openRows(host).join() === "grok", 2_000, "Grok Build open, alone");
    expect(inside(host, "claude-code").hasAttribute("hidden")).toBe(true);
    head(host, "grok").click();
    await eventually(() => openRows(host).length === 0, 2_000, "all closed again");
    // And whoever keeps the address is told each time.
    expect(daemon.opened).toEqual(["claude-code", "grok", null]);
  });

  test("the CLI a link is about is the one open when the list is drawn", async () => {
    const { host, daemon } = await mount([CLAUDE, CODEX, GROK], { open: "codex" });
    expect(openRows(host)).toEqual(["codex"]);
    expect(inside(host, "codex").hasAttribute("hidden")).toBe(false);
    // Nothing was pressed: the address is not written to.
    expect(daemon.opened).toEqual([]);
  });
});

describe("an account signed in whose agent's last message was refused", () => {
  test("says so under the account, by the agent's name and in the CLI's words; an agent with none says nothing", async () => {
    const WALL = "Codex refused the message: switch the account to its other mode to use it here.";
    const refused: CliAccountsView = { ...CODEX, accounts: [{ name: "work", signedIn: true, agents: [{ id: "kuro", name: "Kuro", signedIn: true, refused: WALL }, { id: "nix", name: "Nix", signedIn: true }] }] };
    const { host } = await mount([CLAUDE, refused], { open: "codex" });
    const lines = [...inside(host, "codex").querySelectorAll("[data-agent-refused]")];
    expect(lines.map((line) => [line.getAttribute("data-agent-refused"), said(line)])).toEqual([["kuro", `Kuro's last message was not answered. ${WALL}`]]);
  });
});

describe("what a closed row says at a glance", () => {
  test("its version or that it is not set up, its accounts, an update out, and the label of one not yet tried", async () => {
    const { host } = await mount([CLAUDE, CODEX, GROK]);
    // Signed in or not is said for the accounts together; "up to date" is a thing to read inside, not to act on.
    expect(glance(host, "claude-code")).toEqual(["1 of 2 not signed in", "2.1.331"]);
    // No version of its own read: installed, never its connector's number, which is not the CLI's.
    expect(glance(host, "codex")).toEqual(["update out", "2 accounts signed in", "installed"]);
    expect(glance(host, "grok")).toEqual(["Not set up"]);
    expect(said(head(host, "grok").querySelector("[data-cli-experimental]"))).toBe("Experimental");
    expect(head(host, "codex").querySelector("[data-cli-experimental]") === null).toBe(true);
  });

  test("open, a row says none of it again: it is all just under its name", async () => {
    const { host } = await mount([CLAUDE, CODEX], { open: "codex" });
    expect(row(host, "codex").querySelector("[data-cli-glance]") === null).toBe(true);
    expect(glance(host, "claude-code")).toEqual(["1 of 2 not signed in", "2.1.331"]);
  });

  test("a job that runs, or one that did not finish, is said first", async () => {
    const { host } = await mount([CLAUDE, GROK], { jobs: { "claude-code": [job({ phase: "waiting" })], grok: [job({ cli: "grok", action: "install", phase: "failed", plain: "The install did not finish. Nothing was set up for the agents.", todo: "Try again.", problem: "exit 1" })] } });
    await eventually(() => glance(host, "claude-code")[0] === "Updating" && glance(host, "grok")[0] === "The install did not finish", 3_000, "the jobs on their rows");
    expect(glance(host, "grok")).toEqual(["The install did not finish", "Not set up"]);
  });

  test("the accounts in a few words: one, several, none signed in, and an account whose agents each signed in on their own", async () => {
    const { accountsGlance } = await import("@/modules/models/components/CodingClis");
    const account = (signedIn: boolean, agents: boolean[] = []) => ({ name: "a", signedIn, agents: agents.map((ok, at) => ({ id: `a${at}`, name: `A${at}`, signedIn: ok })) });
    expect(accountsGlance([])).toBeNull();
    expect(accountsGlance([account(true)])).toEqual({ words: "1 account signed in", out: false });
    expect(accountsGlance([account(true), account(true)])).toEqual({ words: "2 accounts signed in", out: false });
    expect(accountsGlance([account(false)])).toEqual({ words: "Not signed in", out: true });
    expect(accountsGlance([account(false), account(false)])).toEqual({ words: "2 of 2 not signed in", out: true });
    expect(accountsGlance([account(true), account(false), account(true)])).toEqual({ words: "1 of 3 not signed in", out: true });
    // Its agents answer on sign-ins of their own, from before accounts were shared: nothing to sign in for them to answer.
    expect(accountsGlance([account(false, [true, true])])).toEqual({ words: "1 account signed in", out: false });
    // One of them cannot answer: that account is not signed in.
    expect(accountsGlance([account(false, [true, false])])).toEqual({ words: "Not signed in", out: true });
  });
});

describe("what is inside a closed row", () => {
  test("a sign-in started there goes on while its row is closed, the row says so, and it is found as it was", async () => {
    const { host, daemon } = await mount([CLAUDE, CODEX], { open: "claude-code" });
    const spare = [...inside(host, "claude-code").querySelectorAll("li")].find((line) => said(line).startsWith("spare"))!;
    button(spare, "Sign in")!.click();
    await eventually(() => said(inside(host, "claude-code")).includes("https://claude.example.test/x"), 3_000, "the sign-in's link");
    expect(daemon.posted).toEqual(["/api/control/cli-accounts/claude-code/spare/login {}"]);
    head(host, "claude-code").click();
    await eventually(() => openRows(host).length === 0, 2_000, "closed");
    expect(glance(host, "claude-code")[0]).toBe("Signing in");
    // Still asked how it goes, with nobody looking at it.
    const asked = daemon.reads["/api/control/cli-accounts/claude-code/spare/login"] ?? 0;
    await eventually(() => (daemon.reads["/api/control/cli-accounts/claude-code/spare/login"] ?? 0) > asked, 5_000, "the sign-in asked again while closed");
    head(host, "claude-code").click();
    await eventually(() => openRows(host).join() === "claude-code", 2_000, "open again");
    expect(said(inside(host, "claude-code"))).toContain("https://claude.example.test/x");
  });
});

describe("one Details a CLI", () => {
  test("an update that went well: its line names the version, and what the installer printed is in the one Details, closed", async () => {
    const done = job({ phase: "done", to: "0.113.0", version: "0.113.0", output: ["changed 4 packages in 12s"], lines: 1 });
    const { host } = await mount([CLAUDE], { open: "claude-code", jobs: { "claude-code": [done] } });
    await eventually(() => said(inside(host, "claude-code")).includes("Updated to Claude Code 2.1.331."), 3_000, "how it went");
    expect(details(host, "claude-code").length).toBe(1);
    const one = details(host, "claude-code")[0]!;
    expect(one.hasAttribute("open")).toBe(false);
    expect([said(one.querySelector("[data-cli-job-log] p")), said(one.querySelector("[data-cli-job-log] pre"))]).toEqual(["From the update:", "changed 4 packages in 12s"]);
    // And its version numbers, as before: one place for what whoever runs the server reads.
    expect(said(one)).toContain("@agentclientprotocol/claude-agent-acp 0.113.0");
  });

  test("a job that failed opens it by itself: the sentence above points there", async () => {
    const failed = job({ phase: "failed", plain: "The update did not finish. Claude Code's agents go on with the version they had.", todo: "Try again.", problem: "installing @agentclientprotocol/claude-agent-acp@0.114.0 did not finish (exit 1)", output: ["npm ERR! network"], lines: 1 });
    const { host } = await mount([CLAUDE], { open: "claude-code", jobs: { "claude-code": [failed] } });
    await eventually(() => said(inside(host, "claude-code")).includes("The update did not finish."), 3_000, "the failure");
    expect(details(host, "claude-code").length).toBe(1);
    expect(details(host, "claude-code")[0]!.hasAttribute("open")).toBe(true);
    expect([...details(host, "claude-code")[0]!.querySelectorAll("[data-cli-job-log] > *")].map(said)).toEqual(["From the update:", "installing @agentclientprotocol/claude-agent-acp@0.114.0 did not finish (exit 1)", "npm ERR! network"]);
  });

  test("an install that failed, on a CLI that is not set up: its one Details opens too, the install command and the installer's lines in it", async () => {
    const failed = job({ cli: "grok", action: "install", phase: "failed", plain: "The install did not finish. Nothing was set up for the agents.", todo: "Try again.", problem: "Grok Build's installer did not finish (exit 1)", output: ["curl: (6) could not resolve host"], lines: 1 });
    const { host } = await mount([GROK], { open: "grok", jobs: { grok: [failed] } });
    await eventually(() => said(inside(host, "grok")).includes("The install did not finish."), 3_000, "the failure");
    expect(details(host, "grok").length).toBe(1);
    expect(details(host, "grok")[0]!.hasAttribute("open")).toBe(true);
    expect([...details(host, "grok")[0]!.children].slice(1).flatMap((part) => [...part.children]).map(said)).toEqual(["nouride agents install grok", "From the install:Grok Build's installer did not finish (exit 1)curl: (6) could not resolve host"]);
    // With no job, it is closed as before.
    const quiet = await mount([GROK], { open: "grok" });
    expect(details(quiet.host, "grok")[0]!.hasAttribute("open")).toBe(false);
  });

  test("a CLI with nothing to put in one draws none", async () => {
    const bare: CliAccountsView = { id: "mine", name: "Mine", installed: true, install: "make install", shared: false, canLogin: false, accounts: [] };
    const { host } = await mount([bare], { open: "mine" });
    expect(details(host, "mine").length).toBe(0);
  });
});

describe("the uninstall", () => {
  test("for an admin, where Nouride installed the CLI that is there: not one installed some other way, not one that is not set up, and never for an operator", async () => {
    const { host } = await mount([CLAUDE, CODEX, GROK]);
    await eventually(() => button(inside(host, "claude-code"), "Uninstall") !== undefined, 3_000, "Uninstall");
    expect([CLAUDE, CODEX, GROK].map((cli) => button(inside(host, cli.id), "Uninstall") !== undefined)).toEqual([true, false, false]);
    const operator = await mount([CLAUDE], { role: "operator" });
    await eventually(() => said(inside(operator.host, "claude-code")).includes("up to date"), 3_000, "the standing");
    expect(button(inside(operator.host, "claude-code"), "Uninstall") === undefined).toBe(true);
  });

  test("asks once, naming the agents that stop answering and that the accounts are kept; Cancel starts nothing, Uninstall starts it and the buttons are held", async () => {
    const { host, daemon } = await mount([{ ...CLAUDE, standing: { standing: "update", offer: "0.114.0", brings: "2.1.340" } }], { open: "claude-code", started: job({ action: "uninstall", phase: "removing" }) });
    await eventually(() => button(inside(host, "claude-code"), "Uninstall") !== undefined, 3_000, "Uninstall");
    button(inside(host, "claude-code"), "Uninstall")!.click();
    await eventually(() => said(host.querySelector("dialog")).includes("Uninstall Claude Code?"), 3_000, "the question");
    expect(said(host.querySelector("dialog"))).toContain("Nix and Nox answer with Claude Code and will not answer until it is installed again. If one is in the middle of something, that is finished first. Its accounts are kept as they are, sign-ins included, for when you install it again.");
    button(host, "Cancel")!.click();
    await eventually(() => host.querySelector("dialog[open]") === null, 3_000, "the question gone");
    expect(daemon.posted).toEqual([]);
    button(inside(host, "claude-code"), "Uninstall")!.click();
    await eventually(() => host.querySelector("dialog[open]") !== null, 3_000, "the question again");
    button(host.querySelector("dialog")!, "Uninstall")!.click();
    await eventually(() => daemon.posted.length === 1, 3_000, "the uninstall started");
    expect(daemon.posted).toEqual(["/api/control/external-clis/claude-code/uninstall {}"]);
    await eventually(() => said(inside(host, "claude-code")).includes("Removing Claude Code from this server."), 3_000, "the step");
    expect([button(inside(host, "claude-code"), "Uninstall")!.disabled, button(inside(host, "claude-code"), "Update to 2.1.340")!.disabled]).toEqual([true, true]);
  });

  test("when it ends the card says so, and offers the install", async () => {
    const gone: CliAccountsView = { ...CLAUDE, installed: false, uninstalls: undefined as never, parts: undefined as never, standing: undefined as never };
    const { host } = await mount([gone], { open: "claude-code", jobs: { "claude-code": [job({ action: "uninstall", phase: "done", output: ["removed 12 packages"], lines: 1 })] } });
    await eventually(() => said(inside(host, "claude-code")).includes("Claude Code is uninstalled."), 3_000, "the end");
    expect(button(inside(host, "claude-code"), "Install") !== undefined).toBe(true);
    expect(details(host, "claude-code").length).toBe(1);
    expect([...details(host, "claude-code")[0]!.querySelectorAll("[data-cli-job-log] > *")].map(said)).toEqual(["From the uninstall:", "removed 12 packages"]);
    // Its accounts are still listed, as they were.
    expect(said(inside(host, "claude-code"))).toContain("team");
  });

  test("the question's words: one agent, none with accounts, none with no account", async () => {
    const { uninstallQuestion } = await import("@/commons/components/agents/CliJob");
    // One agent is "it", not "one of them"; and the accounts are kept as they are, which may be not signed in.
    expect(uninstallQuestion("Codex", { agents: ["Kuro"], accounts: true })).toBe("Kuro answers with Codex and will not answer until it is installed again. If it is in the middle of something, that is finished first. Its accounts are kept as they are, sign-ins included, for when you install it again.");
    expect(uninstallQuestion("Codex", { agents: [], accounts: true })).toBe("Codex is removed from this server. Its accounts are kept as they are, sign-ins included, for when you install it again.");
    expect(uninstallQuestion("Codex", { agents: [], accounts: false })).toBe("Codex is removed from this server. You can install it again from here.");
    expect(uninstallQuestion("Codex", { agents: ["Kuro", "Nix", "Nox"], accounts: false })).toStartWith("Kuro, Nix, and Nox answer with Codex");
  });

  test("an install over accounts that were kept does not ask for a sign-in", async () => {
    const back: CliAccountsView = { ...CLAUDE, installed: false, uninstalls: undefined as never, parts: undefined as never, standing: undefined as never };
    const { host } = await mount([back], { open: "claude-code", jobs: { "claude-code": [job({ action: "install", phase: "done", version: "0.113.0" })] } });
    await eventually(() => said(inside(host, "claude-code")).includes("Claude Code is installed. Its accounts are signed in as before."), 3_000, "the end");
    expect(said(inside(host, "claude-code"))).not.toContain("Sign in to it to use it.");
  });
});

describe("Ask Nouva about coding CLIs", () => {
  test("in the explanation above the list, for whoever may write", async () => {
    const { host } = await mount([CLAUDE]);
    await eventually(() => button(host, "Ask Nouva about coding CLIs") !== undefined, 3_000, "the ask");
    expect(button(host, "Ask Nouva about coding CLIs")!.closest(".alert") !== null).toBe(true);
    const viewer = await mount([CLAUDE], { role: "viewer" });
    expect(button(viewer.host, "Ask Nouva about coding CLIs") === undefined).toBe(true);
  });
});

describe("a sign-in that is still being checked", () => {
  // Each agent signs in by itself on this CLI: whether the account answers is what its agents' CLIs say.
  const codex = (agents: CliAccountsView["accounts"][number]["agents"]): CliAccountsView => ({ ...CODEX, accounts: [{ name: "work", signedIn: false, agents }] });
  const asking = [
    // Never asked yet: no answer to show.
    { id: "coder", name: "Coder", signedIn: null, checking: true as const },
    // Found signed in an hour ago, and asked again now.
    { id: "nox", name: "Nox", signedIn: true, checkedAt: Date.now() - 3_600_000, checking: true as const },
  ];
  const chips = (host: HTMLElement) => [...inside(host, "codex").querySelectorAll("[data-agent-sign-in]")].map((chip) => ({
    // The agent's name, and beside it whether its CLI is asked again now.
    says: [...chip.querySelectorAll(":scope > span:not([aria-label])")].map(said).join(" "),
    stands: chip.getAttribute("data-agent-sign-in"),
    icon: chip.querySelector("[aria-label]")?.getAttribute("aria-label"),
    title: chip.getAttribute("title"),
  }));

  test("is said as being checked, not as signed out: on the closed row, on the account and on each agent", async () => {
    const { host } = await mount([codex(asking)]);
    // Closed: no "Not signed in" for an account nothing has been found of yet.
    expect(glance(host, "codex")).toContain("Checking the sign-in");
    expect(glance(host, "codex")).not.toContain("Not signed in");
    head(host, "codex").click();
    await eventually(() => openRows(host).includes("codex"), 2_000, "the row open");
    expect(said(inside(host, "codex").querySelector("[data-account-asking]"))).toBe("Checking the sign-in…");
    expect(said(inside(host, "codex"))).not.toContain("Not signed in");
    expect(chips(host)).toEqual([
      { says: "Coder", stands: "asking", icon: "checking", title: "Not checked yet, checking now" },
      // What was found before is kept while its CLI is asked again.
      { says: "Nox checking…", stands: "answers", icon: "answers", title: "Checked 1 h ago, checking now" },
    ]);
  });

  test("is asked for again by the page until the answer lands, and no more after it", async () => {
    let landed = false;
    const settled = [{ id: "coder", name: "Coder", signedIn: false, checkedAt: Date.now() }, { id: "nox", name: "Nox", signedIn: true, checkedAt: Date.now() }];
    const { host, daemon, askedAgainIn } = await mount(() => [codex(landed ? settled : asking)]);
    head(host, "codex").click();
    await eventually(() => chips(host).length === 2, 2_000, "the agents drawn");
    const reads = () => daemon.reads["/api/control/cli-accounts"] ?? 0;
    const first = reads();
    expect(askedAgainIn()).toBe(2_000);
    // Nobody reloads: the page asks again by itself while a row says it is being checked.
    await eventually(() => reads() > first, 6_000, "the list asked again");
    landed = true;
    await eventually(() => chips(host).every((chip) => chip.stands !== "asking") && !said(inside(host, "codex")).includes("checking…"), 6_000, "the answers on their rows");
    expect(chips(host).map((chip) => [chip.says, chip.stands, chip.icon])).toEqual([["Coder", "cannot", "cannot answer"], ["Nox", "answers", "answers"]]);
    // One of them cannot answer: now the account says so.
    expect(said(inside(host, "codex"))).toContain("Not signed in");
    // Nothing is being checked: the page will not ask again by itself.
    expect(askedAgainIn()).toBe(false);
  }, 20_000);

  test("an account signed in here says so at once, whatever its agents' own checks are doing", async () => {
    const shared: CliAccountsView = { ...CLAUDE, accounts: [{ name: "team", signedIn: true, agents: asking }] };
    const { host } = await mount([shared]);
    expect(glance(host, "claude-code")).toContain("1 account signed in");
  });
});

describe("removing an account", () => {
  test("one an agent only moves on to has no trash, and says who does", async () => {
    const { host } = await mount([{ ...CLAUDE, accounts: [{ name: "work", signedIn: true, agents: [], next: [{ id: "nix", name: "Nix" }] }] }], { open: "claude-code" });
    await eventually(() => said(inside(host, "claude-code")).includes("Nix moves on to it at a limit."), 2_000, "who moves on to it");
    expect(said(inside(host, "claude-code"))).not.toContain("No agent uses it yet");
    expect(inside(host, "claude-code").querySelector('[aria-label="Remove the account work"]')).toBeNull();
  });

  test("the trash asks first, and only Remove deletes the sign-in", async () => {
    const { host, daemon } = await mount([CLAUDE], { open: "claude-code" });
    const trash = () => inside(host, "claude-code").querySelector('[aria-label="Remove the account spare"]') as HTMLButtonElement;
    const gone = "/api/control/cli-accounts/claude-code/spare";
    trash().click();
    const question = () => [...host.querySelectorAll("dialog")].find((one) => said(one).includes("Remove the account spare?"));
    await eventually(() => question() !== undefined, 2_000, "the question");
    expect(daemon.reads[gone]).toBeUndefined();
    button(question()!, "Remove")!.click();
    await eventually(() => daemon.reads[gone] === 1, 2_000, "removed");
  });
});
