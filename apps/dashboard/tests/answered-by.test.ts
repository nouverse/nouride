/**
 * What answers an agent, changed from its page: a model to a coding app, a coding app to another, a coding app back
 * to a model. The page says what answers now and opens a dialog of three steps: which kind, which one of that kind,
 * then what will change, read before it does. The daemon could do each from its command line alone.
 */

import { describe, expect, test } from "bun:test";
import type { AgentCli, AgentSummary, CliAccountsView } from "@nouride/wire";
import { answeredByWords, sameAnswer } from "../src/modules/agents/components/ChangeAnsweredBy.tsx";
import { answer, dom, press, recordPosts, renderPage, type as typeIn, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const STATUS = WIRE["/status"] as { agents: AgentSummary[] };
const status = (patch: Partial<AgentSummary>) => ok({ ...STATUS, agents: [{ ...STATUS.agents[0]!, ...patch }] });
const cli = (id: string, name: string, accounts: CliAccountsView["accounts"]): CliAccountsView => ({ id, name, installed: true, install: `nouride agents install ${id}`, shared: false, canLogin: true, installs: true, accounts }) as CliAccountsView;
const CLAUDE = cli("claude-code", "Claude Code", [{ name: "default", signedIn: true, agents: [] }]);
const CODEX = cli("codex", "Codex", [{ name: "work", signedIn: true, agents: [] }, { name: "home", signedIn: true, agents: [] }]);
const CLIS = { "/cli-accounts": ok({ clis: [CLAUDE, CODEX] }), "/external-clis/claude-code/job": ok({ job: null }), "/external-clis/codex/job": ok({ job: null }) };
const BRAIN: AgentCli = { cli: "claude-code", profile: "default", permissions: "folder", model: null, models: [], effort: null, efforts: [], effortChoices: ["low", "medium", "high"], effortDefault: null, unavailable: null } as unknown as AgentCli;
const ON_CLAUDE = { external: { cli: "claude-code", profile: "default", name: "Claude Code" } };
const BRAIN_PAGE = { "/external-clis": ok({ clis: [{ id: "claude-code", name: "Claude Code", installed: true, install: "", experimental: false }, { id: "codex", name: "Codex", installed: true, install: "", experimental: false }] }), "/agents/nouva/cli": ok(BRAIN), "/agents/nouva/cli/profiles": ok({ profiles: [{ name: "default", inUse: true, signedIn: true, reason: null }], separate: false, models: [] }) };
const GATE = { "/providers": ok({ providers: [{ name: "gate", kind: "openai", baseUrl: "https://gate.test/v1", apiKeySecret: "gate", hasCredential: true, builtIn: false, headers: {} }], editable: true }), "/providers/gate/models": ok({ ok: true, models: ["model-one", "model-two"] }) };

const text = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const doc = (host: HTMLElement) => host.ownerDocument;
const dialog = (host: HTMLElement) => doc(host).querySelector<HTMLElement>("[data-change-answered-by]");
const inDialog = (host: HTMLElement, label: string) => [...dialog(host)!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === label);
/** The card's line and whether it offers the change. */
const card = (host: HTMLElement) => [text(host.querySelector("[data-answered-by] span.truncate")), [...host.querySelectorAll("[data-answered-by] button")].map((button) => text(button))];
/** The check's first line, what answers now and what will, and the sentences under it. */
const route = (host: HTMLElement) => [...dialog(host)!.querySelectorAll("[data-check] > p:first-child span")].map((part) => text(part));
const notes = (host: HTMLElement) => [...dialog(host)!.querySelectorAll("[data-check] > div p")].map((line) => text(line));
/** Where the step leads when there is nothing to pick: each link's words and address. */
const ways = (host: HTMLElement) => [...dialog(host)!.querySelectorAll<HTMLAnchorElement>("[data-no-provider] a")].map((link) => [text(link), link.getAttribute("href")]);
const stepSaid = (host: HTMLElement) => text(dialog(host)?.querySelector("[data-step]"));
const open = async (host: HTMLElement) => {
  await eventually(() => host.querySelector("[data-answered-by]") !== null, 3_000, "the card");
  press(host, "Change");
  await eventually(() => dialog(host) !== null, 2_000, "the dialog");
};
const sent = (record: ReturnType<typeof recordPosts>) => record.posts.filter((post) => /answered-by|\/model$/.test(post.path)).map((post) => [post.path, post.body]);

describe("what answers an agent, in one line", () => {
  const agent = (patch: Partial<AgentSummary>) => ({ provider: "gate", model: "model-one", ...patch }) as AgentSummary;

  test("a coding app by its name and account, a model by its name and provider, and none said as none", () => {
    expect(answeredByWords(agent(ON_CLAUDE))).toBe('Claude Code, account "default"');
    expect(answeredByWords(agent({ external: { cli: "mine", profile: "p" } }))).toBe('mine, account "p"');
    expect(answeredByWords(agent({}))).toBe("model-one on gate");
    expect(answeredByWords(agent({ model: "" }))).toBe("No model yet");
  });

  test("a choice is the same answer only when nothing of it differs", () => {
    const claude = { cli: "claude-code", name: "Claude Code", account: "default" };
    expect(sameAnswer(agent(ON_CLAUDE), { kind: "cli", cli: claude })).toBe(true);
    expect(sameAnswer(agent(ON_CLAUDE), { kind: "cli", cli: { ...claude, account: "second" } })).toBe(false);
    expect(sameAnswer(agent({}), { kind: "cli", cli: claude })).toBe(false);
    expect(sameAnswer(agent({}), { kind: "model", provider: "gate", model: "model-one" })).toBe(true);
    expect(sameAnswer(agent({}), { kind: "model", provider: "gate", model: "model-two" })).toBe(false);
    // The same model named for an agent a coding app answers is a change: the app is what answers it.
    expect(sameAnswer(agent(ON_CLAUDE), { kind: "model", provider: "gate", model: "model-one" })).toBe(false);
  });
});

describe("changing what answers an agent", () => {
  test("a model to a coding app: the kind, the app as the setup offers it, what will change, then one switch", async () => {
    answer({ ...CLIS, ...BRAIN_PAGE });
    const record = recordPosts({ "/agents/nouva/answered-by": ok({ ok: true }) });
    try {
      await renderPage("/agents/nouva/model", async (host, app) => {
        await eventually(() => host.querySelector("[data-answered-by]") !== null, 3_000, "the card");
        expect(card(host)).toEqual(["test-model on test", ["Change"]]);
        // What a chat of its read of what answers it, a moment ago: still held by the page.
        const chat = ["chat-choices", "agent:nouva"];
        app.queryClient.setQueryData(chat, { model: { own: "test-model" }, effort: {}, efforts: [] });
        expect(app.queryClient.getQueryState(chat)?.isInvalidated).toBe(false);
        await open(host);
        expect(stepSaid(host)).toBe("Step 1 of 3 · What should answer?");
        // The kind it is on now is marked, and nothing is sent by looking.
        expect([...dialog(host)!.querySelectorAll("[data-kind]")].map((kind) => [kind.getAttribute("data-kind"), /Now/.test(text(kind))])).toEqual([["A coding app", false], ["A model", true]]);
        dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A coding app"]')!.click();
        await eventually(() => dialog(host)!.querySelector("[data-cli-step]") !== null, 3_000, "the coding apps");
        expect(stepSaid(host)).toBe("Step 2 of 3 · Which coding app?");
        // Its head stays and the step scrolls under it: the title, the step's number, the close and Back are outside
        // what scrolls, and the box itself does not scroll.
        const box = dialog(host)!.querySelector<HTMLElement>(".modal-box")!;
        const scrolls = dialog(host)!.querySelector<HTMLElement>("[data-dialog-body]")!;
        expect([box.className.includes("overflow-hidden"), box.className.includes("overflow-y-auto"), scrolls.className.includes("overflow-y-auto")]).toEqual([true, false, true]);
        expect([dialog(host)!.querySelector("[data-step]"), dialog(host)!.querySelector('[aria-label="Close"]'), inDialog(host, "Back")!].map((part) => scrolls.contains(part))).toEqual([false, false, false]);
        expect(scrolls.contains(dialog(host)!.querySelector("[data-cli-step]"))).toBe(true);
        // And a step is read from its top.
        scrolls.scrollTop = 300;
        await eventually(() => inDialog(host, "Continue") !== undefined && !inDialog(host, "Continue")!.disabled, 3_000, "Continue");
        inDialog(host, "Continue")!.click();
        await eventually(() => dialog(host)!.querySelector("[data-check]") !== null, 2_000, "the check");
        expect(stepSaid(host)).toBe("Step 3 of 3 · Check and switch");
        expect(dialog(host)!.querySelector<HTMLElement>("[data-dialog-body]")!.scrollTop).toBe(0);
        expect(route(host)).toEqual(["test-model on test", 'Claude Code, account "default"']);
        // Nothing of a coding app's to lose: it was on a model.
        expect(notes(host)).toEqual(["Stays: its chats, its memory, its files and its skills.", "Claude Code starts its own sessions from nothing, on its own model until you pick one on the Brain tab."]);
        expect(sent(record)).toEqual([]);
        inDialog(host, "Switch")!.click();
        await eventually(() => sent(record).length > 0 && app.location() === "/agents/nouva/cli", 3_000, "switched, and on its Brain tab");
        await eventually(() => dialog(host) === null || dialog(host)!.closest("[data-leaving]") !== null, 2_000, "the dialog closed");
        // And its chats read again what answers it: their head named the one before until the page was loaded again.
        expect(app.queryClient.getQueryState(chat)?.isInvalidated).toBe(true);
      });
      expect(sent(record)).toEqual([["/agents/nouva/answered-by", { cli: "claude-code", profile: "default" }]]);
    } finally {
      record.restore();
    }
  });

  test("a coding app to another, on the account picked where it has several; the app it is on is marked and picked to begin with", async () => {
    // Codex listed first and signed in: left to itself the step would begin on it, not on the app the agent is on.
    answer({ "/status": status(ON_CLAUDE), ...CLIS, "/cli-accounts": ok({ clis: [CODEX, CLAUDE] }), ...BRAIN_PAGE });
    const record = recordPosts({ "/agents/nouva/answered-by": ok({ ok: true }) });
    try {
      await renderPage("/agents/nouva/cli", async (host) => {
        await eventually(() => host.querySelector("[data-answered-by]") !== null, 3_000, "the card");
        expect(card(host)).toEqual(['Claude Code, account "default"', ["Change"]]);
        await open(host);
        dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A coding app"]')!.click();
        await eventually(() => dialog(host)!.querySelector('[data-cli-choice="claude-code"] input') !== null, 3_000, "the coding apps");
        const choice = (id: string) => dialog(host)!.querySelector<HTMLElement>(`[data-cli-choice="${id}"]`)!;
        await eventually(() => choice("claude-code").querySelector("input")!.checked, 2_000, "its own picked");
        expect([choice("claude-code").querySelector("[data-cli-now]") !== null, choice("codex").querySelector("[data-cli-now]") !== null]).toEqual([true, false]);
        // The same app on the same account is no change: said, and Switch is off.
        inDialog(host, "Continue")!.click();
        await eventually(() => dialog(host)!.querySelector("[data-check]") !== null, 2_000, "the check");
        expect(text(dialog(host)!.querySelector("[data-check]"))).toContain("That is what answers it now.");
        expect(inDialog(host, "Switch")!.disabled).toBe(true);
        inDialog(host, "Back")!.click();
        await eventually(() => dialog(host)!.querySelector('[data-cli-choice="codex"] input') !== null, 2_000, "back at the apps");
        choice("codex").querySelector<HTMLInputElement>("input")!.click();
        await eventually(() => dialog(host)!.querySelector("[data-cli-account] select") !== null, 2_000, "the account of an app with two");
        const account = dialog(host)!.querySelector<HTMLSelectElement>("[data-cli-account] select")!;
        expect([...account.options].map((option) => option.value)).toEqual(["work", "home"]);
        account.value = "home";
        account.dispatchEvent(new dom.Event("change", { bubbles: true }) as never);
        await eventually(() => dialog(host)!.querySelector<HTMLSelectElement>("[data-cli-account] select")!.value === "home", 2_000, "the second account");
        inDialog(host, "Continue")!.click();
        await eventually(() => dialog(host)!.querySelector("[data-check]") !== null, 2_000, "the check");
        expect(route(host)).toEqual(['Claude Code, account "default"', 'Codex, account "home"']);
        expect(notes(host)).toEqual(["Stays: its chats, its memory, its files and its skills.", "Not carried over: what Claude Code itself remembered of its sessions.", "Codex starts its own sessions from nothing, on its own model until you pick one on the Brain tab."]);
        inDialog(host, "Switch")!.click();
        await eventually(() => sent(record).length > 0, 3_000, "switched");
      });
      expect(sent(record)).toEqual([["/agents/nouva/answered-by", { cli: "codex", profile: "home" }]]);
    } finally {
      record.restore();
    }
  });

  test("a coding app that cannot ask before a command is offered to an agent, and not to the orchestrator", async () => {
    // Grok Build: tried, and with no mode Nouride can set to ask, which the daemon refuses the orchestrator on.
    const GROK = cli("grok", "Grok Build", [{ name: "default", signedIn: true, agents: [] }]);
    const offered = async (orchestrator: string | null) => {
      answer({ "/status": ok({ ...(STATUS as object), orchestrator }), ...CLIS, "/cli-accounts": ok({ clis: [{ ...CLAUDE, asks: true }, GROK] }), "/external-clis/grok/job": ok({ job: null }), ...BRAIN_PAGE });
      let ids: (string | undefined)[] = [];
      await renderPage("/agents/nouva/model", async (host) => {
        await open(host);
        dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A coding app"]')!.click();
        await eventually(() => dialog(host)!.querySelector('[data-cli-choice="claude-code"]') !== null, 3_000, "the coding apps");
        ids = [...dialog(host)!.querySelectorAll<HTMLElement>("[data-cli-choice]")].map((choice) => choice.dataset.cliChoice);
      });
      return ids;
    };
    expect(await offered(null)).toEqual(["claude-code", "grok"]);
    expect(await offered("nouva")).toEqual(["claude-code"]);
  });

  test("a coding app alone to a model: its model is saved first, then the app is taken away, in that order", async () => {
    answer({ "/status": status({ ...ON_CLAUDE, provider: "", model: "" }), ...CLIS, ...BRAIN_PAGE, ...GATE });
    const record = recordPosts({ "/agents/nouva/answered-by": ok({ ok: true }), "/agents/nouva/model": ok({ ok: true }) });
    try {
      await renderPage("/agents/nouva/cli", async (host, app) => {
        await open(host);
        dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A model"]')!.click();
        await eventually(() => dialog(host)!.querySelector('select[aria-label="Provider"]') !== null, 3_000, "the provider");
        expect(stepSaid(host)).toBe("Step 2 of 3 · Which model?");
        expect(dialog(host)!.querySelector<HTMLSelectElement>('select[aria-label="Provider"]')!.value).toBe("gate");
        // No model named yet: nothing to go on with.
        expect(inDialog(host, "Continue")!.disabled).toBe(true);
        typeIn(dialog(host)!.querySelector<HTMLInputElement>('input[role="combobox"]')!, "model-two");
        await eventually(() => !inDialog(host, "Continue")!.disabled, 2_000, "Continue");
        inDialog(host, "Continue")!.click();
        await eventually(() => dialog(host)!.querySelector("[data-check]") !== null, 2_000, "the check");
        expect(route(host)).toEqual(['Claude Code, account "default"', "model-two on gate"]);
        expect(notes(host)).toEqual(["Stays: its chats, its memory, its files and its skills.", "Not carried over: what Claude Code itself remembered of its sessions."]);
        inDialog(host, "Switch")!.click();
        await eventually(() => sent(record).length === 2 && app.location() === "/agents/nouva/model", 3_000, "both sent, and on its Model tab");
      });
      expect(sent(record)).toEqual([["/agents/nouva/model", { provider: "gate", model: "model-two" }], ["/agents/nouva/answered-by", { cli: null }]]);
    } finally {
      record.restore();
    }
  });

  test("with no provider that has a key there is no model to move it to: said, with the way to add one, and nothing to continue with", async () => {
    answer({ "/status": status(ON_CLAUDE), ...CLIS, ...BRAIN_PAGE });
    await renderPage("/agents/nouva/cli", async (host) => {
      await open(host);
      dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A model"]')!.click();
      await eventually(() => dialog(host)!.querySelector("[data-no-provider]") !== null, 3_000, "no provider");
      expect(text(dialog(host)!.querySelector("[data-no-provider] p"))).toBe("No model provider here has a key yet, so there is no model to move it to.");
      expect(ways(host)).toEqual([["Add a model provider", "/dashboard/models"]]);
      expect(inDialog(host, "Continue")).toBeUndefined();
    });
  });

  test("where the two providers on the Models page are Nougate's, it says where Nougate stands and leads there: off, or on with no account", async () => {
    // Seen on a new install: "no model provider with a key yet" with Nougate's two profiles listed on the Models page,
    // and the same words again once Nougate was turned on, where what was missing was an account signed in to it.
    const nougate = (bundled: string) => ok({ providers: ["nougate-openai", "nougate-anthropic"].map((name) => ({ name, kind: "openai", baseUrl: `http://127.0.0.1:18255/${name}`, apiKeySecret: "nougate_local_key", hasCredential: bundled !== "off", builtIn: false, headers: {}, bundled })), editable: true });
    const said = async (bundled: string) => {
      answer({ "/status": status(ON_CLAUDE), ...CLIS, ...BRAIN_PAGE, "/providers": nougate(bundled) });
      let out: unknown[] = [];
      await renderPage("/agents/nouva/cli", async (host) => {
        await open(host);
        dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A model"]')!.click();
        await eventually(() => dialog(host)!.querySelector("[data-no-provider]") !== null, 3_000, "what is missing");
        out = [text(dialog(host)!.querySelector("[data-no-provider] p")), ways(host), inDialog(host, "Continue") === undefined];
      });
      return out;
    };
    expect(await said("off")).toEqual(["Nougate is on this server but turned off, and no other model provider has a key yet. Turn it on and sign in to an account there, or add another provider.", [["Turn on Nougate", "/dashboard/llm-gateway"], ["Add another provider", "/dashboard/models"]], true]);
    expect(await said("no-account")).toEqual(["Nougate is on, with no account signed in to it yet, and no other model provider has a key. Sign in to an account there, or add another provider.", [["Sign in to Nougate", "/dashboard/llm-gateway"], ["Add another provider", "/dashboard/models"]], true]);
  });

  test("Nougate with an account signed in is a provider to move it to, as any provider with a key is", async () => {
    answer({ "/status": status(ON_CLAUDE), ...CLIS, ...BRAIN_PAGE, "/providers": ok({ providers: [{ name: "nougate-openai", kind: "openai", baseUrl: "http://127.0.0.1:18255/openai/v1", apiKeySecret: "nougate_local_key", hasCredential: true, builtIn: false, headers: {}, bundled: "ready" }], editable: true }), "/providers/nougate-openai/models": ok({ ok: true, models: ["model-one"] }) });
    await renderPage("/agents/nouva/cli", async (host) => {
      await open(host);
      dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A model"]')!.click();
      await eventually(() => dialog(host)!.querySelector('select[aria-label="Provider"]') !== null, 3_000, "the provider");
      expect(dialog(host)!.querySelector<HTMLSelectElement>('select[aria-label="Provider"]')!.value).toBe("nougate-openai");
      expect(dialog(host)!.querySelector("[data-no-provider]")).toBeNull();
    });
  });

  test("the daemon's refusal is shown where the switch was pressed, and the dialog stays", async () => {
    answer({ ...CLIS, ...BRAIN_PAGE });
    const record = recordPosts({ "/agents/nouva/answered-by": { status: 400, body: { error: "nouva is open to everyone, so it cannot work through a coding CLI", plain: "Not saved: check who answers it." } } });
    try {
      await renderPage("/agents/nouva/model", async (host, app) => {
        await open(host);
        dialog(host)!.querySelector<HTMLButtonElement>('[data-kind="A coding app"]')!.click();
        await eventually(() => inDialog(host, "Continue") !== undefined && !inDialog(host, "Continue")!.disabled, 3_000, "Continue");
        inDialog(host, "Continue")!.click();
        await eventually(() => inDialog(host, "Switch") !== undefined, 2_000, "the check");
        inDialog(host, "Switch")!.click();
        await eventually(() => /Not saved|open to everyone/.test(text(dialog(host)!.querySelector("[data-check]"))), 3_000, "the refusal");
        expect(app.location()).toBe("/agents/nouva/model");
        expect(inDialog(host, "Switch")!.disabled).toBe(false);
      });
    } finally {
      record.restore();
    }
  });

  test("is an admin's to change: an operator reads what answers it, with no Change", async () => {
    answer({ "/auth/me": ok({ ...(WIRE["/auth/me"] as object), role: "operator" }) });
    await renderPage("/agents/nouva/model", async (host) => {
      await eventually(() => host.querySelector("[data-answered-by]") !== null, 3_000, "the card");
      expect(card(host)).toEqual(["test-model on test", []]);
    });
  });
});
