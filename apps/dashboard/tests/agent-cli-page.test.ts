/**
 * An external agent's Brain tab (0.8.1), rendered against a stand-in for its routes. Its profiles are listed with whether
 * each is signed in and which one it answers with; one not signed in says the agent cannot answer; a profile is used,
 * signed in, or added and signed in from here. A sign-in shows its steps, its link and its terminal, and what the person
 * types is sent to it as a line — by an admin; a viewer is shown it and cannot type into it. One that signed in says so
 * and folds away. On the live box the tab showed a lone "Sign in" whatever the state, a "Profile" field nobody could
 * read, and a model field with nothing in it.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { AgentCli, CliProfile } from "@nouride/wire";
import { eventually } from "./wait.ts";
import { dropdown } from "./mount-harness.ts";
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

const MODELS = [{ value: "gpt-5.5-codex" }, { value: "gpt-5.5-mini", name: "GPT-5.5 mini" }];

const CLI: AgentCli = {
  cli: "codex",
  profile: "work",
  permissions: "risky",
  model: null,
  smallModel: null,
  highModel: null,
  models: [],
  effort: null,
  efforts: [],
  effortChoices: ["low", "medium", "high", "xhigh", "max"],
  effortDefault: null,
  unavailable: "Codex is not signed in — sign in on the agent's Brain tab",
  login: { running: true, output: "Open https://auth.example.test/device and enter the code\n", links: ["https://auth.example.test/device"], exitCode: null, signedIn: false, profile: "work" },
};

const NOT_SIGNED_IN: CliProfile[] = [{ name: "work", inUse: true, signedIn: false, reason: "Codex is not signed in — sign in on the agent's Brain tab" }];
const SIGNED_IN: CliProfile[] = [
  { name: "work", inUse: true, signedIn: true, reason: null },
  { name: "home", inUse: false, signedIn: false, reason: "Codex is not signed in — sign in on the agent's Brain tab" },
];

/** Whether the scan says the agent's CLI is built in but not yet run on a real account. */
let experimental = false;

/** The agent's lighter and stronger models' efforts as its summary gives them; none unless a test says. */
let tierEfforts: Record<"small" | "high", { own: string | null; inherits: string | null; install: string | null }> | null = null;

/** `profiles`: the agent's accounts as the daemon answers them, or a function read at each ask, for an answer that changes. */
function serve(role: "admin" | "viewer", cli: AgentCli = CLI, profiles: CliProfile[] | (() => CliProfile[]) = NOT_SIGNED_IN, accounts?: unknown): { posted: { path: string; body: unknown }[]; asked: () => number } {
  const posted: { path: string; body: unknown }[] = [];
  let asked = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), "http://localhost").pathname;
    if (init?.method === "POST") {
      posted.push({ path, body: JSON.parse(String(init.body ?? "{}")) });
      return json({ login: cli.login, ok: true });
    }
    if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role });
    if (path === "/api/control/agents/coder/cli") return json(cli);
    if (path === "/api/control/cli-accounts" && accounts) return json(accounts);
    if (path === "/api/control/agents/coder/cli/profiles") return ((asked += 1), json({ profiles: typeof profiles === "function" ? profiles() : profiles, separate: true, models: MODELS }));
    if (path === "/api/control/status") {
      const tiers = tierEfforts ? { tiers: { small: { own: null, inherits: "", effort: tierEfforts.small }, high: { own: null, inherits: "", effort: tierEfforts.high } } } : {};
      return json({ agents: [{ id: "coder", displayName: "Coder", external: { cli: "codex", profile: "work", name: "Codex" }, ...tiers }], gateways: [] });
    }
    if (path === "/api/control/external-clis") return json({ room: { enough: true, bytes: 2 ** 31, needs: 2 ** 29 }, clis: [{ id: "codex", name: "Codex", command: "codex-acp", installed: true, version: "0.9.1", install: "npm i -g", login: true, ...(experimental ? { experimental: true } : {}) }] });
    return json({ error: "not found" }, 404);
  }) as typeof fetch;
  return { posted, asked: () => asked };
}

async function mount(): Promise<{ host: HTMLElement; unmount: () => void }> {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { RouterProvider, createRootRoute, createRoute, createRouter, createMemoryHistory, Outlet } = await import("@tanstack/react-router");
  const { ToastProvider } = await import("@/commons/components/ui/toast");
  const { default: AgentBrainPage } = await import("@/modules/agents/brain.page");
  // The tab links to the Models page and folds the model form in: a router and a toaster to hold them.
  const routes = createRootRoute({ component: () => React.createElement(Outlet) });
  const page = createRoute({ getParentRoute: () => routes, path: "/", component: () => React.createElement(ToastProvider, null, React.createElement(AgentBrainPage, { agentId: "coder" })) });
  const router = createRouter({ routeTree: routes.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.appendChild(host as never);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root.render(React.createElement(QueryClientProvider, { client }, React.createElement(RouterProvider, { router } as never)));
  await eventually(() => (host.textContent ?? "").includes("installed") && (host.textContent ?? "").includes("Codex answers Coder") && host.querySelector("li") !== null, 3_000, "the Brain tab with its accounts");
  // Not the version the scan read: it is the ACP adapter's (codex-acp), which read as Codex's own.
  expect(host.textContent).not.toContain("0.9.1");
  return {
    host,
    unmount: () => {
      root.unmount();
      host.remove();
      client.clear();
    },
  };
}

function type(input: HTMLInputElement, text: string): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, text);
  input.dispatchEvent(new (input.ownerDocument.defaultView as unknown as typeof globalThis).Event("input", { bubbles: true }));
}

const button = (host: HTMLElement, text: string) => [...host.querySelectorAll("button")].find((entry) => entry.textContent?.trim() === text) as HTMLButtonElement | undefined;

describe("an agent's coding CLI marked Experimental", () => {
  test("is said on its page, in the same words as on the Models page; a tried one says nothing of it", async () => {
    for (const marked of [false, true]) {
      experimental = marked;
      serve("admin");
      const { host, unmount } = await mount();
      try {
        const note = host.querySelector("[data-cli-experimental-note]");
        expect(note?.textContent?.replace(/\s+/g, " ").trim() ?? null).toBe(marked ? "Experimental Codex has not yet been tried on a real account here. It may not answer, or answer only in part." : null);
      } finally {
        unmount();
        experimental = false;
      }
    }
  });
});

describe("a message its coding CLI refused", () => {
  test("is said on its page, the CLI's words with what answered instead, and nothing while there is none", async () => {
    const WALL = "Codex refused the message: switch the account to its other mode to use it here.";
    for (const refused of [null, WALL]) {
      serve("admin", { ...CLI, refused, unavailable: null });
      const { host, unmount } = await mount();
      try {
        const said = host.querySelector("[data-cli-refused]")?.textContent?.replace(/\s+/g, " ").trim() ?? null;
        expect(said).toBe(refused ? `Codex did not answer Coder's last message, so Coder's own model answered it. ${WALL}` : null);
      } finally {
        unmount();
      }
    }
  });
});

describe("the accounts an agent goes on with when its account reaches its limit", () => {
  /** A CLI whose accounts are signed in once for every agent: two signed in, one not. */
  const SHARED = { clis: [{ id: "codex", name: "Codex", installed: true, install: "", shared: true, canLogin: true, accounts: [{ name: "work", signedIn: true, agents: [] }, { name: "spare", signedIn: true, agents: [] }, { name: "team", signedIn: false, agents: [] }] }] };
  const QUIET: AgentCli = { ...CLI, login: null, unavailable: null };
  const card = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-next-accounts]");

  test("picked from the signed-in accounts, in order, and saved as the one list with its first account first", async () => {
    const { posted } = serve("admin", QUIET, SIGNED_IN, SHARED);
    const { host, unmount } = await mount();
    try {
      await eventually(() => card(host) !== null, 3_000, "the accounts to go on with");
      expect(host.textContent).toContain("Coder starts on work.");
      expect(card(host)!.textContent).toContain("None yet: at its limit, Nouride's own model for Coder answers until the limit ends.");
      // Only an account that is signed in, and not the one it starts on, can be gone on with.
      const account = dropdown(card(host)!, "An account to go on with");
      expect(await account.open()).toEqual(["spare"]);
      await account.pick("spare");
      await eventually(() => button(card(host)!, "Add")?.disabled === false, 2_000, "the account picked");
      button(card(host)!, "Add")!.click();
      await eventually(() => (card(host)!.textContent ?? "").includes("1.spare"), 2_000, "the account listed");
      button(card(host)!, "Save")!.click();
      await eventually(() => posted.length > 0, 2_000, "the list saved");
      expect(posted[0]).toEqual({ path: "/api/control/agents/coder/cli", body: { profile: ["work", "spare"] } });
    } finally {
      unmount();
    }
  });

  test("the ones it has are listed in order, with where it is now; one taken off is saved as the name alone", async () => {
    const { posted } = serve("admin", { ...QUIET, accounts: ["work", "spare"], on: "spare" }, SIGNED_IN, SHARED);
    const { host, unmount } = await mount();
    try {
      await eventually(() => (card(host)?.textContent ?? "").includes("1.spare"), 3_000, "its accounts");
      expect(card(host)!.textContent).toContain("Coder is on spare now.");
      (card(host)!.querySelector('button[aria-label="Remove spare"]') as HTMLButtonElement).click();
      await eventually(() => button(card(host)!, "Save")?.disabled === false, 2_000, "the change");
      button(card(host)!, "Save")!.click();
      await eventually(() => posted.length > 0, 2_000, "the list saved");
      expect(posted[0]!.body).toEqual({ profile: ["work"] });
    } finally {
      unmount();
    }
  });

  describe("moving on before the limit", () => {
    const early = (host: HTMLElement) => card(host)?.querySelector<HTMLElement>("[data-move-early]") ?? null;
    const toggle = (host: HTMLElement) => early(host)!.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const percent = (host: HTMLElement) => early(host)!.querySelector('input[aria-label="Percent of a limit used"]') as HTMLInputElement | null;
    const TWO: AgentCli = { ...QUIET, accounts: ["work", "spare"], saysUse: true };

    test("off until switched on; on, it starts at 90% and is saved with the accounts", async () => {
      const { posted } = serve("admin", TWO, SIGNED_IN, SHARED);
      const { host, unmount } = await mount();
      try {
        await eventually(() => early(host) !== null, 3_000, "the switch");
        expect(toggle(host).checked).toBe(false);
        expect(percent(host)).toBeNull();
        expect(early(host)!.textContent).toContain("Off: Coder goes on with the next account only when a message is refused, and that message is sent again.");
        expect(button(card(host)!, "Save")!.disabled).toBe(true);
        toggle(host).click();
        await eventually(() => percent(host) !== null, 2_000, "the share");
        expect(percent(host)!.value).toBe("90");
        expect(early(host)!.textContent).toContain("Coder finishes the message it is answering, then goes on with the next account. Nothing is cut off or sent twice.");
        button(card(host)!, "Save")!.click();
        await eventually(() => posted.length > 0, 2_000, "saved");
        expect(posted[0]!.body).toEqual({ profile: ["work", "spare"], move_at: 90 });
      } finally {
        unmount();
      }
    });

    test("its own share is shown and changed; one that is no percent is not saved; switched off, it is taken out", async () => {
      const { posted } = serve("admin", { ...TWO, moveAt: 80 }, SIGNED_IN, SHARED);
      const { host, unmount } = await mount();
      try {
        await eventually(() => early(host) !== null && toggle(host).checked, 3_000, "the switch, on");
        expect(percent(host)!.value).toBe("80");
        // Nothing changed yet: nothing to save.
        expect(button(card(host)!, "Save")!.disabled).toBe(true);
        type(percent(host)!, "100");
        await eventually(() => (early(host)!.textContent ?? "").includes("Type a whole number from 1 to 99."), 2_000, "the figure refused");
        expect(button(card(host)!, "Save")!.disabled).toBe(true);
        type(percent(host)!, "85");
        await eventually(() => button(card(host)!, "Save")!.disabled === false, 2_000, "the figure taken");
        expect(early(host)!.textContent).not.toContain("Type a whole number");
        button(card(host)!, "Save")!.click();
        await eventually(() => posted.length === 1, 2_000, "saved");
        expect(posted[0]!.body).toEqual({ profile: ["work", "spare"], move_at: 85 });
        toggle(host).click();
        await eventually(() => percent(host) === null, 2_000, "switched off");
        button(card(host)!, "Save")!.click();
        await eventually(() => posted.length === 2, 2_000, "saved again");
        expect(posted[1]!.body).toEqual({ profile: ["work", "spare"], move_at: null });
      } finally {
        unmount();
      }
    });

    test("not offered where its CLI says nothing of an account's use, or while it has no account to go on with", async () => {
      for (const data of [{ ...TWO, saysUse: undefined }, { ...QUIET, saysUse: true }] as AgentCli[]) {
        serve("admin", data, SIGNED_IN, SHARED);
        const { host, unmount } = await mount();
        try {
          await eventually(() => card(host) !== null, 3_000, "the accounts to go on with");
          expect(early(host)).toBeNull();
        } finally {
          unmount();
        }
      }
    });
  });

  test("not offered for a CLI that tells nothing of a limit: nothing would ever move its agent to the next account", async () => {
    serve("admin", QUIET, SIGNED_IN, { clis: [{ ...SHARED.clis[0], shared: false }] });
    const { host, unmount } = await mount();
    try {
      expect(card(host) === null).toBe(true);
    } finally {
      unmount();
    }
  });

  test("offered for a CLI whose sign-in is files once it tells a limit: Codex, Antigravity and Grok Build, as Claude Code", async () => {
    // Signed in on the Models page as Claude Code's are, and left on a spent account: the card was drawn for a shared token alone.
    serve("admin", QUIET, SIGNED_IN, { clis: [{ ...SHARED.clis[0], shared: false, moves: true }] });
    const { host, unmount } = await mount();
    try {
      await eventually(() => card(host) !== null, 2_000, "the card");
      expect(card(host)!.closest("section")!.querySelector("h2")!.textContent).toBe("When its account reaches its limit");
    } finally {
      unmount();
    }
  });
});

describe("an external agent with no model of Nouride's, on an install on a subscription alone", () => {
  test("is not said to be answered by its own model meanwhile: signed out, or at its account's limit with none to go on with", async () => {
    const SHARED = { clis: [{ id: "codex", name: "Codex", installed: true, install: "", shared: true, canLogin: true, accounts: [{ name: "work", signedIn: false, agents: [] }] }] };
    serve("admin", { ...CLI, noModel: true }, undefined, SHARED);
    const { host, unmount } = await mount();
    try {
      await eventually(() => host.querySelector("[data-no-next-account]") !== null, 3_000, "the accounts to go on with");
      expect(host.textContent).toContain("Coder cannot answer with Codex until its account work is signed in. Sign it in on the Models page");
      expect(host.querySelector("[data-no-next-account]")!.textContent).toBe("None yet: at its limit, Coder cannot answer until the limit ends.");
      expect(host.textContent).not.toContain("own model answers meanwhile");
      expect(host.textContent).not.toContain("Nouride's own model for Coder answers");
    } finally {
      unmount();
    }
  });
});

describe("an external agent's Brain tab", () => {
  test("says at its top what is left to do before it answers, and nothing of a sign-in where that is done", async () => {
    const said: string[] = [];
    for (const profiles of [NOT_SIGNED_IN, SIGNED_IN]) {
      serve("admin", { ...CLI, login: null, unavailable: null }, profiles);
      const { host, unmount } = await mount();
      try {
        said.push(host.querySelector('[data-brain="cli"] > p')!.textContent!.replace(/\s+/g, " ").split("(chat, memory, missions). ")[1]!.trim());
      } finally {
        unmount();
      }
    }
    expect(said).toEqual(["To get it working, sign in its account below; then talk to Coder like any agent.", "Talk to Coder like any agent."]);
  });

  test("says the agent cannot answer until the profile it uses is signed in, and walks the sign-in through", async () => {
    const { posted } = serve("admin");
    const { host, unmount } = await mount();
    try {
      expect(host.textContent).toContain("Coder cannot answer with Codex until its account work is signed in; its own model answers meanwhile.");
      // Said on the profile, not again above it.
      expect(host.textContent).not.toContain("Codex is not signed in — sign in on the agent's Brain tab");
      expect(host.querySelector("li")?.textContent).toContain("Not signed in");
      expect(host.textContent).toContain("Signing in the account work");
      expect(host.textContent).toContain("Paste back the code it gives you, or, if the browser ends on a page that does not load, that page's address.");
      const link = host.querySelector('a[href="https://auth.example.test/device"]');
      expect(link?.getAttribute("target")).toBe("_blank");
      expect(link?.textContent?.trim()).toBe("Open the sign-in page");
      expect(host.querySelector("pre")?.textContent).toContain("enter the code");
      const field = host.querySelector('input[placeholder="The code, or the address the browser ended on"]') as HTMLInputElement;
      await eventually(() => !field.disabled, 2_000, "the field, once the admin is known");
      type(field, "ABCD-1234");
      await eventually(() => !button(host, "Send")?.disabled, 2_000, "Send");
      (field.form as HTMLFormElement).requestSubmit();
      await eventually(() => posted.length > 0, 2_000, "the answer posted");
      expect(posted[0]).toEqual({ path: "/api/control/agents/coder/cli/login/answer", body: { text: "ABCD-1234" } });
    } finally {
      unmount();
    }
  });

  test("one that cannot answer for another reason says so in the page's words, its CLI's own under a closed Details (0.8.23)", async () => {
    serve("admin", { ...CLI, unavailable: "Codex did not start: spawn codex-acp ENOENT", plain: "It cannot answer right now. Whoever runs the server can see why under Details.", login: null }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      await eventually(() => (host.textContent ?? "").includes("It cannot answer right now."), 2_000, "the page's words");
      const details = [...host.querySelectorAll("details")].find((one) => one.textContent?.includes("spawn codex-acp ENOENT"));
      expect(details).toBeDefined();
      expect(details?.hasAttribute("open")).toBe(false);
    } finally {
      unmount();
    }
  });

  test("a viewer sees the sign-in and cannot type into it", async () => {
    serve("viewer");
    const { host, unmount } = await mount();
    try {
      await eventually(() => host.querySelector("pre") !== null, 2_000, "the terminal");
      expect((host.querySelector('input[placeholder="The code, or the address the browser ended on"]') as HTMLInputElement).disabled).toBe(true);
    } finally {
      unmount();
    }
  });

  test("another account used from here goes first, and the ones it moves to at a limit stay", async () => {
    const { posted } = serve("admin", { ...CLI, unavailable: null, login: null, accounts: ["work", "spare"] }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      await eventually(() => button(host, "Use for Coder")?.disabled === false, 2_000, "Use, once the admin is known");
      button(host, "Use for Coder")!.click();
      await eventually(() => posted.length === 1, 2_000, "the profile used");
      expect(posted[0]!.body).toEqual({ profile: ["home", "work", "spare"] });
    } finally {
      unmount();
    }
  });

  test("each account says whether it is signed in; another is used from here, and one is added and signed in on the Models page", async () => {
    const { posted } = serve("admin", { ...CLI, unavailable: null, login: null }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      await eventually(() => host.querySelectorAll("li").length === 2, 2_000, "both profiles");
      const [work, home] = [...host.querySelectorAll("li")];
      expect(work?.textContent).toContain("In use");
      expect(work?.textContent).toContain("Signed in");
      expect(home?.textContent).toContain("Not signed in");
      // Signed in on the Models page, where the account is added: no second place for it here.
      expect(button(host, "Sign in")).toBeUndefined();
      expect(button(host, "Sign in again")).toBeUndefined();
      expect(host.textContent).not.toContain("cannot answer");
      await eventually(() => !button(host, "Use for Coder")?.disabled, 2_000, "Use, once the admin is known");
      button(host, "Use for Coder")!.click();
      await eventually(() => posted.length === 1, 2_000, "the profile used");
      expect(posted[0]).toEqual({ path: "/api/control/agents/coder/cli", body: { profile: "home" } });
      // Added and signed in on the Models page, not here.
      expect(host.querySelector('a[href$="/models?tab=clis&cli=codex"]')?.textContent?.trim()).toBe("Add or sign in an account");
    } finally {
      unmount();
    }
  });

  test("once a sign-in signed in the profile in use, it leaves nothing behind but the profile's row", async () => {
    serve("admin", { ...CLI, unavailable: null, login: { ...CLI.login!, running: false, output: `${CLI.login!.output}Login successful.\n`, exitCode: 0, signedIn: true, stopped: false } }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      expect(host.querySelector("li")?.textContent).toContain("Signed in");
      expect(host.textContent).not.toContain("is signed in.");
      expect(host.textContent).not.toContain("Login successful.");
      expect([...host.querySelectorAll("summary")].map((summary) => summary.textContent)).not.toContain("What the sign-in printed");
      expect(host.querySelector('a[href="https://auth.example.test/device"]')).toBeNull();
    } finally {
      unmount();
    }
  });

  test("one that signed in another profile says so, without its terminal, and offers to use it", async () => {
    serve("admin", { ...CLI, unavailable: null, login: { ...CLI.login!, running: false, output: "Login successful.\n", exitCode: 0, signedIn: true, stopped: false, profile: "home" } }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      expect(host.textContent).toContain("The account home is signed in.");
      expect(button(host, "Use it")).toBeDefined();
      expect(host.textContent).not.toContain("Login successful.");
    } finally {
      unmount();
    }
  });

  test("one that ended without signing in keeps its terminal open, and the account is signed in on the Models page", async () => {
    // An agent's own sign-in, started by `nouride agents login`, is still shown here as it runs and ends.
    serve("admin", { ...CLI, login: { ...CLI.login!, running: false, exitCode: 1, signedIn: false, stopped: false } });
    const { host, unmount } = await mount();
    try {
      expect(host.textContent).toContain("The sign-in for the account work ended without signing in (exit 1).");
      expect([...host.querySelectorAll("details")].find((details) => details.querySelector("summary")?.textContent === "What the sign-in printed")?.hasAttribute("open")).toBe(true);
      expect(host.querySelector('a[href$="/models?tab=clis&cli=codex"]')?.textContent?.trim()).toBe("Sign it in on the Models page");
      expect(host.textContent).not.toContain("The account work is signed in.");
    } finally {
      unmount();
    }
  });

  test("Enter alone is sent from its own button, and what was sent is said with what to do if nothing comes (0.8.8)", async () => {
    // "Press Enter to retry" from a terminal UI that turned a code down: the field sends nothing empty.
    const { posted } = serve("admin");
    const { host, unmount } = await mount();
    try {
      await eventually(() => !button(host, "Enter")?.disabled, 2_000, "Enter, once the admin is known");
      expect(host.textContent).not.toContain("If it does not move on");
      const field = host.querySelector('input[placeholder="The code, or the address the browser ended on"]') as HTMLInputElement;
      type(field, "ABCD-1234");
      button(host, "Enter")!.click();
      await eventually(() => posted.length > 0, 2_000, "Enter posted");
      expect(posted[0]).toEqual({ path: "/api/control/agents/coder/cli/login/answer", body: { text: "" } });
      // What was typed stays for Send: pressed by mistake, Enter dropped a pasted code.
      expect(field.value).toBe("ABCD-1234");
      await eventually(() => (host.textContent ?? "").includes("Sent Enter. The terminal below shows what Codex does with it. If it does not move on, press Enter; if it still does not within a minute, Stop and sign in again."), 2_000, "the note");
    } finally {
      unmount();
    }
  });

  test("one that exited 0 without signing in says it did not — the daemon's word, not the exit code's (0.8.8)", async () => {
    // An account's sign-in that printed no token exits 0 and kept nothing; the page folded away as though it had worked.
    serve("admin", { ...CLI, login: { ...CLI.login!, running: false, output: "Nouride found no token in what it printed, so nothing was kept.", exitCode: 0, signedIn: false, stopped: false } });
    const { host, unmount } = await mount();
    try {
      expect(host.textContent).toContain("The sign-in for the account work ended without signing in (exit 0).");
      expect(host.querySelector("pre")?.textContent).toContain("Nouride found no token in what it printed, so nothing was kept.");
    } finally {
      unmount();
    }
  });

  test("the orchestrator's says an admin answers what it asks, and every preset can be picked for it; any other agent's says nothing", async () => {
    const presets = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('input[name="preset"]')].map((input) => [input.parentElement?.querySelector("span")?.textContent, input.checked, input.disabled]);
    serve("admin", { ...CLI, permissions: "folder", asksAdmin: true });
    const orchestrator = await mount();
    try {
      expect(presets(orchestrator.host)).toEqual([["Free in its folder", true, false], ["Ask when risky", false, false], ["Ask for everything", false, false]]);
      expect(orchestrator.host.querySelector("[data-asks-admin]")?.textContent?.trim()).toBe("This agent is the orchestrator, the one anyone in a room reaches. What it asks, only an admin can answer.");
    } finally {
      orchestrator.unmount();
    }
    serve("admin", { ...CLI, permissions: "folder" });
    const other = await mount();
    try {
      expect(presets(other.host)).toEqual([["Free in its folder", true, false], ["Ask when risky", false, false], ["Ask for everything", false, false]]);
      expect(other.host.querySelector("[data-asks-admin]")).toBeNull();
    } finally {
      other.unmount();
    }
  });

  test("the model field suggests what the CLI offers, by its words where it gives them, and has no instruction or profile field", async () => {
    serve("admin");
    const { host, unmount } = await mount();
    try {
      const field = host.querySelector('input[role="combobox"]') as HTMLInputElement;
      expect(field.placeholder).toBe("Codex's default");
      field.focus();
      // A model's list waits for typing, or the arrow keys, which show it whole (`Combobox`).
      field.dispatchEvent(new (field.ownerDocument.defaultView as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      await eventually(() => dom.document.querySelector('[role="listbox"]') !== null, 2_000, "the suggestions");
      const listed = dom.document.querySelector('[role="listbox"]')!.textContent ?? "";
      expect(listed).toContain("gpt-5.5-codex");
      expect(listed).toContain("GPT-5.5 mini");
      expect(host.textContent).not.toContain("Instruction");
      expect(host.textContent).not.toContain("PROFILE");
      expect(host.querySelector("textarea")).toBeNull();
    } finally {
      unmount();
    }
  });

  // The field listed nothing until something was typed, and a person who has not picked a model knows no name to type.
  describe("the model field's list, before anything is typed", () => {
    const rows = () => [...dom.document.querySelectorAll('ul[role="listbox"] [role="option"]')].map((row) => row.textContent?.trim() ?? "");
    const field = (host: HTMLElement) => host.querySelector('input[role="combobox"]') as HTMLInputElement;
    const arrow = (host: HTMLElement) => host.querySelector('button[aria-label="Show the whole list"]') as HTMLButtonElement;
    afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

    test("in a wide window a press on the empty field lists every model the CLI offers, and so does emptying it", async () => {
      serve("admin");
      const { host, unmount } = await mount();
      try {
        expect(field(host).value).toBe("");
        expect(rows()).toEqual([]);
        field(host).click();
        await eventually(() => rows().length > 0, 2_000, "the list on a press");
        // Both of them, the second by the words the CLI gives it, and no row for typed words: nothing is typed.
        expect(rows()).toHaveLength(2);
        expect(rows()[0]).toContain("gpt-5.5-codex");
        expect(rows()[1]).toContain("GPT-5.5 mini");
        type(field(host), "mini");
        await eventually(() => rows().some((row) => row.includes("mini")) && !rows().some((row) => row.includes("gpt-5.5-codex")), 2_000, "the list narrowed");
        type(field(host), "");
        await eventually(() => rows().length === 2, 2_000, "the whole list for an emptied field");
      } finally {
        unmount();
      }
    });

    test("on a phone a press lists nothing, which the keyboard would move under the finger: the field's arrow does", async () => {
      dom.happyDOM.setViewport({ width: 390, height: 844 });
      serve("admin");
      const { host, unmount } = await mount();
      try {
        field(host).click();
        type(field(host), "");
        await eventually(() => arrow(host).getAttribute("aria-expanded") === "false", 2_000, "the field settled");
        expect(rows()).toEqual([]);
        arrow(host).click();
        await eventually(() => rows().length === 2, 2_000, "the whole list by the arrow");
      } finally {
        unmount();
      }
    });
  });

  test("the effort row shows what the CLI offers for its model, the one it is set to marked, and whether [llm] effort reached it (0.8.7)", async () => {
    serve("admin", { ...CLI, effort: "high", efforts: [{ value: "low" }, { value: "high", current: "high" }] });
    let mounted = await mount();
    try {
      await eventually(() => mounted.host.textContent?.includes("Its effort is high, set on Codex.") === true, 2_000, "the effort row");
      expect([...mounted.host.querySelectorAll('[title="Codex is on this now"]')].map((button) => button.textContent)).toEqual(["high ·"]);
      // What the CLI does not offer for its model is still a choice, marked as one it keeps its own on.
      expect([...mounted.host.querySelectorAll('[title^="Codex does not offer this"]')].map((button) => button.textContent)).toEqual(["medium", "xhigh", "max"]);
    } finally {
      mounted.unmount();
    }
    serve("admin", { ...CLI, effort: "max", efforts: [{ value: "low", current: "low" }, { value: "high" }] });
    mounted = await mount();
    try {
      await eventually(() => mounted.host.textContent?.includes("Its effort is max, which this model does not offer: Codex keeps its own.") === true, 2_000, "the kept note");
    } finally {
      mounted.unmount();
    }
  });

  const radios = (host: HTMLElement) => [...host.querySelectorAll('[data-effort-chips="Effort"] [role="radio"]')] as HTMLButtonElement[];
  const chosen = (host: HTMLElement) => radios(host).find((radio) => radio.getAttribute("aria-checked") === "true")?.textContent;

  test("an effort is chosen here and saved with the form; unchanged, a save leaves it alone (0.8.7)", async () => {
    // Following the install's medium: "Default (medium)" is the choice, not a level of its own.
    const { posted } = serve("admin", { ...CLI, effort: "medium", effortDefault: "medium", efforts: [{ value: "medium", current: "medium" }, { value: "xhigh" }] }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      await eventually(() => radios(host).length === 6, 2_000, "the effort choices");
      expect(chosen(host)).toBe("Default (medium)");
      const save = () => ([...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Save") as HTMLButtonElement).click();
      save();
      await eventually(() => posted.length > 0, 2_000, "the first save");
      expect(posted.at(-1)!.body).not.toHaveProperty("effort");
      radios(host).find((radio) => radio.textContent === "xhigh")!.click();
      await eventually(() => chosen(host) === "xhigh", 2_000, "xhigh chosen");
      save();
      await eventually(() => posted.length > 1, 2_000, "the second save");
      expect(posted.at(-1)).toEqual({ path: "/api/control/agents/coder/cli", body: { permissions: "risky", model: "", effort: "xhigh" } });
    } finally {
      unmount();
    }
  });

  test("Saved goes once a field is changed after the save", async () => {
    serve("admin", CLI, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      await eventually(() => radios(host).length > 0 && !radios(host)[0]!.disabled, 2_000, "the form");
      const said = () => [...host.querySelectorAll("form[data-how-it-runs] span")].some((span) => span.textContent === "Saved.");
      const changes = [
        () => radios(host).find((radio) => radio.textContent === "xhigh")!.click(),
        () => host.querySelectorAll<HTMLInputElement>('input[name="preset"]')[2]!.click(),
      ];
      for (const change of changes) {
        button(host, "Save")!.click();
        await eventually(said, 2_000, "Saved");
        change();
        await eventually(() => !said(), 2_000, "Saved gone");
      }
    } finally {
      unmount();
    }
  });

  test("what is changed while a save is on its way stays, is not said to be saved, and goes with the next save", async () => {
    const cli = { ...CLI, model: "gpt-5.5-codex" };
    const { posted } = serve("admin", cli, SIGNED_IN);
    const through = globalThis.fetch;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const answer = await through(input, init);
      if (init?.method === "POST") await gate;
      return answer;
    }) as typeof fetch;
    const { host, unmount } = await mount();
    try {
      const model = () => host.querySelector<HTMLInputElement>('form[data-how-it-runs] input[role="combobox"]')!;
      await eventually(() => !model().disabled && model().value === "gpt-5.5-codex", 2_000, "the form");
      type(model(), "gpt-5.5-mini");
      await eventually(() => model().value === "gpt-5.5-mini", 2_000, "the first pick");
      button(host, "Save")!.click();
      await eventually(() => posted.length === 1 && button(host, "Save")!.disabled, 2_000, "the save on its way");
      type(model(), "gpt-6-codex");
      cli.model = "gpt-5.5-mini";
      release();
      await eventually(() => !button(host, "Save")!.disabled, 2_000, "it landed");
      expect(model().value).toBe("gpt-6-codex");
      expect(host.querySelector("form[data-how-it-runs]")!.textContent).not.toContain("Saved.");
      button(host, "Save")!.click();
      await eventually(() => host.querySelector("form[data-how-it-runs]")!.textContent!.includes("Saved."), 2_000, "the next save");
      expect(posted.map((post) => (post.body as { model: string }).model)).toEqual(["gpt-5.5-mini", "gpt-6-codex"]);
    } finally {
      unmount();
    }
  });

  // An agent on a coding app had one model for everything it started: a helper on a quick lookup ran on the model
  // picked for the hard work, and nothing on the page could say otherwise.
  test("the lighter and the stronger model each have their effort: its own checked, a pick sent as that model's effort before the rest of the form", async () => {
    tierEfforts = { small: { own: "low", inherits: null, install: null }, high: { own: null, inherits: "xhigh", install: "xhigh" } };
    // Its coding app's session is on `low` now, of the four levels it offers for its model.
    const { posted } = serve("admin", { ...CLI, model: "gpt-5.5-codex", efforts: [{ value: "low", current: "low" }, { value: "medium" }, { value: "xhigh" }, { value: "max" }] }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      const chips = (label: string) => [...host.querySelectorAll<HTMLButtonElement>(`form[data-how-it-runs] [data-effort-chips="${label}"] [role="radio"]`)];
      const on = (label: string) => chips(label).filter((chip) => chip.getAttribute("aria-checked") === "true").map((chip) => chip.textContent?.trim());
      await eventually(() => chips("Stronger model's effort").length > 0 && !chips("Stronger model's effort")[0]!.disabled, 2_000, "the efforts");
      // Its own level is the one checked; one it names none for is on its first chip, which says what it follows.
      expect(on("Lighter model's effort")).toEqual(["low"]);
      expect(on("Stronger model's effort")).toEqual(["Default (xhigh)"]);
      expect(chips("Lighter model's effort")[0]!.textContent?.trim()).toBe("Same as Effort");
      // The level the app is on now is marked under the model it answers with, and under neither of the other two:
      // there the mark read as that model's own level. One it does not offer is dimmed under all three.
      const marked = (label: string) => chips(label).filter((chip) => chip.textContent?.trim().endsWith("·")).map((chip) => chip.textContent?.trim());
      expect([marked("Effort"), marked("Lighter model's effort"), marked("Stronger model's effort")]).toEqual([["low ·"], [], []]);
      const dimmed = (label: string) => chips(label).filter((chip) => chip.className.includes("opacity-60")).map((chip) => chip.textContent?.trim());
      expect([dimmed("Effort"), dimmed("Lighter model's effort")]).toEqual([["high"], ["high"]]);
      chips("Stronger model's effort").find((chip) => chip.textContent?.trim() === "max")!.click();
      chips("Lighter model's effort")[0]!.click();
      await eventually(() => on("Stronger model's effort")[0] === "max" && on("Lighter model's effort")[0] === "Same as Effort", 2_000, "the picks");
      button(host, "Save")!.click();
      await eventually(() => posted.length > 1, 2_000, "both saves");
      // The efforts first: one its coding app does not offer is refused there, before anything else is written.
      expect(posted).toEqual([
        { path: "/api/control/agents/coder/tiers", body: { smallEffort: null, highEffort: "max" } },
        { path: "/api/control/agents/coder/cli", body: { permissions: "risky", model: "gpt-5.5-codex" } },
      ]);
    } finally {
      tierEfforts = null;
      unmount();
    }
  });

  test("a lighter and a stronger model are picked beside the model, saved by their own names; untouched, a save writes neither", async () => {
    const { posted } = serve("admin", { ...CLI, model: "gpt-5.5-codex", highModel: "gpt-5.5-pro" }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      const fields = () => [...host.querySelectorAll<HTMLInputElement>('[data-cli-tiers] input[role="combobox"]')].slice(1);
      await eventually(() => fields().length === 2, 2_000, "the two fields");
      const [small, high] = fields() as [HTMLInputElement, HTMLInputElement];
      // What it has is shown, and an empty one says what it runs on meanwhile.
      expect(small.value).toBe("");
      expect(small.placeholder).toBe("Same as the model above");
      expect(high.value).toBe("gpt-5.5-pro");
      const said = host.querySelector("[data-cli-tiers]")!.textContent ?? "";
      expect(said).toContain("Lighter model, for small jobs");
      expect(said).toContain("Stronger model, for hard jobs");
      // This agent has a model of Nouride's too, which its own helpers run on: the two are for what others ask of it.
      expect(said).toContain("Used when another agent asks it for quick, simple work. Its own helpers run on Nouride's own model for it, below. Empty: the model above.");
      expect(said).toContain("Used when another agent asks it for hard work that has to be right.");
      // And what else runs on the stronger one, said where it is picked: a mission, which is long work, and costs by it.
      expect(said).toContain("Its missions work on it too. Empty: the model above.");
      const save = () => button(host, "Save")!.click();
      save();
      await eventually(() => posted.length > 0, 2_000, "the first save");
      expect(posted.at(-1)!.body).toEqual({ permissions: "risky", model: "gpt-5.5-codex" });
      // One picked and one emptied: each goes by its own key, the emptied one as the key removed.
      type(small, "gpt-5.5-mini");
      type(high, "");
      await eventually(() => fields()[0]!.value === "gpt-5.5-mini" && fields()[1]!.value === "", 2_000, "both changed");
      save();
      await eventually(() => posted.length > 1, 2_000, "the second save");
      expect(posted.at(-1)).toEqual({ path: "/api/control/agents/coder/cli", body: { permissions: "risky", model: "gpt-5.5-codex", small_model: "gpt-5.5-mini", high_model: "" } });
    } finally {
      unmount();
    }
  });

  test("with no model picked, the two say they run on the coding app's own default; a viewer cannot change them", async () => {
    serve("viewer", CLI, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      const fields = () => [...host.querySelectorAll<HTMLInputElement>('[data-cli-tiers] input[role="combobox"]')].slice(1);
      await eventually(() => fields().length === 2, 2_000, "the two fields");
      expect(fields().map((field) => field.placeholder)).toEqual(["Same as Codex's default", "Same as Codex's default"]);
      expect(fields().every((field) => field.disabled)).toBe(true);
    } finally {
      unmount();
    }
  });

  test("where the coding app is the agent's only model, the two say its own helpers use them too", async () => {
    serve("admin", { ...CLI, noModel: true }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      await eventually(() => host.querySelector("[data-cli-tiers]") !== null, 2_000, "the two fields");
      const said = host.querySelector("[data-cli-tiers]")!.textContent ?? "";
      expect(said).toContain("Used when it hands quick, simple work to a helper, or another agent asks it for some. Empty: Codex's default.");
      expect(said).toContain("Used when it hands hard work that has to be right to a helper, or another agent asks it for some.");
      expect(said).not.toContain("Nouride's own model");
    } finally {
      unmount();
    }
  });

  test("a viewer sees the effort and cannot choose one", async () => {
    serve("viewer", { ...CLI, effort: "high", effortDefault: "medium" }, SIGNED_IN);
    const { host, unmount } = await mount();
    try {
      await eventually(() => radios(host).length === 6, 2_000, "the effort choices");
      expect(chosen(host)).toBe("high");
      expect(radios(host).every((radio) => radio.disabled)).toBe(true);
    } finally {
      unmount();
    }
  });
});

describe("an agent's accounts while their sign-in is still being checked", () => {
  const states = (host: HTMLElement) => [...host.querySelectorAll("li")].map((row) => (row.textContent ?? "").replace(/\s+/g, " ").trim()).filter((row) => /^(work|home)/.test(row));

  test("each says what was last found, or that it is being asked: never that it could not be, before it was", async () => {
    let landed = false;
    const asking: CliProfile[] = [
      // Never asked yet.
      { name: "work", inUse: true, signedIn: null, reason: null, checking: true },
      // Found signed out a while ago, and asked again now.
      { name: "home", inUse: false, signedIn: false, reason: "Codex is not signed in", checkedAt: Date.now() - 600_000, checking: true },
    ];
    const settled: CliProfile[] = [
      { name: "work", inUse: true, signedIn: true, reason: null, checkedAt: Date.now() },
      { name: "home", inUse: false, signedIn: true, reason: null, checkedAt: Date.now() },
    ];
    const { asked } = serve("admin", { ...CLI, unavailable: null, login: null }, () => (landed ? settled : asking));
    const { host, unmount } = await mount();
    try {
      await eventually(() => states(host).length === 2, 3_000, "the two accounts");
      const [work, home] = states(host);
      expect(work).toContain("Checking the sign-in…");
      expect(home).toContain("Not signed in checking…");
      expect(host.textContent).not.toContain("Could not ask it");
      // Nothing is known of the one in use: no warning that the agent cannot answer.
      expect(host.textContent).not.toContain("cannot answer with Codex until");

      // The page asks again by itself until the answers land.
      const first = asked();
      await eventually(() => asked() > first, 6_000, "the accounts asked again");
      landed = true;
      await eventually(() => states(host).every((row) => row.includes("Signed in") && !row.includes("checking")), 6_000, "the answers on their rows");
    } finally {
      unmount();
    }
  }, 20_000);
});
