/**
 * The commands a sleeping agent still has to answer: what it left at work, and what still waits on a person.
 */

import { describe, expect, test } from "bun:test";
import { HookRegistry } from "@/modules/hooks/registry.ts";

function setup(options: { turnInFlight?: boolean } = {}) {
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
