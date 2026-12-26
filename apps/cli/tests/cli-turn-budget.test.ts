/**
 * `nouride turn-budget`: how long a reply may go without a step, for the daemon and for one agent. It called the number
 * the most one reply may take, and warned of a queue that drops what waits behind a long one: neither is so.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { turnBudget } from "../src/commands/turn-budget.ts";

function fakeClient(): Client & { posts: [string, unknown][] } {
  const posts: [string, unknown][] = [];
  return {
    posts,
    get: async <T>(path: string) =>
      (path === "/policy/turn-seconds"
        ? { turnSeconds: 3600, min: 30, max: 3600, editable: true }
        : { agents: [{ id: "nouva", maxTurnSeconds: 900 }, { id: "nox", maxTurnSeconds: null }] }) as T,
    post: async <T>(path: string, body?: unknown) => (posts.push([path, body]), {}) as T,
  } as Client & { posts: [string, unknown][] };
}

let lines: string[] = [];
let log: ReturnType<typeof spyOn>;
beforeEach(() => {
  lines = [];
  log = spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(String(line ?? "").replace(/\x1b\[[0-9;]*m/g, "")));
});
afterEach(() => log.mockRestore());

describe("nouride turn-budget", () => {
  test("alone, it says what the number is, that work is not cut for being long, and whose is its own", async () => {
    const client = fakeClient();
    await turnBudget(client, []);
    expect(client.posts).toEqual([]);
    expect(lines.slice(0, 4)).toEqual([
      "3600s without a step (the daemon default)",
      "30-3600 allowed; a reply that is still taking steps is not stopped, however long it takes",
      `  ${"nouva".padEnd(16)} 900s`,
      `  ${"nox".padEnd(16)} follows`,
    ]);
  });

  test("a number is the daemon's, with an agent that one's alone, and `follow` takes its own away", async () => {
    const client = fakeClient();
    await turnBudget(client, ["1800"]);
    await turnBudget(client, ["--agent", "nouva", "3600"]);
    await turnBudget(client, ["--agent", "nouva", "follow"]);
    expect(client.posts).toEqual([
      ["/policy/turn-seconds", { turnSeconds: 1800 }],
      ["/agents/nouva/turn-seconds", { turnSeconds: 3600 }],
      ["/agents/nouva/turn-seconds", { turnSeconds: null }],
    ]);
    expect(lines.join("\n")).toContain("daemon default is now 1800s without a step");
    expect(lines.join("\n")).toContain("nouva may go 3600s without a step");
    expect(lines.join("\n")).not.toContain("queue");
  });
});
