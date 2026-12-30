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
import { knowledgeApi } from "@/commons/lib/api.knowledge";
import { settingsApi } from "@/commons/lib/api.settings";
import { skillsApi } from "@/commons/lib/api.skills";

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
