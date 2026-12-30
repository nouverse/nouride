/**
 * The commands a sleeping agent still has to answer: what it left at work, and what still waits on a person.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join, removePath } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { HookRegistry } from "@/modules/hooks/registry.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { tempDir } from "../helpers.ts";
import { eventually } from "../wait.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

function setup(options: { turnInFlight?: boolean; approvals?: SqliteApprovalGate } = {}) {
  let paused = false;
  let running = options.turnInFlight === true;
  const calls: string[] = [];
  const agent = { config: { id: "nova", displayName: "Nova", llm: {}, tools: { enabled: [] } }, skills: [] } as never;
  const hooks = new HookRegistry({
    registry: {
      isPaused: () => paused,
      pause: () => {
        const was = paused;
        paused = true;
        return !was;
      },
      enabled: () => [agent],
    },
    cancelTurn: () => {
      const was = running;
      running = false;
      return was;
    },
    stopBackground: () => (calls.push("stopBackground"), { helpers: 1, asked: [] }),
    approvals: options.approvals,
  } as never);
  const envelope = { gatewayId: "whatsapp:nova", chatId: "1", senderId: "u", chatType: "dm" } as never;
  const run = async (command: string) => (await hooks.run(command, [], agent, envelope)).reply;
  return { run, calls };
}

describe("/stop while the agent sleeps", () => {
  test("stops the helpers left working, and says so", async () => {
    const { run, calls } = setup();
    await run("/sleep");
    expect(await run("/stop")).toBe("Already asleep. Stopped the helper working in the background too.");
    expect(calls).toEqual(["stopBackground"]);
  });

  test("says it cancelled a turn that had not yet reached its next step", async () => {
    const { run } = setup({ turnInFlight: true });
    await run("/sleep");
    expect(await run("/stop")).toBe("Already asleep. Cancelled what I was still doing. Stopped the helper working in the background too.");
  });
});

describe("a question that waits while the agent sleeps", () => {
  test.each([
    ["/approve", "approved", "Approved"],
    ["/deny", "denied", "Denied"],
  ] as const)("%s answers it", async (command, status, word) => {
    const dir = tempDir("asleep-approval");
    cleanup.push(() => removePath(dir));
    const db = await openAndMigrate(join(dir, "test.db"));
    cleanup.push(() => db.close());
    const gate = new SqliteApprovalGate({ db, timeoutMs: 60_000 });
    const asked = gate.request({ agentId: "nova", chatId: "1", gateway: "whatsapp", gatewayId: "whatsapp:nova", senderId: "u", tool: "exec", params: { command: "make" }, reason: "runs a command", grantable: false, autoCoverable: true });
    await eventually(() => gate.pending("nova").length === 1);
    const [waiting] = gate.pending("nova");

    const { run } = setup({ approvals: gate });
    await run("/sleep");
    expect(await run(command)).toBe(`${word} \`${waiting!.id}\`.`);
    expect((await asked).status).toBe(status);
  });
});
