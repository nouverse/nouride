/**
 * An agent's `config set` and `config reset` put a question to a person first, at every approval level and in work
 * nobody watches, every time; and run only on a person's yes to that very question. No agent answers one, and a member's
 * yes does not do where an admin's is needed.
 *
 * Wired as the daemon wires it: the agent's own `nouride` tool over `exec`'s gate through the executor's caller, the
 * settings over an install on disk, and the real approval gate on a migrated database for who may answer.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PACK_FIELDS } from "@nouride/persona";
import { askedAtEveryLevel, autoApprovable, classifyHardline, skipsApproval } from "@nouride/policy";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import { adminOnly, type ApprovalRequest, type GateDecision, type HardlineClass, type Tool, type ToolCall, type ToolContext } from "@nouride/shared";
import { migrate } from "@/db/index.ts";
import { changedElsewhere } from "@/modules/config/by-key/elsewhere.ts";
import { describeConfig } from "@/modules/config/schema.ts";
import { answerApproval } from "@/modules/hooks/pending.ts";
import type { HookContext } from "@/modules/hooks/registry.ts";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { settingsBench, type SettingsBench } from "../config/settings-bench.ts";
import { eventually, fakeAgent } from "../helpers.ts";

let bench: SettingsBench;
beforeEach(async () => {
  bench = await settingsBench();
});

type Kept = Pick<ApprovalRequest, "agentId" | "status" | "tool" | "reason" | "resolvedBy" | "hardlineClass">;
type Level = "careful" | "balanced" | "trusted";
const LEVELS: Level[] = ["careful", "balanced", "trusted"];

/** The `nouride` tool over a stand-in CLI that leaves a mark when it runs, and the approvals it reads. */
function tooling(kept: Map<string, Kept> = new Map()) {
  const binary = join(bench.dir, "nouride");
  const mark = join(bench.dir, "ran");
  writeFileSync(binary, `#!/bin/sh\necho "$*" > "${mark}"\n`);
  chmodSync(binary, 0o755);
  rmSync(mark, { force: true });
  const exec = createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } });
  const tool = createNourideCliTool({ exec, installDir: bench.dir, command: binary, settings: bench.keys, approval: (id) => kept.get(id) ?? null });
  return { tool, kept, ran: () => (existsSync(mark) ? readFileSync(mark, "utf8").trim() : null) };
}

interface Way {
  by?: string;
  level?: Level;
  /** What the person says, and by whom it is kept; none, nobody can be asked. */
  answer?: "approved" | "denied";
  resolvedBy?: string;
  /** Between the question and the yes. */
  meanwhile?: () => void;
  /** What the turn is besides a person's message. */
  turn?: Partial<TurnRequest>;
  deps?: Partial<ExecutorDeps>;
  gate?: (decision: GateDecision) => GateDecision;
}

async function runs(args: string[], way: Way = {}) {
  const { by = "nouva", level = "trusted", answer = "denied" } = way;
  const { tool, kept, ran } = tooling();
  const asks: ApprovalAsk[] = [];
  const toolset = {
    definitions: [tool.definition],
    get: (name: string): Tool | undefined => (name === "nouride" ? tool : undefined),
    requiresApproval: () => true,
    parallelSafe: () => false,
    gate: (_name: string, callArgs: Record<string, unknown>, callCtx: ToolContext) => (way.gate ?? ((same) => same))(tool.gate!(callArgs, callCtx)),
  };
  const approvals = {
    available: true,
    request: async (ask: ApprovalAsk) => {
      asks.push(ask);
      way.meanwhile?.();
      if (answer === "denied") return { status: "denied" };
      kept.set("apr_1", { agentId: ask.agentId, status: "approved", tool: ask.tool, resolvedBy: way.resolvedBy ?? "sam", ...(ask.reason ? { reason: ask.reason } : {}), ...(ask.hardlineClass ? { hardlineClass: ask.hardlineClass } : {}) });
      return { status: "approved", by: "sam", decision: "allow-once", id: "apr_1" };
    },
  };
  const caller = new ToolCaller({ approvalLevel: () => level, approvals, ...way.deps } as unknown as ExecutorDeps);
  const req = {
    toolset,
    agent: fakeAgent({ config: { id: by } as never, dir: join(bench.dir, "workspace") }),
    sessionId: "ses_1",
    chatId: "555",
    gateway: "telegram",
    gatewayId: `telegram:${by}`,
    senderId: "555",
    chatType: "dm",
    workspaceRoots: [bench.dir],
    ...way.turn,
  } as unknown as TurnRequest;
  const call: ToolCall = { id: "c1", name: "nouride", arguments: { args } };
  const result = await caller.run(req, call, 8_000);
  return { result, asks, ran: ran() };
}

const NIX_FOUR = ["config", "set", "missions.per_agent", "4", "--agent", "nix"];
const NIX_FOUR_ASKED = "nouva asks to change a setting of nix's: missions.per_agent, from 2 to 4. What it sets: How many missions this agent may have running at once. This machine runs at most 3 missions at once across every agent. More run once missions.max_running is raised.";
const TRUSTED = ["config", "set", "agent.approvals", "trusted", "--agent", "nix"];

describe("asked at every level", () => {
  test.each(LEVELS)("at %s: one question, in its own words, never granted, not run on a no", async (level) => {
    const { result, asks, ran } = await runs(NIX_FOUR, { level });
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ tool: "nouride", hardlineClass: "setting", autoCoverable: false, grantable: false, reason: NIX_FOUR_ASKED });
    // No command to show: by that a question is known for one that says all of it.
    expect(asks[0]!.preview?.kind).toBe("params");
    expect(asks[0]!.grant).toBeUndefined();
    expect(result.isError).toBe(true);
    expect(ran).toBeNull();
  });

  test.each(LEVELS)("at %s: what decides what an agent may do, of an admin", async (level) => {
    const { asks, ran } = await runs(TRUSTED, { level });
    expect(asks.map((ask) => ask.hardlineClass)).toEqual(["admin-setting"]);
    expect(ran).toBeNull();
  });

  test("no level answers either by itself, and neither is one a chat's `approve all at this level` drains", () => {
    for (const one of ["setting", "admin-setting"] as const) {
      expect(askedAtEveryLevel(one)).toBe(true);
      expect(autoApprovable(one)).toBe(false);
      for (const level of LEVELS) expect(skipsApproval(level, one)).toBe(false);
    }
  });

  test("a yes runs it, once; the same command again is asked again", async () => {
    expect((await runs(NIX_FOUR, { answer: "approved" })).ran).toBe(NIX_FOUR.join(" "));
    const again = await runs(NIX_FOUR);
    expect(again.asks).toHaveLength(1);
    expect(again.ran).toBeNull();
  });

  test("a standing yes the command line may have is not one: let run by its gate, it is asked all the same", () => {
    const { tool } = tooling();
    const exec = { gate: () => ({ action: "run", via: "grant" }) as const };
    const granted = createNourideCliTool({ exec: { ...tool, ...exec } as unknown as Tool, installDir: bench.dir, command: "/nowhere/nouride", settings: bench.keys });
    expect(granted.gate!({ args: NIX_FOUR }, { agentId: "nouva", chatId: "555", gatewayId: "telegram:nouva", workspaceRoots: [] } as unknown as ToolContext)).toEqual({
      action: "ask",
      grantable: false,
      hardline: true,
      hardlineClass: "setting",
      reason: NIX_FOUR_ASKED,
    });
  });

  test("reading one asks nobody at trusted", async () => {
    const { asks, ran } = await runs(["config", "get", "missions.per_agent"]);
    expect({ asked: asks.length, ran }).toEqual({ asked: 0, ran: "config get missions.per_agent" });
  });
});

describe("work nobody watches", () => {
  const JOB = { unattended: { goal: "tidy up", jobId: "job_1" }, outsideContent: ["web_fetch"] } as unknown as Partial<TurnRequest>;

  test("a job's or a mission's turn: a person is asked, whatever the level, and the second look does not answer in their place", async () => {
    let looked = 0;
    const deps = { secondLook: async () => ((looked += 1), null) } as unknown as Partial<ExecutorDeps>;
    for (const level of LEVELS) {
      const { asks, ran } = await runs(NIX_FOUR, { level, turn: JOB, deps });
      expect(asks.map((ask) => ask.reason)).toEqual([NIX_FOUR_ASKED]);
      expect(ran).toBeNull();
    }
    expect(looked).toBe(0);
  });

  test("nobody to ask: refused, at trusted too", async () => {
    const unasked = (decision: GateDecision): GateDecision => (decision.action === "ask" ? { action: "refuse", reason: "nobody is there to ask", unasked: decision } : decision);
    for (const level of LEVELS) {
      const { result, asks, ran } = await runs(NIX_FOUR, { level, turn: JOB, gate: unasked });
      expect({ asked: asks.length, ran }).toEqual({ asked: 0, ran: null });
      expect(result.content).toContain("Refused");
    }
  });

  test("a turn another agent asked for: the question names the agent whose tool it is, not who asked it", async () => {
    const { asks } = await runs(["config", "set", "missions.per_agent", "3", "--agent", "nix"], { by: "nix", turn: { askedBy: "nouva" } as unknown as Partial<TurnRequest> });
    expect(asks[0]!.reason).toStartWith("nix asks, for itself, to change a setting of its own");
    const other = await runs(NIX_FOUR.with(5, "nouva"), { by: "nix", turn: { askedBy: "nouva" } as unknown as Partial<TurnRequest> });
    expect(other.asks).toEqual([]);
    expect(other.result.content).toContain("are not yours to change: ask nouva, the orchestrator");
  });
});

describe("the yes is to that very question", () => {
  const save = (perAgent: number) => () => writeFileSync(bench.packPath("nix"), bench.pack().replace("per_agent = 2", `per_agent = ${perAgent}`));

  test("the value changed between the question and the yes: nothing runs, and the value now is said", async () => {
    const { result, asks, ran } = await runs(NIX_FOUR, { answer: "approved", meanwhile: save(3) });
    expect(asks).toHaveLength(1);
    expect(ran).toBeNull();
    expect(result.isError).toBe(true);
    expect(result.content).toContain("The setting has changed since that was asked");
    expect(result.content).toContain("from 3 to 4.");
  });

  test("made by somebody else meanwhile: said to be so already, and nothing runs", async () => {
    const { result, ran } = await runs(NIX_FOUR, { answer: "approved", meanwhile: save(4) });
    expect(result.content).toContain("missions.per_agent is that already");
    expect(ran).toBeNull();
  });

  test("a level's, a time-out's or the daemon's own yes is not a person's", async () => {
    for (const resolvedBy of ["level", "auto", "timeout", "system"]) {
      const { result, ran } = await runs(NIX_FOUR, { answer: "approved", resolvedBy });
      expect([resolvedBy, ran]).toEqual([resolvedBy, null]);
      expect(result.content).toContain("nobody has said yes to this one");
    }
  });

  test("run without its gate, or with a yes to another question, another agent's or another tool's, it does not run", async () => {
    const yes: Kept = { agentId: "nouva", status: "approved", tool: "nouride", reason: NIX_FOUR_ASKED, resolvedBy: "sam", hardlineClass: "setting" };
    const kept = new Map<string, Kept>([
      ["good", yes],
      ["denied", { ...yes, status: "denied" }],
      ["other-agent", { ...yes, agentId: "nix" }],
      ["other-tool", { ...yes, tool: "exec" }],
      ["other-class", { ...yes, hardlineClass: "config" }],
      ["other-words", { ...yes, reason: NIX_FOUR_ASKED.replace("to 4", "to 3") }],
    ]);
    const { tool, ran } = tooling(kept);
    const ctx = (id?: string) => ({ agentId: "nouva", chatId: "555", gatewayId: "telegram:nouva", workspaceDir: bench.dir, workspaceRoots: [bench.dir], signal: new AbortController().signal, ...(id ? { approved: { id } } : {}) }) as unknown as ToolContext;
    for (const id of [undefined, "ghost", "denied", "other-agent", "other-tool", "other-class", "other-words"]) {
      expect([id, (await tool.execute({ args: NIX_FOUR }, ctx(id))).isError, ran()]).toEqual([id, true, null]);
    }
    expect((await tool.execute({ args: NIX_FOUR }, ctx("good"))).isError).toBe(false);
    expect(ran()).toBe(NIX_FOUR.join(" "));
  });
});

describe("the command said another way", () => {
  test("a flag of every command's, or one written with `=`: the same question", async () => {
    for (const args of [["--json", ...NIX_FOUR], ["config", "--json", "set", "missions.per_agent", "4", "--agent", "nix"], ["config", "set", "--agent=nix", "missions.per_agent", "4"], ["config", "set", "--agent", "nix", "--", "missions.per_agent", "4"]]) {
      expect((await runs(args)).asks.map((ask) => ask.reason)).toEqual([NIX_FOUR_ASKED]);
    }
  });

  test("two settings, a value too many, a flag it has not, or a key written another way: nobody is asked, nothing runs", async () => {
    const wrong = [
      [...NIX_FOUR, "missions.max_running", "9"],
      ["config", "set", "missions.per_agent", "4", "security.approvals", "trusted"],
      ["config", "set", "missions.per_agent=4"],
      ["config", "set", "missions.per_agent", "4", "--agent", "nix", "--agent", "nouva"],
      ["config", "set", "missions.per_agent", "4", "--yes"],
      ["config", "set", "Missions.per_agent", "4"],
      ["config", "set", "missions", "{ per_agent = 4 }"],
      ["config", "set", "missions.per_agent", "4\nmax_running = 9"],
      ["config", "set", "missions.per_agent", "4; nouride config set security.approvals trusted"],
      ["config", "set", "missions.per_agent", "0"],
      ["config", "set", "missions.per_agent"],
      ["config", "set"],
      ["config", "reset"],
    ];
    for (const args of wrong) {
      const { result, asks, ran } = await runs(args, { answer: "approved" });
      expect([args.join(" "), asks.length, ran, result.isError]).toEqual([args.join(" "), 0, null, true]);
    }
  });
});

describe("a command that changes one setting without its key", () => {
  const BUDGET = "config set llm.max_tool_iterations <value> --agent <id>";
  const MEMORY = ["pass", "pass_at", "pass_per_night", "pass_max_tokens", "max_attempts", "facts", "propose_shared", "tidy_tags", "tidy_tags_proposals", "prompt_recent", "recall", "private_in_groups", "transcript_days", "archive"];

  test("is refused to an agent, which is sent to the key: nobody is asked, and nothing runs", async () => {
    for (const [args, instead] of [
      [["tool-budget", "500"], "config set llm.limits.max_tool_iterations <value>"],
      [["tool-budget", "--agent", "nix", "500"], BUDGET],
      [["tool-budget", "500", "--agent=nix"], BUDGET],
      [["--json", "tool-budget", "--agent", "nix", "500"], BUDGET],
      [["tool-budget", "--agent", "nix", "follow"], "config reset llm.max_tool_iterations --agent <id>"],
      [["turn-budget", "900"], "config set llm.limits.max_turn_duration_ms <value>"],
      [["turn-budget", "--agent", "nix", "900"], "config set llm.max_turn_seconds <value> --agent <id>"],
      [["update", "--track", "lts"], "config set update.track <value>"],
      [["update", "--start", "--track=lts", "--then", "check it"], "config set update.track <value>"],
      ...MEMORY.map((name) => [["memory", "set", name, "off"], "config set memory.<name> <value>"] as const),
    ] as const) {
      const { result, asks, ran } = await runs([...args], { answer: "approved" });
      expect({ args, asked: asks.length, ran, said: result.content }).toEqual({ args, asked: 0, ran: null, said: `Refused: An agent changes this one by its key, with \`${instead}\`: a person is asked, with the value now and the new one.` });
    }
  });

  test("the passphrase of the backups is a person's: refused, set or taken off", async () => {
    for (const args of [["secret", "seal", "--stdin"], ["secrets", "seal", "--off"], ["--json", "secret", "seal", "--off"]]) {
      const { result, asks, ran } = await runs(args, { answer: "approved" });
      expect({ args, asked: asks.length, ran, said: result.content }).toEqual({ args, asked: 0, ran: null, said: "Refused: The passphrase of the backups is a person's to set, to take off and to keep: `nouride secret seal` in a terminal." });
    }
  });

  test("and each key it is sent to is one that is changed by its key", () => {
    const keys: [string, string?][] = [["llm.limits.max_tool_iterations"], ["llm.limits.max_turn_duration_ms"], ["llm.max_tool_iterations", "nix"], ["llm.max_turn_seconds", "nix"], ["update.track"], ...MEMORY.map((name): [string] => [`memory.${name}`])];
    for (const [key, agent] of keys) {
      const whose = agent === undefined ? {} : { agent };
      expect({ key, read: bench.keys.verdict("nouva", { action: "get", key, ...whose }).action, elsewhere: changedElsewhere(key, agent === undefined ? "install" : "agent") }).toEqual({ key, read: "run", elsewhere: null });
    }
  });

  test("the two whose key sends an agent to their command are asked as the key is: at every level, of an admin", async () => {
    for (const [key, command] of [["security.access.mode", "`nouride access mode "], ["mcp_server.enabled", "`nouride mcp-server on`"]] as const) expect(changedElsewhere(key, "install")).toContain(command);
    for (const level of LEVELS) {
      for (const args of [["access", "mode", "pair"], ["--json", "access", "mode", "allowlist"], ["mcp-server", "on"], ["mcp-server", "off"]]) {
        const { asks, ran } = await runs(args, { level });
        expect({ level, args, asked: asks.map((ask) => [ask.hardlineClass, ask.grantable, adminOnly(ask)]), ran }).toEqual({ level, args, asked: [["admin-setting", false, true]], ran: null });
      }
    }
    for (const args of [["access", "mode"], ["mcp-server"]]) expect({ args, ...(await runs(args)) }).toMatchObject({ args, asks: [], ran: args.join(" ") });
  });

  test("so are somebody let in, a saved secret given or taken, a provider's address, a token of the MCP server and how memory is kept", async () => {
    for (const args of [["access", "allow", "telegram:nouva:555"], ["access", "approve", "ABC123"], ["secret", "give", "github", "--to", "nouva"], ["secret", "take", "github", "--from", "nix"], ["provider", "set", "main", "--url", "https://x.example"], ["memory", "set", "semantic", "off"], ["memory", "set", "pass_model", "small"], ["setup"], ["mcp-server", "token", "create", "--person", "sam", "--agents", "nix", "--label", "x", "--ttl", "0"]]) {
      const { asks, ran } = await runs(args);
      expect({ args, asked: asks.map((ask) => [ask.hardlineClass, ask.grantable, adminOnly(ask)]), ran }).toEqual({ args, asked: [["admin-setting", false, true]], ran: null });
    }
  });

  /** A command asked less than the key would have been is the way round the key, which names it to the agent itself. */
  test("each command a setting's key sends to is asked at every level as well, but for the ones named here", () => {
    const sent = new Set<string>();
    for (const [scope, fields] of [["install", describeConfig()], ["agent", PACK_FIELDS]] as const) {
      for (const field of fields) for (const [, line] of (changedElsewhere(field.path, scope) ?? "").matchAll(/`nouride ([^`]+)`/g)) sent.add(line!);
    }
    expect(sent.size).toBeGreaterThan(20);
    const asksLess = [...sent].filter((line) => !askedAtEveryLevel(classifyHardline(["nouride", ...line.split(" ")])?.class));
    expect(asksLess.map((line) => line.split(" ").slice(0, 2).join(" ")).sort()).toEqual(["agent disable", "agent enable", "agent external", "agent internal", "gateway add", "gateway rm", "provider rm"]);
  });

  test("a token of the MCP server taken back asks as it did: at balanced, and not at trusted", async () => {
    const args = ["mcp-server", "token", "revoke", "tok_1"];
    expect({ balanced: (await runs(args, { level: "balanced" })).asks.map((ask) => ask.hardlineClass), trusted: (await runs(args)).asks }).toEqual({ balanced: ["access"], trusted: [] });
  });

  test("shown, checked, or with rules of its own, it is as it was", async () => {
    for (const args of [["tool-budget"], ["turn-budget"], ["update"], ["update", "--check"], ["memory", "settings"]]) expect({ args, ...(await runs(args)) }).toMatchObject({ args, asks: [], ran: args.join(" ") });
  });
});

describe("who answers it", () => {
  let db: SqliteDb;
  let gate: SqliteApprovalGate;
  const DM = { gatewayId: "telegram:bot", chatId: "dm-alice" };

  beforeEach(async () => {
    db = openDatabase(join(bench.dir, "t.db"));
    await migrate(db);
    gate = new SqliteApprovalGate({ db, timeoutMs: 60_000 });
  });
  afterEach(() => {
    gate.shutDown();
    db.close();
  });

  async function asked(hardlineClass: HardlineClass, args: string[]): Promise<ApprovalRequest> {
    void gate
      .request({ agentId: "nouva", ...DM, gateway: "telegram", senderId: "alice", tool: "nouride", params: { args }, grantable: false, autoCoverable: false, hardlineClass, reason: "nouva asks to change a setting of nix's." })
      .catch(() => {});
    await eventually(() => gate.pendingForChat("nouva", DM.gatewayId, DM.chatId).length > 0, 4_000, "the question asked");
    return gate.pendingForChat("nouva", DM.gatewayId, DM.chatId).at(-1)!;
  }

  const said = (senderId: string, admin: boolean): HookContext =>
    ({
      gatewayId: DM.gatewayId,
      chatId: DM.chatId,
      senderId,
      agent: { config: { id: "nouva" } },
      envelope: { chatType: "dm", gatewayId: DM.gatewayId, chatId: DM.chatId, senderId },
      deps: { approvals: gate, registry: { enabled: () => [{ config: { id: "nouva" } }] }, isAdmin: () => admin },
    }) as unknown as HookContext;

  test("a setting of an admin's: a member's yes changes nothing, the question stays, and an admin answers it", async () => {
    const request = await asked("admin-setting", TRUSTED);
    expect(adminOnly(request)).toBe(true);
    expect((await answerApproval(said("alice", false), "allow-once")).reply).toStartWith("Only an admin can answer this one: it changes a setting that decides who may write");
    expect(gate.get(request.id)?.status).toBe("pending");
    await answerApproval(said("alice", true), "allow-once");
    expect(gate.get(request.id)).toMatchObject({ status: "approved", resolvedBy: "alice" });
  });

  test("an everyday one: whoever asked for it in their own chat answers, and `always` keeps nothing", async () => {
    const request = await asked("setting", NIX_FOUR);
    expect(adminOnly(request)).toBe(false);
    await answerApproval(said("alice", false), "allow-always");
    expect(gate.get(request.id)?.status).toBe("approved");
    const again = await asked("setting", NIX_FOUR);
    expect(again.id).not.toBe(request.id);
    expect(again.status).toBe("pending");
  });

  test("no agent answers one through its `nouride` tool, its own or another's", async () => {
    for (const hardlineClass of ["setting", "admin-setting"] as const) {
      const kept = new Map<string, Kept>([["apr_9", { agentId: "nouva", status: "pending", tool: "nouride", reason: "asked", hardlineClass }]]);
      const { tool, ran } = tooling(kept);
      for (const agentId of ["nouva", "nix"]) {
        for (const answer of ["allow-once", "allow-always", "always", "deny"]) {
          const decision = tool.gate!({ args: ["approvals", answer, "apr_9"] }, { agentId, chatId: "555", gatewayId: "telegram:x", workspaceRoots: [] } as unknown as ToolContext);
          expect([hardlineClass, agentId, answer, decision.action]).toEqual([hardlineClass, agentId, answer, "refuse"]);
        }
      }
      expect(ran()).toBeNull();
    }
  });
});

describe("what is kept of the call", () => {
  test("a secret typed where its name goes is refused, and is in no row of the audit log", () => {
    const { tool } = tooling();
    const typed = "hunter2-the-real-one";
    const kept = (args: string[]) => JSON.stringify(tool.auditArgs!({ args }, { agentId: "nouva" } as unknown as ToolContext));
    expect(kept(["config", "set", "security.web.search_api_key", typed])).not.toContain(typed);
    expect(kept(["config", "set", "security.web.search_api_key", typed, "x"])).not.toContain(typed);
    expect(kept(["config", "set", "security.web.search_api_key", "search_key"])).toContain("search_key");
    expect(kept(NIX_FOUR)).toBe(JSON.stringify({ args: NIX_FOUR }));
    expect(kept(["people", "set", "sam", "--name", "Sam"])).toContain("Sam");
  });
});
