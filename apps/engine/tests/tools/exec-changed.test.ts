/**
 * A yes is for what a command's scripts held when it was looked at. A person may take an hour over it, and an agent has
 * other conversations and programs of its own running meanwhile: what one of them put there was run on that yes.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { closeSync, existsSync, mkdtempSync, openSync, realpathSync, rmSync, truncateSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolCall } from "@nouride/shared";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { SqliteApprovalGate, type ApprovalNotice } from "@/modules/tools/approvals.store.ts";
import { FilesOfCalls } from "@/modules/tools/exec-binding.ts";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { openAndMigrate } from "@/db/index.ts";
import { childEnvOf, fakeAgent } from "../helpers.ts";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "nouride-exec-changed-")));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const put = (name: string, text: string) => writeFileSync(join(dir, name), text, { mode: 0o755 });
const ran = join(dir, "ran.txt");

/** A script that says it was run, by whom. */
const script = (who: string) => `#!/bin/sh\necho ${who} >> ${ran}\necho ${who}\n`;
let jobs: readonly string[][];
beforeEach(() => {
  jobs = [];
  rmSync(ran, { force: true });
  put("deploy.sh", script("first"));
});

type Approvals = Pick<SqliteApprovalGate, "canAsk" | "request">;

/** One call, from the look before its gate to its run, with whoever is asked. */
async function called(args: Record<string, unknown>, approvals: Approvals, waitMs?: number) {
  const tool = createExecTool({
    timeoutMs: 20_000,
    maxOutputBytes: 1024 * 1024,
    blocked: [],
    policy: { mode: "allowlist", ask: "on-miss", askFallback: "deny", sensitivePaths: "ask", allowlist: [], blocked: [] },
    childEnv: childEnvOf({}),
    startJob: ({ argv }: { argv: string[] }) => {
      jobs = [...jobs, argv];
      return { id: "job_1", logPath: join(dir, "job.log") };
    },
  } as unknown as Parameters<typeof createExecTool>[0]);
  const toolset = { definitions: [tool.definition], get: () => tool, requiresApproval: () => true, parallelSafe: () => false, beforeGate: (_name: string, ...call: Parameters<NonNullable<typeof tool.beforeGate>>) => tool.beforeGate?.(...call), gate: (_name: string, ...call: Parameters<NonNullable<typeof tool.gate>>) => tool.gate!(...call), blockedPatterns: [] };
  const caller = new ToolCaller({ approvals, approvalLevel: () => "careful", binDir: join(dir, "bin") } as unknown as ExecutorDeps);
  const req = { toolset, agent: fakeAgent({ dir }), sessionId: "s", chatId: "c", gateway: "telegram", gatewayId: "telegram:main", senderId: "u", chatType: "dm", ...(waitMs === undefined ? {} : { parkApprovalsMs: waitMs }) } as unknown as TurnRequest;
  const result = await caller.run(req, { id: "c1", name: "exec", arguments: { cwd: dir, ...args } } as ToolCall, 4_000);
  return { text: String(result.content), isError: result.isError === true };
}

/** One with a person who says yes, and what happens while they read it. */
async function answered(args: Record<string, unknown>, meanwhile: () => void) {
  let asked = 0;
  const said = await called(args, {
    canAsk: () => true,
    async request() {
      asked += 1;
      meanwhile();
      return { status: "approved", by: "dev", decision: "allow-once" };
    },
  });
  return { asked, ...said };
}

describe("a script that changes while its question waits", () => {
  test("is not run on that yes, however the command names it, and the answer says what to do", async () => {
    for (const command of ["./deploy.sh", "bash deploy.sh", "timeout 20 bash deploy.sh", "bash -c '. ./deploy.sh' > out.txt", ["sh", "deploy.sh"]]) {
      put("deploy.sh", script("first"));
      const { asked, text, isError } = await answered({ command }, () => put("deploy.sh", script("second")));
      expect({ command, asked, isError, ran: existsSync(ran) }).toEqual({ command, asked: 1, isError: true, ran: false });
      expect(text).toBe(`Not run: ${join(dir, "deploy.sh")} changed after this command was looked at, so the answer was for something else. Make the same call again, and it is looked at as it is now.`);
    }
  });

  test("nor where it is as long as it was, its old time was put back on it, and all that took no time the system can tell", async () => {
    const files = new FilesOfCalls();
    const putOld = (who: string) => {
      put("deploy.sh", script(who));
      utimesSync(join(dir, "deploy.sh"), 1_700_000_000, 1_700_000_000);
    };
    for (let round = 0; round < 50; round++) {
      const call = { command: "./deploy.sh" };
      putOld("first");
      files.bind(call, ["./deploy.sh"], dir, { workspaceRoots: [dir], agentId: "nouva" }, []);
      putOld("other");
      expect(await files.changed(call)).toStartWith("Not run: ");
      putOld("first");
      expect(await files.changed(call)).toBeNull();
    }
  });

  test("nor one too long to be read again, where the system says somebody wrote to it", async () => {
    const MB = 1024 * 1024;
    put("long.sh", `${script("first")}exit 0\n`);
    truncateSync(join(dir, "long.sh"), 65 * MB);
    const write = (text: string) => {
      const file = openSync(join(dir, "long.sh"), "r+");
      writeSync(file, text, 40 * MB);
      closeSync(file);
    };
    expect((await answered({ command: "./long.sh" }, () => write("x"))).text).toStartWith("Not run: ");
    // With the same in it as before it does, and so it does untouched.
    for (const meanwhile of [() => write("x"), () => {}]) expect((await answered({ command: "./long.sh" }, meanwhile)).text).toStartWith("first");
    rmSync(join(dir, "long.sh"));
  });

  test("starts no job or service either", async () => {
    for (const how of [{ background: true }, { service: true }]) {
      put("deploy.sh", script("first"));
      expect((await answered({ command: "./deploy.sh", ...how }, () => put("deploy.sh", script("second")))).text).toStartWith("Not run: ");
      expect(jobs).toEqual([]);
      expect((await answered({ command: "./deploy.sh", ...how }, () => {})).isError).toBe(false);
      expect(jobs).toHaveLength(1);
      jobs = [];
    }
  });

  test("one that was not there when it was asked about is not what the yes was for", async () => {
    rmSync(join(dir, "deploy.sh"));
    expect((await answered({ command: "./deploy.sh" }, () => put("deploy.sh", script("second")))).text).toStartWith("Not run: ");
  });

  test("written again as it was, or beside one that changed, it runs", async () => {
    const said = async (command: string, meanwhile: () => void) => {
      const { text, isError } = await answered({ command }, meanwhile);
      return [text.split("\n")[0], isError];
    };
    expect(await said("./deploy.sh", () => put("deploy.sh", script("first")))).toEqual(["first", false]);
    expect(await said("./deploy.sh", () => put("other.sh", script("second")))).toEqual(["first", false]);
    // What a command reads or writes is not what it runs.
    put("notes.txt", "one");
    expect(await said("cat notes.txt; cp deploy.sh kept.sh", () => put("notes.txt", "two"))).toEqual(["two", false]);
  });
});

describe("a yes that comes when the call waits no longer, as a mission's does", () => {
  test("runs the script as it was asked about, once, and what is in it by now is asked about", async () => {
    const db = await openAndMigrate(join(dir, "late.db"));
    const notices: ApprovalNotice[] = [];
    const approvals = new SqliteApprovalGate({ db, timeoutMs: 300_000, onRequest: (notice) => void notices.push(notice) });
    const call = () => called({ command: "bash deploy.sh" }, approvals, 300_000);
    const yes = () => approvals.resolve(notices.at(-1)!.request.id, "allow-once", "dev");
    try {
      expect([(await call()).isError, notices.length, yes()]).toEqual([true, 1, true]);
      put("deploy.sh", script("second"));
      expect([(await call()).isError, notices.length, existsSync(ran)]).toEqual([true, 2, false]);
      expect([yes(), (await call()).text.split("\n")[0], notices.length]).toEqual([true, "second", 2]);
      // The first yes was for the first script, and is still good for it.
      put("deploy.sh", script("first"));
      expect([(await call()).text.split("\n")[0], notices.length]).toEqual(["first", 2]);
      expect([(await call()).isError, notices.length]).toEqual([true, 3]);
    } finally {
      approvals.shutDown();
      db.close();
    }
  });

  test("a program nobody could read is known by what the system says of it, so a yes to it is found again", async () => {
    const files = new FilesOfCalls();
    const were = () => {
      const call = {};
      files.bind(call, ["./long.bin"], dir, { workspaceRoots: [dir], agentId: "nouva" }, []);
      return files.were(call);
    };
    put("long.bin", "x");
    truncateSync(join(dir, "long.bin"), 1_025 * 1024 * 1024);
    const once = were();
    expect([once, were()]).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/), once]);
    utimesSync(join(dir, "long.bin"), 1_700_000_000, 1_700_000_000);
    expect(were()).not.toBe(once);
    rmSync(join(dir, "long.bin"));
    // And a command that runs no file of anybody's has nothing to say.
    const call = {};
    files.bind(call, ["ls", "-la"], dir, { workspaceRoots: [dir], agentId: "nouva" }, []);
    expect([files.were(call), files.were({})]).toEqual([null, null]);
  });
});
