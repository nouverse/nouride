/**
 * Whether a box can hold a coding CLI: with less room for the agents' commands than one CLI's
 * session holds, external agents are not offered — the scan says so and lists none — and a box that will not say what
 * it has is not refused on a number it never gave.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { AgentRegistry } from "@nouride/persona";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { startExternalAgents } from "@/boot/external-agents.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import type { DaemonContext } from "@/commons/context.ts";

const MiB = 1024 * 1024;
const service = (bytes: number, scanned: string[] = []) =>
  new ExternalAgents({
    workspaceDir: () => "/nowhere",
    secretsFor: () => ({}),
    sessions: { load: () => ({}), save: () => {} },
    room: () => bytes,
    scan: async (row) => (scanned.push(row.id), { id: row.id, name: row.name, command: row.command, installed: false, install: row.install, login: false }),
  });

describe("room for a coding CLI", () => {
  test("is enough at a session's measured size and above, not below; unknown is not refused", () => {
    expect(service(300 * MiB).room()).toEqual({ enough: false, bytes: 300 * MiB, needs: 512 * MiB });
    expect(service(512 * MiB).room().enough).toBe(true);
    expect(service(4096 * MiB).room().enough).toBe(true);
    expect(service(0).room().enough).toBe(true);
  });

  test("a box without it asks no CLI its version as the daemon starts; one with it does", () => {
    const timers: ReturnType<typeof setInterval>[] = [];
    const small: string[] = [];
    const roomy: string[] = [];
    timers.push(service(300 * MiB, small).start(), service(4096 * MiB, roomy).start());
    for (const timer of timers) clearInterval(timer);
    expect(small).toEqual([]);
    expect(roomy.length).toBeGreaterThan(0);
  });

  /**
   * Boot's room is the machine as boot read it, the daemon's own cgroup limit among it. It was the machine's whole
   * memory: under a unit capped at 96 MiB on an 8 GB machine a CLI fitted, every installed one was asked its version as
   * the daemon started, and the probes' memory took the daemon down.
   */
  test("at boot it is what the machine read says, the daemon's own limit included", () => {
    const at = (memoryBytes: number, commandsMaxBytes?: number) =>
      startExternalAgents({
        config: { externalClis: {}, daemon: { workspaceDir: "/nowhere", dataDir: "/nowhere/data", orchestrator: "" }, dashboard: { host: "127.0.0.1" } },
        state: { get: () => null, set: () => {}, delete: () => {} },
        machine: { memoryBytes },
        commands: commandsMaxBytes ? { commandsMaxBytes } : {},
      } as never).room();
    expect(at(96 * MiB)).toMatchObject({ enough: false, bytes: 96 * MiB });
    expect(at(8192 * MiB).enough).toBe(true);
    // The agents' commands' own cgroup, where they have one, is what they may hold.
    expect(at(8192 * MiB, 256 * MiB)).toMatchObject({ enough: false, bytes: 256 * MiB });
  });

  test("a box without it is told so by the scan, and offered no CLI", async () => {
    const scanned: string[] = [];
    const app = new Hono();
    const token = "control-token-for-tests-0000000000";
    mountControlRoutes(app, {
      ctx: { config: {}, gateways: new Map(), startedAt: Date.now(), status: "ready", providerErrors: new Map() } as unknown as DaemonContext,
      token,
      registry: { get: () => undefined } as unknown as AgentRegistry,
      externalAgents: service(300 * MiB, scanned),
    } as unknown as ControlDeps);
    const answer = (await (await app.request("/api/control/external-clis", { headers: { "x-nouride-token": token } }, { clientAddress: "203.0.113.10" })).json()) as { room: { enough: boolean; bytes: number; needs: number }; clis: unknown[] };
    expect(answer).toEqual({ room: { enough: false, bytes: 300 * MiB, needs: 512 * MiB }, clis: [] });
    expect(scanned).toEqual([]);
  });
});
