/**
 * A request that ran out of this page's patience is not a daemon that stopped answering.
 *
 * "Review now" on Skills asks a model several times and answered after minutes. The call had the client's default
 * fifteen seconds, the client told the restart follower the daemon was unreachable, and the strip said "it is probably
 * restarting" over a daemon that was working and answering everything else. So the client says which it was, and a
 * call to a route that works for minutes gives itself minutes.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { ApiError, request, whenUnreachable, type Unreachable } from "@/commons/lib/api.client";
import { agentToolsApi } from "@/commons/lib/api.agent-tools";
import { agentsApi } from "@/commons/lib/api.agents";
import { cronApi } from "@/commons/lib/api.cron";
import { externalAgentsApi } from "@/commons/lib/api.external-agents";
import { knowledgeApi } from "@/commons/lib/api.knowledge";
import { mcpCatalogApi } from "@/commons/lib/api.mcp-catalog";
import { memoryApi } from "@/commons/lib/api.memory";
import { missionsApi } from "@/commons/lib/api.missions";
import { settingsApi } from "@/commons/lib/api.settings";
import { setupApi } from "@/commons/lib/api.setup";
import { skillsApi } from "@/commons/lib/api.skills";
import { transferApi } from "@/commons/lib/api.transfer";
import { updateApi } from "@/commons/lib/api.update";

const realFetch = globalThis.fetch;
const told: Unreachable[] = [];

afterEach(() => {
  globalThis.fetch = realFetch;
  told.length = 0;
  whenUnreachable(() => {});
});

/** A daemon that never answers: the request ends when its own signal does. */
const never = () =>
  ((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    })) as typeof fetch;

describe("what the client says of a request that got no answer", () => {
  test("its own clock running out is slow, and the error says how long it waited", async () => {
    whenUnreachable((how) => told.push(how));
    globalThis.fetch = never();
    const error = await request("/api/control/skills/review", { method: "POST", timeoutMs: 20 }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).message).toBe("Nouride did not answer within 0.02 seconds");
    expect(told).toEqual(["slow"]);
  });

  test("nothing coming back, or a proxy answering for it, is silence", async () => {
    whenUnreachable((how) => told.push(how));
    globalThis.fetch = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await request("/api/control/agents").catch(() => {});
    globalThis.fetch = (async () => new Response("", { status: 504 })) as unknown as typeof fetch;
    await request("/api/control/agents").catch(() => {});
    expect(told).toEqual(["silent", "silent"]);
  });

  test("Nouride's own answer that something else did not answer, or is not set up, is an answer: the page is not told it is away", async () => {
    whenUnreachable((how) => told.push(how));
    const plain = "The list of skills could not be reached. Try again in a moment.";
    for (const status of [424, 501]) {
      globalThis.fetch = (async () => Response.json({ error: "did not answer", plain }, { status })) as unknown as typeof fetch;
      const error = await request("/api/control/skills/hub/popular").catch((err: unknown) => err);
      expect([(error as ApiError).status, (error as ApiError).message]).toEqual([status, plain]);
    }
    expect(told).toEqual([]);
  });

  test("a look at health tells nobody: its silence is how a restart is followed", async () => {
    whenUnreachable((how) => told.push(how));
    globalThis.fetch = never();
    await request("/api/health", { timeoutMs: 20 }).catch(() => {});
    expect(told).toEqual([]);
  });
});

describe("a call whose work takes longer than the client's own seconds", () => {
  async function waitedFor(call: () => Promise<unknown>): Promise<number> {
    let waited = 0;
    const realTimeout = AbortSignal.timeout;
    AbortSignal.timeout = (ms: number) => {
      waited = ms;
      return realTimeout.call(AbortSignal, ms);
    };
    try {
      globalThis.fetch = (async () => Response.json({})) as unknown as typeof fetch;
      await call();
    } finally {
      AbortSignal.timeout = realTimeout;
    }
    return waited;
  }

  test("the weekly review, asked for now, is waited for in minutes", async () => {
    expect(await waitedFor(() => skillsApi.reviewSkills())).toBeGreaterThanOrEqual(10 * 60_000);
  });

  test("a bot's profile is waited for as long as its chat app may take: thirty seconds to take it, ten more to read it back", async () => {
    expect(await waitedFor(() => settingsApi.updateGatewayProfile("telegram:nix", { name: "Nix" }))).toBeGreaterThan(40_000);
  });

  test("a change is waited for longer than a read: given up on, it goes on all the same, and is pressed again", async () => {
    expect(await waitedFor(() => agentsApi.agentFolders("nix"))).toBe(15_000);
    expect(await waitedFor(() => settingsApi.setDailyCostCap(5))).toBe(60_000);
    expect(await waitedFor(() => cronApi.cronDelete("cron_1"))).toBe(60_000);
  });

  /** What the daemon allows itself for each before it answers, in seconds: the page gives up after it, never before. */
  const LONG: [what: string, seconds: number, call: () => Promise<unknown>][] = [
    ["a script tried from its panel", 60, () => cronApi.cronTry({ agentId: "nix", step: { kind: "command", command: "true" } } as never)],
    ["semantic search switched on, its model asked first", 70, () => memoryApi.setMemorySettings({ semantic: { enabled: true } } as never)],
    ["an agent let into a folder", 15 * 60, () => agentsApi.addAgentFolder("nix", "/srv/shop", "write")],
    ["a folder taken away from an agent", 15 * 60, () => agentsApi.removeAgentFolder("nix", "/srv/shop")],
    ["an agent made with a folder", 15 * 60, () => setupApi.createAgent({ id: "nix", display_name: "Nix", system_prompt: "", model: "m", folder: { path: "/srv/shop", access: "write" } })],
    ["what an agent's delete would take, its folders weighed", 80, () => agentToolsApi.agentDeletion("nix")],
    ["an agent deleted, with its account", 5 * 60, () => agentToolsApi.deleteAgent("nix", "nix")],
    ["an ended mission deleted, with its copy of the project", 2 * 60, () => missionsApi.deleteMission("msn_1")],
    ["a skill installed from a hub", 75, () => skillsApi.skillHubInstall("clawhub:pdf")],
    ["a skill looked for in the catalog, then in the hubs", 25, () => skillsApi.skillHubSearch("pdf")],
    ["the skills shown before a search", 25, () => skillsApi.skillHubPopular()],
    ["the size of an export counted", 5 * 60, () => transferApi.exportPlan()],
    ["an update put in place, the new version tried once", 2 * 60, () => updateApi.installUpdate()],
    ["an account's use, asked through its CLI", 30, () => externalAgentsApi.cliAccountUse("codex", "work")],
    ["the accounts of an agent, each asked for its use", 30, () => externalAgentsApi.agentCliLimits("nix")],
    ["a provider's models, from one that may not answer", 15, () => settingsApi.providerModels("openai")],
    ["the models of the first provider", 15, () => setupApi.setupModels()],
    ["the catalog of connectors, which may not answer", 15, () => mcpCatalogApi.mcpCatalog("github")],
  ];
  for (const [what, seconds, call] of LONG) {
    test(`${what}: waited for past the ${seconds} s it may take`, async () => {
      expect(await waitedFor(call)).toBeGreaterThan(seconds * 1000);
    });
  }
});

describe("a knowledge write", () => {
  test("is given as long as an upload: it may wait for another file to be read, its own change already made", async () => {
    globalThis.fetch = (async () => Response.json({ ok: true })) as unknown as typeof fetch;
    const clock = spyOn(AbortSignal, "timeout");
    try {
      await knowledgeApi.writeDocument("house", "router", "text");
      await knowledgeApi.removeDocument("house", "router.md");
      await knowledgeApi.setDocumentTitle("house", "router.md", "Router");
      await knowledgeApi.setDocumentNote("house", "router.md", "The router");
      await knowledgeApi.approvePending("house", "router.md");
      await knowledgeApi.deleteCollection("house");
      expect(clock.mock.calls.map(([ms]) => ms)).toEqual(Array(6).fill(300_000));
    } finally {
      clock.mockRestore();
    }
  });
});
