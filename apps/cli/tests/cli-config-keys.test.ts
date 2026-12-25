/**
 * `nouride config get`: what it asks the daemon for, and what a person or an agent reads: the value in force, where it
 * comes from when an agent has none of its own, and what the file says that waits for a restart.
 */

import { describe, expect, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import type { SettingRead } from "@nouride/wire";
import { configKeys } from "../src/commands/config-keys.ts";

const SLOTS: SettingRead = {
  key: "missions.per_agent", agent: "nix", value: 2, set: true, default: null, takes: "a whole number from 1 to 4",
  description: "How many missions this agent may have running at once. More of them share the box.", live: true,
};

function fakeClient(settings: SettingRead[]): Client & { sent: unknown[] } {
  const sent: unknown[] = [];
  return { sent, get: async <T>(path: string) => (sent.push(["GET", path]), { settings } as T) } as unknown as Client & { sent: unknown[] };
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
    if (!String(err).includes("exit 2")) throw err;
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
    expect(said).toContain("a whole number from 1 to 4");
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
