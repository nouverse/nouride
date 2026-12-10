/**
 * `/status`'s list in words (`hooks/builtins/running.ts`): the rows a conversation has running, a line each, under the
 * state line. The rows of real jobs and missions, and the same rows on the dashboard's route, are
 * `pipeline/running-here.test.ts`; this holds the words a row is said in, and that an agent a coding CLI answers says
 * them too, whose `/status` is written apart from a model's.
 */

import { describe, expect, test } from "bun:test";
import type { RunningJob } from "@nouride/wire";
import { runningSaid } from "@/modules/hooks/builtins/running.ts";
import { sessionHooks } from "@/modules/hooks/builtins/session.ts";
import type { HookContext } from "@/modules/hooks/registry.ts";

const status = sessionHooks.find((hook) => hook.command === "/status")!;
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const nameOf = (id: string) => (id === "nox" ? "Nox" : id);
const row = (more: Partial<RunningJob> & Pick<RunningJob, "id" | "command">): RunningJob => ({ startedAt: NOW - 5 * MINUTE, ...more });

function ctx(options: { external: boolean; rows: RunningJob[]; elsewhere: number; artifact?: string }): HookContext & { asked: string[] } {
  const asked: string[] = [];
  return {
    agent: { config: { id: "nix", displayName: "Nix", llm: { model: "test-model", provider: "test" }, ...(options.external ? { external: { cli: "claude-code" } } : {}) } },
    gatewayId: "telegram:nix",
    chatId: "555",
    envelope: { gateway: "telegram", gatewayId: "telegram:nix", chatId: "555", chatType: "dm" },
    deps: {
      registry: { status: () => "running", get: (id: string) => (id === "nox" ? { config: { displayName: "Nox" } } : undefined) },
      sessions: { load: () => ({ id: "ses_1", startedAt: 0, messages: [] }), activeArtifact: (id: string) => (id === "ses_1" ? (options.artifact ?? null) : null) },
      modelOverrides: { get: () => undefined },
      daemon: { startedAt: Date.now(), version: "test" },
      agentStatus: () => ({ activity: "working", working: [], jobs: 2, missions: 1, missionsWaiting: 0, waiting: 0, unavailable: null }),
      runningHere: (agentId: string, gatewayId: string, chatId: string) => (asked.push(`${agentId}|${gatewayId}|${chatId}`), { rows: options.rows, elsewhere: options.elsewhere }),
      answering: () => ({ cli: "Claude Code", running: null, model: { name: "Opus", by: "cli" }, context: { used: 1, size: 2 } }),
    },
    asked,
  } as unknown as HookContext & { asked: string[] };
}

describe("/status says what the chat it was asked in has running", () => {
  test("under its state line, for this chat by its connection and its id, on a model and on a coding CLI alike", async () => {
    const rows = [row({ id: "job_1", kind: "command", command: "bun run build" }), row({ id: "job_2", kind: "ask", command: "ask nox: Which step failed?", agentId: "nox", task: "Which step failed?", state: "needs you" })];
    for (const external of [false, true]) {
      const c = ctx({ external, rows, elsewhere: 2 });
      const lines = ((await status.handler(c)).reply ?? "").split("\n");
      expect(lines.slice(1, 6)).toEqual([
        "State: working (2 jobs, 1 mission)",
        "Running from this chat (2):",
        expect.stringMatching(/^- A command · \d+[smhd][ \dm]*: `bun run build`$/),
        expect.stringMatching(/^- Nox, asked · \d+[smhd][ \dm]* · needs you: Which step failed\?$/),
        "And 2 more from other chats.",
      ]);
      expect(c.asked).toEqual(["nix|telegram:nix|555"]);
    }
  });

  test("the conversation's active artifact, in one line under what runs, where it points at one", async () => {
    const reply = (await status.handler(ctx({ external: false, rows: [], elsewhere: 0, artifact: "artifacts/menu/index.html" }))).reply ?? "";
    expect(reply.split("\n").slice(1, 4)).toEqual(["State: working (2 jobs, 1 mission)", "Active artifact: artifacts/menu/index.html", "Model: test-model"]);
  });

  test("nothing running here or elsewhere adds no line", async () => {
    const reply = (await status.handler(ctx({ external: false, rows: [], elsewhere: 0 }))).reply ?? "";
    expect(reply.split("\n").slice(1, 3)).toEqual(["State: working (2 jobs, 1 mission)", "Model: test-model"]);
  });
});

describe("a row in words", () => {
  const said = (rows: RunningJob[], elsewhere = 0) => runningSaid({ rows, elsewhere }, nameOf, NOW);

  test("each kind by what it is, since when, and how it stands", () => {
    expect(
      said([
        row({ id: "j1", kind: "command", command: "bun run build" }),
        row({ id: "j2", kind: "command", command: "bun run dev", service: true, startedAt: NOW - 26 * 60 * MINUTE }),
        row({ id: "j3", kind: "helper", command: "helper: Check the links", task: "Check the links", state: "working" }),
        row({ id: "w1", kind: "ask", command: "ask nox: Deployed?", agentId: "nox", task: "Deployed?", state: "done", waited: true }),
        row({ id: "w2", kind: "helper", command: "helper: Read the log", task: "Read the log", state: "failed", waited: true }),
        row({ id: "m1", kind: "mission", command: "Tidy the old logs", state: "needs you" }),
        row({ id: "m2", kind: "mission", command: "Sort the photos", draft: true }),
      ]),
    ).toEqual([
      "Running from this chat (7):",
      "- A command · 5m: `bun run build`",
      "- A server · 1d · serves until stopped: `bun run dev`",
      "- A helper · 5m · working: Check the links",
      "- Nox, asked · 5m · done: Deployed?",
      "- A helper · 5m · failed: Read the log",
      "- A mission · 5m · needs you: Tidy the old logs",
      "- A mission · 5m · a draft, not started: Sort the photos",
    ]);
  });

  test("a command's line cannot end its own code, and a long goal is cut to a line", () => {
    const [, command, helper] = said([
      row({ id: "j1", kind: "command", command: "echo `date` > out.txt" }),
      row({ id: "j2", kind: "helper", command: "helper: x", task: `Read every log of the last week\nand say ${"which service failed and why, ".repeat(8)}` }),
    ]);
    expect(command).toBe("- A command · 5m: `echo 'date' > out.txt`");
    expect(helper!.length).toBeLessThanOrEqual("- A helper · 5m · working: ".length + 100);
    expect(helper).toMatch(/^- A helper · 5m · working: Read every log of the last week and say which service failed .*…$/);
  });

  test("other chats' work is a number: at the foot of this chat's list, or alone", () => {
    expect(said([row({ id: "j1", kind: "command", command: "make" })], 3).at(-1)).toBe("And 3 more from other chats.");
    expect(said([], 3)).toEqual(["Running from other chats: 3"]);
    expect(said([], 0)).toEqual([]);
  });
});
