/**
 * What a mission is told of the call a restart cut its turn off in. Its next turn starts from its page and reads no
 * history, and only the turns lost in a crash were read for it: after a planned restart in the middle of a deploy or a
 * delete the mission was told of neither, went on from its page, and could do it a second time.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { sessionIdFor, type Tool } from "@nouride/shared";
import { cutInMission } from "@/boot/durable.ts";
import { stopTurns } from "@/boot/interrupted.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { eventually } from "../wait.ts";
import { missionBench } from "./turn-bench.ts";

let opened: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of opened) await close();
  opened = [];
});

/** A mission whose agent is running `command` as the daemon goes down, which stops it. What the next boot reads is `cut`. */
async function stoppedIn(command: string) {
  const at = await missionBench({ turns: [{ toolCalls: [{ id: "c1", name: "exec", args: { command } }] }, { text: "never asked for" }], enabled: ["exec"] });
  opened.push(at.dispose);
  const exec: Tool = {
    requiresApproval: false,
    definition: { name: "exec", description: "runs a command", parameters: { type: "object", properties: {} } },
    execute: (_args, { signal }) => {
      void stopTurns({ pipeline: at.bench.pipeline, pauseMs: 0, abortMs: 5_000 });
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true }));
    },
  };
  at.bench.pipeline.setTools(new Map([["exec", exec]]));
  const { mission, record, cut } = await ran(at, "interrupted");
  return { ...at, record, cut, kept: () => new MissionStore(at.bench.db).get(mission)! };
}

/** Its mission started, and its first turn ended as `status`. */
async function ran(at: Awaited<ReturnType<typeof missionBench>>, status: "interrupted" | "done") {
  const mission = at.start();
  const key = { agentId: "nouva", gatewayId: MISSION_GATEWAY_ID, chatId: mission };
  const record = () => at.bench.turns.latestForSession(sessionIdFor(key));
  await eventually(() => record()?.status === status, 5_000, `the mission's turn ${status}`);
  await at.bench.pipeline.idle();
  return { mission, record, cut: () => cutInMission(at.bench, key) };
}

describe("a mission after a planned restart", () => {
  test("in the middle of a deploy: the call is read from its conversation, by every boot until a turn of it has run", async () => {
    const at = await stoppedIn("./deploy.sh");
    const deploy = [{ name: "exec", arguments: { command: "./deploy.sh" } }];
    expect(at.cut()).toEqual(deploy);
    expect(at.cut()).toEqual(deploy);
    // Its log promises nothing about a quarter of an hour: a mission goes on however long the daemon was down.
    expect(at.record()!.reply).toEndWith("Cut off: `exec ./deploy.sh` (it may have partly run). Everything I did is kept.");
  });

  test("in the middle of a delete: it waits for its person, and is not asked about again once they said to go on", async () => {
    const at = await stoppedIn("rm -rf /srv/site-old");
    at.missions().afterRestart(new Set(), () => at.cut());
    expect(at.kept()).toMatchObject({ status: "waiting", waitKind: "unknown_outcome", reason: "exec rm -rf /srv/site-old", resumes: 0 });
    // Its person said so, and the daemon went down again before the turn that takes it up.
    expect(at.cut()).toEqual([]);
  });

  test("with its turn ended before the daemon went down: nothing was cut off", async () => {
    const at = await missionBench({ turns: [{ text: "Counted." }] });
    opened.push(at.dispose);
    expect((await ran(at, "done")).cut()).toEqual([]);
  });
});
