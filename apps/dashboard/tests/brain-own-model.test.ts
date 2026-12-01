/**
 * An agent on a coding app, below what answers it. Free in its folder is said as what it is on the server it runs
 * on. And where the agent has no model of its own and there is no provider to pick one from, one card says its side
 * work runs through the coding app, with the way to a provider, where an empty Model form, tiers that took any word
 * and a fallback with nothing to choose stood. Where a provider picker leaves Nougate out, it says why.
 */

import { describe, expect, test } from "bun:test";
import type { AgentCli, AgentSummary } from "@nouride/wire";
import { nougateStanding } from "../src/modules/agents/components/NougateStanding.tsx";
import { answer, press, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const STATUS = WIRE["/status"] as { agents: AgentSummary[] };
const status = (patch: Partial<AgentSummary>) => ok({ ...STATUS, agents: [{ ...STATUS.agents[0]!, ...patch }] });
const ON_CLAUDE = { external: { cli: "claude-code", profile: "default", name: "Claude Code" } };
const brain = (more: Partial<AgentCli> = {}): AgentCli => ({ cli: "claude-code", profile: "default", permissions: "folder", model: null, models: [], effort: null, efforts: [], effortChoices: ["low", "medium", "high"], effortDefault: null, unavailable: null, ...more }) as unknown as AgentCli;
const page = (cli: AgentCli) => ({
  "/external-clis": ok({ clis: [{ id: "claude-code", name: "Claude Code", installed: true, install: "", experimental: false }] }),
  "/agents/nouva/cli": ok(cli),
  "/agents/nouva/cli/profiles": ok({ profiles: [{ name: "default", inUse: true, signedIn: true, reason: null }], separate: false, models: [] }),
  "/cli-accounts": ok({ clis: [] }),
});
type Standing = "off" | "no-account" | "ready";
const provider = (name: string, more: { bundled?: Standing; hasCredential?: boolean } = {}): { name: string; bundled?: Standing; hasCredential: boolean } & Record<string, unknown> => ({ name, kind: "openai", baseUrl: `https://${name}.test/v1`, apiKeySecret: name, hasCredential: true, builtIn: false, headers: {}, ...more });
const nougate = (bundled: "off" | "no-account" | "ready") => ["nougate-openai", "nougate-anthropic"].map((name) => provider(name, { bundled, hasCredential: bundled !== "off" }));
const providers = (list: unknown[]) => ok({ providers: list, editable: true });
const text = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const links = (root: Element | null) => [...(root?.querySelectorAll<HTMLAnchorElement>("a") ?? [])].map((link) => [text(link), link.getAttribute("href")]);
const free = (host: HTMLElement) => text([...host.querySelectorAll("label")].find((label) => text(label).startsWith("Free in its folder"))?.querySelector("p"));

describe("where Nougate stands among the providers", () => {
  test("off or with no account where none of its providers can answer; nothing where one can, or where it is not there", () => {
    expect(nougateStanding(nougate("off"))).toBe("off");
    expect(nougateStanding(nougate("no-account"))).toBe("no-account");
    expect(nougateStanding(nougate("ready"))).toBeNull();
    expect(nougateStanding([{}, {}])).toBeNull();
    expect(nougateStanding([])).toBeNull();
  });
});

describe("Free in its folder, as the server it runs on makes it", () => {
  test("held to its folder where each agent is its own user; said as free of the folder where the agents share one", async () => {
    answer({ "/status": status({ ...ON_CLAUDE }), ...page(brain()) });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => free(host) !== "", 3_000, "the presets");
      expect(free(host)).toBe("Works without asking inside its own folder.");
      expect(text(host)).not.toContain("asks as Risky does");
    });
    answer({ "/status": status({ ...ON_CLAUDE }), ...page(brain({ sharesUser: true } as Partial<AgentCli>)) });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => free(host) !== "", 3_000, "the presets");
      expect(free(host)).toBe("Works without asking. On this server it is not held to its folder: it can do anything Nouride can.");
      // It can be picked there: nothing is switched off.
      expect([...host.querySelectorAll<HTMLInputElement>('input[name="preset"]')].map((input) => input.disabled)).toEqual([false, false, false]);
    });
  });
});

describe("its coding app's models, on the Brain tab", () => {
  test("while the app is being asked the field says so, where it said to sign in a profile that was signed in; then it lists them", async () => {
    // An agent just moved to another coding app has no list yet, and its app is asked at once: a few seconds.
    answer({ "/status": status({ ...ON_CLAUDE }), ...page(brain()), "/agents/nouva/cli/profiles": { status: 200, body: {}, hold: true } });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => text(host).includes("Asking Claude Code for its models…"), 3_000, "the field, while its app is asked");
      expect(text(host)).not.toContain("lists its models here once a profile is signed in");
    });
    answer({ "/status": status({ ...ON_CLAUDE }), ...page(brain()), "/agents/nouva/cli/profiles": ok({ profiles: [{ name: "default", inUse: true, signedIn: true, reason: null }], separate: false, models: [{ value: "sonnet", name: "Sonnet 5.5" }] }) });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => text(host).includes("One Claude Code offers, or another name it takes."), 3_000, "its models listed");
      expect(text(host)).not.toContain("Asking Claude Code for its models");
    });
    // A list it already has is shown while its app is asked again: the field does not go back to "asking".
    answer({ "/status": status({ ...ON_CLAUDE }), ...page(brain({ models: [{ value: "sonnet" }] } as Partial<AgentCli>)), "/agents/nouva/cli/profiles": { status: 200, body: {}, hold: true } });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => text(host).includes("One Claude Code offers, or another name it takes."), 3_000, "the list it has");
      expect(text(host)).not.toContain("Asking Claude Code for its models");
    });
    // Asked and with none to list (signed out): what it needs is said, as before.
    answer({ "/status": status({ ...ON_CLAUDE }), ...page(brain()) });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => text(host).includes("Claude Code lists its models here once a profile is signed in."), 3_000, "what it needs");
    });
  });
});

describe("an agent on a coding app with no model of its own", () => {
  const card = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-no-own-model]");
  const drawn = async (list: unknown[], more: Partial<AgentCli> = { noModel: true } as Partial<AgentCli>) => {
    let out: unknown[] = [];
    answer({ "/status": status({ ...ON_CLAUDE, provider: "", model: "" }), ...page(brain(more)), "/providers": providers(list) });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => card(host) !== null || text(host).includes("Nouride's own model for"), 3_000, "the foot of the tab");
      const section = card(host)?.closest("section, div.card, [class*=rounded]") ?? null;
      out = [card(host)?.dataset.noOwnModel ?? null, links(card(host)), text(host).includes("Nouride's own model for"), text(host).includes("a guess"), text(host).includes("Model Tiers"), text(section).slice(0, 400)];
    });
    return out;
  };

  test("and Nougate on with no account: one card says so and leads to Nougate, with no form, no tiers and no fallbacks", async () => {
    const [standing, ways, form, guess, tiers, said] = await drawn(nougate("no-account"));
    expect([standing, form, guess, tiers]).toEqual(["no-account", false, false, false]);
    expect(ways).toEqual([["Sign in to Nougate", "/dashboard/llm-gateway"], ["Add another provider", "/dashboard/models"]]);
    expect(said).toContain("Everything Nouva does runs through Claude Code");
    expect(said).toContain("Its helpers, its memory and its reviews use the models chosen above. To give that side work a model of its own, sign in to an account on Nougate, or add a model provider.");
  });

  test("and Nougate off, or no Nougate at all: the same card, leading where each stands", async () => {
    const off = await drawn(nougate("off"));
    expect([off[0], off[1], off[2]]).toEqual(["off", [["Turn on Nougate", "/dashboard/llm-gateway"], ["Add another provider", "/dashboard/models"]], false]);
    expect(off[5]).toContain("turn on Nougate and sign in to an account there, or add a model provider.");
    const none = await drawn([provider("keyless", { hasCredential: false })]);
    expect([none[0], none[1], none[2]]).toEqual(["none", [["Add a model provider", "/dashboard/models"]], false]);
    expect(none[5]).toContain("To give that side work a model of its own, add a model provider.");
  });

  test("and a provider that can answer: its own model's settings are there to fill in, folded as before", async () => {
    const [standing, , form] = await drawn([provider("gate")]);
    expect([standing, form]).toEqual([null, true]);
    const ready = await drawn(nougate("ready"));
    expect([ready[0], ready[2]]).toEqual([null, true]);
  });

  test("one that has a model keeps its settings whatever the providers are", async () => {
    answer({ "/status": status({ ...ON_CLAUDE }), ...page(brain()), "/providers": providers(nougate("off")) });
    await renderPage("/agents/nouva/cli", async (host) => {
      await eventually(() => text(host).includes("Nouride's own model for"), 3_000, "its own model");
      expect(card(host)).toBeNull();
    });
  });
});

describe("a provider picker that leaves Nougate out", () => {
  test("says why under it, on an agent's Model tab and under its fallbacks once one is added; nothing where Nougate can answer", async () => {
    answer({ "/providers": providers([...nougate("no-account"), provider("test")]) });
    await renderPage("/agents/nouva/model", async (host) => {
      await eventually(() => host.querySelector("[data-nougate-hidden]") !== null, 3_000, "the note");
      const notes = () => [...host.querySelectorAll<HTMLElement>("[data-nougate-hidden]")];
      expect(notes().map((note) => [note.dataset.nougateHidden, text(note), links(note)])).toEqual([["no-account", "Nougate is not in this list: it is on, with no account signed in to it yet. Sign in to Nougate", [["Sign in to Nougate", "/dashboard/llm-gateway"]]]]);
      // The picker itself offers what can answer.
      expect([...host.querySelector<HTMLSelectElement>("select")!.options].map((option) => option.value)).toEqual(["test"]);
      press(host, "Add fallback");
      await eventually(() => notes().length === 2, 2_000, "the note under the fallbacks");
    });
    answer({ "/providers": providers([...nougate("off"), provider("test")]) });
    await renderPage("/agents/nouva/model", async (host) => {
      await eventually(() => host.querySelector("[data-nougate-hidden]") !== null, 3_000, "the note");
      expect(text(host.querySelector("[data-nougate-hidden]"))).toBe("Nougate is not in this list: it is turned off. Turn on Nougate");
    });
    answer({ "/providers": providers([...nougate("ready"), provider("test")]) });
    await renderPage("/agents/nouva/model", async (host) => {
      await eventually(() => host.querySelector("select") !== null && host.querySelector<HTMLSelectElement>("select")!.options.length === 3, 3_000, "the providers");
      expect(host.querySelector("[data-nougate-hidden]")).toBeNull();
    });
  });

  test("and on the New Agent form, where a first agent on a model is made", async () => {
    answer({ "/providers": providers([...nougate("off"), provider("test")]) });
    await renderPage("/agents", async (host) => {
      await eventually(() => [...host.querySelectorAll("button")].some((button) => text(button) === "New Agent"), 3_000, "New Agent");
      press(host, "New Agent");
      await eventually(() => host.querySelector("[data-nougate-hidden]") !== null, 3_000, "the note on the form");
      expect(text(host.querySelector("[data-nougate-hidden]"))).toBe("Nougate is not in this list: it is turned off. Turn on Nougate");
    });
  });
});
