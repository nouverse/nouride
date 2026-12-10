/**
 * A recursive delete outside the workspace at `balanced`, through a real turn's `exec`. Where the agents run as the
 * daemon's user (Docker, macOS, an install without the helper) nothing below the daemon stops it, and a run on such an
 * install removed a folder outside the workspace with `rm -rf` and asked nobody: there it is `shared-delete`, which
 * `balanced` asks. Where each agent runs as its own user the file permissions stand below it, and `balanced` answers it
 * by itself, as before. Setup writes `balanced` into every new pack with words that must say the same.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { dirExists, runAgentCommandsThrough } from "@nouride/runtime";
import type { ApprovalRequest } from "@nouride/shared";
import type { ApprovalGate, ApprovalOutcome } from "@/modules/tools/approval.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

let bench: Bench | undefined;
afterEach(() => {
  runAgentCommandsThrough(null);
  bench?.dispose();
  bench = undefined;
});

/** Every question put to a person, each answered no: what it asked is kept, and nothing asked runs. */
class Refusing implements ApprovalGate {
  readonly available = true;
  readonly asked: { hardlineClass?: string; reason: string }[] = [];
  async request(ask: { hardlineClass?: string; reason: string }): Promise<ApprovalOutcome> {
    this.asked.push({ ...(ask.hardlineClass ? { hardlineClass: ask.hardlineClass } : {}), reason: ask.reason });
    return { status: "denied", by: "test" };
  }
  pending(): ApprovalRequest[] {
    return [];
  }
  expireAll(): number {
    return 0;
  }
}

/** A turn at `balanced` whose model runs `rm -rf` on a folder beside the workspace; what was asked, and whether it is gone. */
async function deleteBesideWorkspace() {
  const gate = new Refusing();
  const gateway = new FakeGateway();
  // Read by the provider as the turn asks for it, so it is written once the workspace is known.
  const script: { text?: string; toolCalls?: { id: string; name: string; args: unknown }[] }[] = [];
  bench = await pipelineBench({
    gateways: [gateway],
    agentToml: '[agent]\napprovals = "balanced"\n\n[llm]\nprovider = "test"\n\n[tools]\nenabled = ["exec"]\n',
    turns: script,
    deps: { approvals: gate },
  });
  // Spelled with `..`, so the command does not show where it lands: outside the workspace, beside it.
  const victim = `${bench.config.daemon.workspaceDir}/../victim`;
  mkdirSync(victim, { recursive: true });
  script.push({ toolCalls: [{ id: "c1", name: "exec", args: { command: ["rm", "-rf", victim] } }] }, { text: "done" });
  bench.pipeline.setTools(createBuiltinTools({ security: bench.config.security }));
  bench.pipeline.attach();
  gateway.receive(envelope({ id: "m1", timestamp: Date.now(), text: "clear the old folder" }));
  await bench.pipeline.idle();
  return { gate, gone: !dirExists(victim) };
}

describe("a recursive delete outside the workspace at balanced", () => {
  test("asks where the agents share the daemon's user, and nothing is deleted when the answer is no", async () => {
    const run = await deleteBesideWorkspace();
    expect(run.gate.asked.map((ask) => ask.hardlineClass)).toEqual(["shared-delete"]);
    expect(run.gate.asked[0]!.reason).toContain("nothing else stops it");
    expect(run.gone).toBe(false);
  });

  test("runs unasked where each agent runs as its own user, as before", async () => {
    // Commands through a stand-in for the helper: the same user, but the daemon takes them for each agent's own.
    runAgentCommandsThrough({ prefix: (agent) => ["env", `NR_AGENT=${agent}`], put: () => [], putUnder: () => [], getUnder: () => [] });
    const run = await deleteBesideWorkspace();
    expect(run.gate.asked).toEqual([]);
    expect(run.gone).toBe(true);
  });
});
