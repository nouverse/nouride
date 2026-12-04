/**
 * Coding CLIs on the Models page (0.8.1): each CLI with its accounts and the agents on each — green answers, amber needs
 * a sign-in, with the button beside it: on a shared account for a CLI that signs in once (Claude Code), on each agent's
 * Brain tab for one that does not. And a line saying the agent runs inside the CLI itself, signed in with its own sign-in,
 * so people can trust it is not a token swap.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { CliAccountsView } from "@nouride/wire";
import { floatingChatAsked } from "./floating-chat-harness.ts";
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

const CLIS: CliAccountsView[] = [
  { id: "claude-code", name: "Claude Code", maker: "Anthropic", installed: true, version: "0.95.0", install: "npm i -g", shared: true, canLogin: true, accounts: [{ name: "team", signedIn: false, agents: [{ id: "nix", name: "Nix", signedIn: false }, { id: "nox", name: "Nox", signedIn: false }] }] },
  { id: "codex", name: "Codex", installed: true, version: "0.9.1", install: "npm i -g codex-acp", shared: false, canLogin: true, accounts: [{ name: "work", signedIn: false, agents: [{ id: "coder", name: "Coder", signedIn: false }] }] },
  { id: "gemini", name: "Gemini CLI", installed: false, install: "npm i -g gemini-acp", shared: false, canLogin: true, accounts: [] },
  { id: "mine", name: "Mine", installed: false, install: "download mine-acp from mine.example.test onto the PATH", shared: false, canLogin: false, accounts: [] },
];

const NOW = Date.now();
/** The team account's use: its 5-hour window, and Codex-like a limit with two windows. */
const TEAM_USE = {
  use: {
    limits: [
      { id: "five_hour", label: "5-hour", windows: [{ usedPercent: 44.4, minutes: 300, resetsAt: NOW + 2 * 3_600_000 + 60_000 }] },
      { id: "plan", label: "Plan", windows: [{ usedPercent: 95, minutes: 300, resetsAt: null }, { usedPercent: 12, minutes: 10_080, resetsAt: null }] },
    ],
    creditsLeft: false,
  },
  at: NOW - 3 * 60_000,
};

/** Coder's own sign-in on Codex: its CLI said it while it worked. */
const CODER_USE = { limits: [{ id: "codex", label: "Codex", windows: [{ usedPercent: 10, minutes: 300, resetsAt: null }] }] };

function serve(clis: CliAccountsView[] = CLIS): { posted: string[] } {
  const posted: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if (init?.method === "POST") {
      posted.push(`${path} ${String(init.body ?? "")}`);
      return json({ ok: true, login: { running: true, output: "Open https://claude.example.test/x\n", links: ["https://claude.example.test/x"], exitCode: null, signedIn: false } });
    }
    if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role: "admin" });
    if (path === "/api/control/cli-accounts") return json({ clis });
    if (path === "/api/control/cli-accounts/claude-code/team/use") return json(TEAM_USE);
    if (path === "/api/control/cli-accounts/codex/work/use") return json({ use: null, at: null, agents: [{ id: "coder", use: CODER_USE, at: NOW - 60_000, said: true }, { id: "ghost", use: null, at: null }] });
    if (path.endsWith("/use")) return json({ use: null, at: null });
    if (path === "/api/control/status") return json({ orchestrator: "nouva", agents: [{ id: "nouva", displayName: "Nouva" }], gateways: [] });
    if (path.endsWith("/login")) return json({ login: { running: true, output: "Open https://claude.example.test/x\n", links: ["https://claude.example.test/x"], exitCode: null, signedIn: false } });
    return json({ error: "not found" }, 404);
  }) as typeof fetch;
  return { posted };
}

async function mount(): Promise<{ host: HTMLElement; unmount: () => void }> {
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
  const reactRoot = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  reactRoot.render(React.createElement(QueryClientProvider, { client }, React.createElement(RouterProvider, { router } as never)));
  await eventually(() => (host.textContent ?? "").includes("Mine"), 3_000, "the CLIs");
  return { host, unmount: () => (reactRoot.unmount(), host.remove(), client.clear()) };
}

const button = (host: HTMLElement, text: string) => [...host.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === text) as HTMLButtonElement | undefined;
/** The buttons that ask the orchestrator to set a CLI up. */
const asks = (host: HTMLElement) => [...host.querySelectorAll("button")].filter((button) => button.textContent?.trim() === "Ask Nouva to set it up");

/** The text outside every "Details" section: what a person reads without opening anything. */
const plainText = (host: HTMLElement) => {
  const copy = host.cloneNode(true) as HTMLElement;
  for (const details of copy.querySelectorAll("details")) details.remove();
  return copy.textContent ?? "";
};

describe("Coding CLIs on the Models page", () => {
  test("each account says how much of its plan is used, as its maker last said, or that it is not known", async () => {
    serve();
    const { host, unmount } = await mount();
    try {
      await eventually(() => host.querySelectorAll("[data-account-use]").length === 3, 2_000, "each account's use");
      const [team, coder, ghost] = [...host.querySelectorAll("[data-account-use]")];
      const lines = [...team!.querySelectorAll("li")].map((line) => line.textContent?.replace(/\s+/g, " ").trim());
      expect(lines).toEqual(["5-hour44% used, starts again in 2 h", "Plan, 5 hours95% used", "Plan, weekly12% used", "No credits left beyond these limits.", "Read 3 min ago."]);
      expect([...team!.querySelectorAll("progress")].map((bar) => [bar.getAttribute("value"), bar.className.includes("progress-warning")])).toEqual([
        ["44.4", false],
        ["95", true],
        ["12", false],
      ]);
      // Codex signs in once per agent: each agent's own sign-in, under its name, said as its CLI's word where it was.
      const each = host.querySelector("[data-account-use-each]")!;
      expect([...each.querySelectorAll(":scope > div > p:first-child")].map((name) => name.textContent)).toEqual(["Coder's own sign-in", "ghost's own sign-in"]);
      expect(ghost!.textContent).toBe("How much of its plan is used is not known.");
      expect([...coder!.querySelectorAll("li")].map((line) => line.textContent?.replace(/\s+/g, " ").trim())).toEqual(["Codex10% used", "Said while an agent worked on it, 1 min ago."]);
    } finally {
      unmount();
    }
  });

  test("a CLI not yet tried on a real account says so on its row, the label beside its name and the sentence inside, and only there", async () => {
    serve([...CLIS, { id: "grok", name: "Grok Build", maker: "xAI", experimental: true, installed: true, install: "curl x.example.test | bash", shared: false, canLogin: true, accounts: [] }]);
    const { host, unmount } = await mount();
    try {
      await eventually(() => (host.textContent ?? "").includes("Grok Build"), 2_000, "the experimental CLI");
      const notes = [...host.querySelectorAll("[data-cli-experimental-note]")];
      expect(notes.map((note) => note.textContent?.replace(/\s+/g, " ").trim())).toEqual([
        "Grok Build has not yet been tried on a real account here. It may not answer, or answer only in part.",
      ]);
      // The label once, on the row's own line, read with the row closed: not again in the sentence under it.
      expect([...host.querySelectorAll("[data-cli-experimental]")].map((label) => label.closest("[data-cli-row]")?.getAttribute("data-cli-row"))).toEqual(["grok"]);
      expect(host.querySelector('[data-cli-row="grok"] > button [data-cli-experimental]')?.textContent?.trim()).toBe("Experimental");
    } finally {
      unmount();
    }
  });

  test("says the agent runs inside the CLI itself, signed in with its own sign-in — no token swap", async () => {
    serve();
    const { host, unmount } = await mount();
    try {
      // In plain words (0.8.19): what it means for the person, and that their login stays theirs.
      expect(plainText(host)).toContain("Some agents work inside Claude Code or Codex, signed in with your own account.");
      expect(plainText(host)).toContain("Nouride uses your subscription the way its maker allows: it never pretends to be the app or shares your login with another program.");
      // "Gemini CLI" is a product's own name; "coding CLI" is the page's word for them, under Details. The one place it
      // is said outside is the Ask button, which names the tab the person is on.
      expect([...host.querySelectorAll("button")].filter((button) => /coding CLI/i.test(button.textContent ?? "")).map((button) => button.textContent?.trim())).toEqual(["Ask Nouva about coding CLIs"]);
      expect(plainText(host).replace("Ask Nouva about coding CLIs", "")).not.toMatch(/ACP|adapter|registry|coding CLI/i);
      // The route, and where to check it (said to be the official ACP, with its links), under Details, closed.
      const details = [...host.querySelectorAll("details")].find((entry) => entry.textContent?.includes("Agent Client Protocol"))!;
      expect(details.querySelector("summary")?.textContent).toBe("Details");
      expect(details.open).toBe(false);
      expect(details.textContent).toContain("using the official adapters from the ACP registry. Zed and JetBrains use the same adapters, made with Anthropic and OpenAI.");
      expect([...host.querySelectorAll('a[target="_blank"]')].map((link) => link.getAttribute("href"))).toEqual([
        "https://agentclientprotocol.com",
        "https://agentclientprotocol.com/registry",
        "https://github.com/agentclientprotocol/claude-agent-acp",
        "https://github.com/agentclientprotocol/codex-acp",
      ]);
      // Installed, with no version: the scan reads the ACP adapter's (claude-agent-acp 0.95.0), not Claude Code's 2.x.
      expect(host.textContent).not.toContain("0.95.0");
      expect(host.textContent).not.toContain("0.9.1");
      expect(host.querySelectorAll(".badge").length).toBeGreaterThan(0);
      // Each installed one says so twice over, never at once: on its closed row, and inside it once it is open.
      const said = (within: string) => [...host.querySelectorAll(`${within} .badge`)].filter((badge) => badge.textContent === "installed").length;
      expect({ onTheRows: said("[data-cli-row] > button"), inside: said("[data-cli-row] > div") }).toEqual({ onTheRows: 2, inside: 2 });
    } finally {
      unmount();
    }
  });

  test("every account is signed in on its row, for all its agents, whatever its CLI keeps its sign-in in", async () => {
    const { posted } = serve();
    const { host, unmount } = await mount();
    try {
      expect(host.textContent).toContain("Each account is signed in once, here, and every agent on it answers with it.");
      expect(host.textContent).toContain("its agents share its limits");
      // Codex's account too, which named a sign-in nowhere and sent each agent to its own Brain tab.
      expect(host.textContent).not.toContain("on its own Brain tab");
      expect(host.textContent).not.toContain("One sign-in per agent");
      expect(host.querySelector('a[href$="/agents/coder/cli"]')).toBeNull();
      await eventually(() => [...host.querySelectorAll("button")].filter((one) => one.textContent?.trim() === "Sign in").length === 2, 2_000, "a Sign in on each account");
      // A missing CLI a package manager installs: one plain line, and the orchestrator asked to set it up in a message
      // the person sends; the command under Details, for whoever runs the server (0.8.19).
      expect(plainText(host)).toContain("Gemini CLI is not set up on this server yet.");
      await eventually(() => asks(host).length === 1, 2_000, "the button naming the orchestrator");
      // Pressed, it opens the chat over the page on the orchestrator, with the request for its box.
      asks(host)[0]!.click();
      expect(await floatingChatAsked()).toEqual({
        open: true,
        agent: "nouva",
        draft: "Please install Gemini CLI on this server, with what Nouride needs to use it as an agent (its ACP adapter), and tell me when it is ready to sign in.",
      });
      const command = [...host.querySelectorAll("details")].find((entry) => entry.textContent?.includes("npm i -g gemini-acp"))!;
      expect(command.querySelector("summary")?.textContent).toBe("Details");
      expect(plainText(host)).not.toContain("npm i -g");
      // One a package manager does not install: who can set it up, and its command under Details; no button for it.
      expect(plainText(host)).toContain("Mine is not set up on this server yet.Whoever runs this server needs to set this up.");
      expect(plainText(host)).not.toContain("download mine-acp");
      expect([...host.querySelectorAll("details")].some((entry) => entry.textContent?.includes("download mine-acp from mine.example.test onto the PATH"))).toBe(true);
      // Who makes it, beside its name (0.8.1).
      expect(host.textContent).toContain("Anthropic: Claude Code");
      await eventually(() => !button(host, "Sign in")?.disabled, 2_000, "the account's Sign in, once the admin is known");
      button(host, "Sign in")!.click();
      await eventually(() => (host.textContent ?? "").includes("Signing in the account team"), 3_000, "the account's sign-in");
      expect(posted).toEqual(["/api/control/cli-accounts/claude-code/team/login {}"]);
      expect(host.querySelector('a[href="https://claude.example.test/x"]')?.textContent?.trim()).toBe("Open the sign-in page");
    } finally {
      unmount();
    }
  });

  test("an account whose agents signed in on their own says so, not that it is signed out", async () => {
    const answering = structuredClone(CLIS);
    answering[0]!.accounts[0]!.agents = answering[0]!.accounts[0]!.agents.map((agent) => ({ ...agent, signedIn: true }));
    // Codex's too: its agent signed in on its Brain tab, as every Codex agent had to before its account could be.
    answering[1]!.accounts[0]!.agents = answering[1]!.accounts[0]!.agents.map((agent) => ({ ...agent, signedIn: true }));
    serve();
    const fetchWith = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => (new URL(String(input), "http://localhost").pathname === "/api/control/cli-accounts" ? json({ clis: answering }) : fetchWith(input, init))) as typeof fetch;
    const { host, unmount } = await mount();
    try {
      expect(host.textContent).toContain("Each agent signed in on its own. Sign in here once to share one sign-in");
      expect(host.textContent).not.toContain("Not signed in");
    } finally {
      unmount();
    }
  });

  test("a CLI whose own sandbox this server refuses says so inside its card, in plain words, with the presets it fails on and the way out", async () => {
    // On Ubuntu 24.04 an agent on Codex set to "Ask when risky" failed every command, and nothing on its page said why.
    const said = "unshare: write failed /proc/self/uid_map: Operation not permitted";
    serve(CLIS.map((cli) => (cli.id === "codex" ? { ...cli, sandboxRefused: { presets: ["risky", "all"], said } } : cli)));
    const { host, unmount } = await mount();
    try {
      const notes = [...host.querySelectorAll("[data-sandbox-refused]")];
      expect(notes.map((note) => [note.closest("[data-cli-row]")?.getAttribute("data-cli-row"), note.getAttribute("data-sandbox-refused")])).toEqual([["codex", said]]);
      expect(notes[0]!.textContent?.replace(/\s+/g, " ").trim()).toBe(
        'This server does not let Codex start its own sandbox. An agent on Codex set to "Ask when risky" or "Ask for everything" cannot run a command. Set it to "Free in its folder" on its Brain tab, or ask whoever runs the server to allow it.',
      );
      // The kernel's words are for `nouride doctor`, not the card's reader.
      expect(plainText(host)).not.toContain("uid_map");
    } finally {
      unmount();
    }
  });

  test("a sandbox one of its own modes runs says the agent runs without it, and which limit refuses it", async () => {
    // Antigravity's `auto`: under the box's unit each command failed once at its own start, on "Free in its folder".
    const said = "unshare: unshare failed: Operation not permitted";
    const shown = async (by?: "service") => {
      serve(CLIS.map((cli) => (cli.id === "codex" ? { ...cli, name: "Antigravity", sandboxRefused: { presets: ["folder" as const], said, needs: "namespace" as const, ...(by ? { by } : {}) } } : cli)));
      const { host, unmount } = await mount();
      try {
        return host.querySelector("[data-sandbox-refused]")?.textContent?.replace(/\s+/g, " ").trim();
      } finally {
        unmount();
      }
    };
    const without = `This server does not let Antigravity start its own sandbox. An agent on Antigravity set to "Free in its folder" runs its commands in a mode without that sandbox, and its preset still decides each one.`;
    expect(await shown("service")).toBe(`${without} The limit is Nouride's own service (RestrictNamespaces=true), not the server: nothing needs changing.`);
    expect(await shown()).toBe(`${without} For its sandbox, ask whoever runs the server to allow user namespaces (on Proxmox or LXD: nesting).`);
  });
});
