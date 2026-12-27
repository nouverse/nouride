/**
 * `nouride config get`, `set` and `reset`: what each asks the daemon for, and what a person or an agent reads: the value
 * in force, where it comes from when an agent has none of its own, what a change made of it, and what the file says that
 * waits for a restart. What an agent runs says which agent, or is not sent.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { AGENT_COMMAND } from "@nouride/shared";
import type { SettingChangedAnswer, SettingRead } from "@nouride/wire";
import { configKeys } from "../src/commands/config-keys.ts";

const SLOTS: SettingRead = {
  key: "missions.per_agent", agent: "nix", value: 2, set: true, default: null, takes: "a whole number from 1 up",
  description: "How many missions this agent may have running at once. More of them share the box.", live: true,
};

function fakeClient(settings: SettingRead[], changed?: SettingChangedAnswer): Client & { sent: unknown[] } {
  const sent: unknown[] = [];
  const get = async (path: string) => (sent.push(["GET", path]), { settings });
  return { sent, get, post: async (path: string, body: unknown) => (sent.push(["POST", path, body]), changed) } as unknown as Client & { sent: unknown[] };
}

/** What the command printed, and what it was refused with instead. */
async function run(client: Client, args: string[]): Promise<{ said: string; refused: string }> {
  const lines: string[] = [];
  const errors: string[] = [];
  const kept = { log: console.log, error: console.error, exit: process.exit };
  console.log = (...parts: unknown[]) => void lines.push(parts.join(" "));
  console.error = (...parts: unknown[]) => void errors.push(parts.join(" "));
  process.exit = ((code?: number) => {
    throw new Error(`exit ${code}`);
  }) as typeof process.exit;
  try {
    await configKeys(client, args);
  } catch (err) {
    if (!/exit [12]$/.test(String(err))) throw err;
  } finally {
    Object.assign(console, { log: kept.log, error: kept.error });
    process.exit = kept.exit;
  }
  return { said: lines.join("\n").replace(/\x1b\[[0-9;]*m/g, ""), refused: errors.join("\n").replace(/\x1b\[[0-9;]*m/g, "") };
}

describe("nouride config get", () => {
  test("one setting whole: its value, what it takes, when a change applies, what it does", async () => {
    const client = fakeClient([SLOTS]);
    const { said } = await run(client, ["get", "missions.per_agent", "--agent", "nix"]);
    expect(client.sent).toEqual([["GET", "/config/settings?key=missions.per_agent&agent=nix"]]);
    expect(said).toContain("missions.per_agent of nix");
    expect(said).toMatch(/value\s+2\n/);
    expect(said).toContain("a whole number from 1 up");
    expect(said).toContain("as it is saved");
    expect(said).toContain("More of them share the box.");
  });

  test("an agent with none of its own: the install's, named; and what waits for a restart, beside what is in force", async () => {
    expect((await run(fakeClient([{ ...SLOTS, set: false, follows: "missions.per_agent" }]), ["get", "missions.per_agent", "--agent=nix"].flatMap((word) => word.split("=")))).said).toContain("2 (the install's missions.per_agent: nix has none of its own)");
    const { agent: _agent, ...install } = SLOTS;
    const waiting = await run(fakeClient([{ ...install, key: "cron.max_jobs", value: 50, waiting: { value: 7 }, live: false }]), ["get", "cron.max_jobs"]);
    expect(waiting.said).toContain("50 (7 after a restart: it is in the file already)");
    expect(waiting.said).toContain("after a restart");
  });

  test("a table: each setting on a line of its own, with the first sentence of what it does", async () => {
    const { said } = await run(fakeClient([SLOTS, { ...SLOTS, key: "missions.limit_hours", value: null }]), ["get", "missions", "--agent", "nix"]);
    expect(said).toContain("missions.per_agent  2");
    expect(said).toContain("missions.limit_hours  not set");
    expect(said).not.toContain("More of them share the box.");
  });

  test("no key, or two of them: how to ask, and nothing asked of the daemon", async () => {
    const client = fakeClient([SLOTS]);
    expect((await run(client, ["get"])).refused).toContain("Usage: nouride config get <key> [--agent <id>]");
    expect((await run(client, ["get", "missions.per_agent", "missions.max_running"])).refused).toContain("one setting at a time");
    expect(client.sent).toEqual([]);
  });
});

describe("nouride config set and reset", () => {
  const { agent: _agent, ...INSTALLS } = SLOTS;
  const HANDED = ["NOURIDE_AGENT_ID", "NOURIDE_APPROVAL_ID", AGENT_COMMAND];
  const before = Object.fromEntries(HANDED.map((name) => [name, process.env[name]]));
  const runBy = (env: Record<string, string>) => {
    for (const name of HANDED) delete process.env[name];
    Object.assign(process.env, env);
  };
  afterEach(() => {
    runBy({});
    for (const [name, value] of Object.entries(before)) if (value !== undefined) process.env[name] = value;
  });

  test("one changed: what is sent, and what it is now and was", async () => {
    runBy({});
    const client = fakeClient([], { setting: { ...SLOTS, value: 4 }, was: 2 });
    const { said } = await run(client, ["set", "missions.per_agent", "4", "--agent", "nix"]);
    expect(client.sent).toEqual([["POST", "/config/settings", { action: "set", key: "missions.per_agent", value: "4", agent: "nix" }]]);
    expect(said).toBe("missions.per_agent of nix is 4 now. It was 2.");
  });

  test("what to know beside the new value is said under it", async () => {
    runBy({});
    const { said } = await run(fakeClient([], { setting: { ...SLOTS, value: 10 }, was: 2, caution: "This machine runs at most 3 missions at once across every agent. More run once missions.max_running is raised." }), ["set", "missions.per_agent", "10", "--agent", "nix"]);
    expect(said).toBe("missions.per_agent of nix is 10 now. It was 2.\n! This machine runs at most 3 missions at once across every agent. More run once missions.max_running is raised.");
  });

  test("one put back: to the install's or to its default, and one that waits for a restart says how to", async () => {
    runBy({});
    expect((await run(fakeClient([], { setting: { ...SLOTS, value: 1, set: false, follows: "missions.per_agent" }, was: 2 }), ["reset", "missions.per_agent", "--agent", "nix"])).said).toBe("missions.per_agent of nix is back to the install's: 1. It was 2.");
    expect((await run(fakeClient([], { setting: { ...INSTALLS, value: null, set: false }, was: 2 }), ["reset", "missions.per_agent"])).said).toBe("missions.per_agent is back to its default: not set. It was 2.");
    const waiting = { setting: { ...INSTALLS, key: "cron.max_jobs", value: 50, waiting: { value: 7 }, live: false }, was: 50 };
    expect((await run(fakeClient([], waiting), ["set", "cron.max_jobs", "7"])).said).toBe("cron.max_jobs is saved as 7, and waits for a restart: it is 50 until then. `nouride restart` restarts Nouride.");
  });

  test("run by an agent's `nouride` tool: which agent and on which yes go with it", async () => {
    runBy({ [AGENT_COMMAND]: "1", NOURIDE_AGENT_ID: "nouva", NOURIDE_APPROVAL_ID: "apr_1" });
    const client = fakeClient([], { setting: { ...SLOTS, value: 4 }, was: 2 });
    await run(client, ["set", "missions.per_agent", "4", "--agent", "nix"]);
    expect(client.sent).toEqual([["POST", "/config/settings", { action: "set", key: "missions.per_agent", value: "4", agent: "nix", asker: "nouva", approval: "apr_1" }]]);
  });

  test("run by an agent any other way: refused, and nothing is sent", async () => {
    runBy({ [AGENT_COMMAND]: "1" });
    const client = fakeClient([SLOTS], { setting: SLOTS, was: 2 });
    for (const args of [["set", "missions.per_agent", "4"], ["reset", "missions.per_agent"]]) expect((await run(client, args)).refused).toContain("An agent changes a setting with its `nouride` tool, which asks a person first");
    expect(client.sent).toEqual([]);
    // Reading one asks nobody.
    await run(client, ["get", "missions.per_agent"]);
    expect(client.sent).toHaveLength(1);
  });

  test("a word too many or too few, or a flag it does not take: how to write it, and nothing is sent", async () => {
    runBy({});
    const client = fakeClient([]);
    for (const args of [["set", "missions.per_agent"], ["set", "missions.per_agent", "4", "missions.max_running", "9"], ["set", "missions.per_agent", "4", "--yes"], ["reset"], ["reset", "missions.per_agent", "4"]]) {
      expect((await run(client, args)).refused).toContain(`Usage: nouride config ${args[0]} <key>`);
    }
    expect(client.sent).toEqual([]);
  });
});
