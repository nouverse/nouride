/**
 * What a call names on a drive that does not answer, a network share that is gone say. A script, a folder to run in or a
 * credential file there was looked up on the daemon's own thread, which held every conversation until the drive answered.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ToolCall, ToolContext } from "@nouride/shared";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { reached } from "@/modules/tools/drives.ts";
import { childEnvOf, fakeAgent } from "../helpers.ts";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "nouride-drives-")));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** `/proc` is a mount of its own on every Linux: here the drive, which answers until it is `away`. */
const DRIVE = "/proc/nouride-drive";
let away: boolean;
let held: (() => void)[];
let looked: string[];
const lookUp = (path: string) => {
  looked.push(path);
  return away ? new Promise<void>((done) => held.push(done)) : Promise.resolve();
};
beforeEach(() => {
  [away, held, looked] = [true, [], []];
  writeFileSync(join(dir, "own.sh"), "echo own\n");
});
afterEach(async () => {
  for (const done of held) done();
  for (let turn = 0; turn < 10; turn++) await Promise.resolve();
});

const none = (path: string) => `\`${path}\` did not answer a lookup within 3 seconds, or one beside it has not yet, so nothing was done with it: a drive there may not be answering.`;

/** A command from the look before its gate to its run. `meanwhile`: what happens while a person reads its question. */
async function run(args: Record<string, unknown>, meanwhile: () => void = () => {}) {
  const tool = createExecTool({ timeoutMs: 20_000, maxOutputBytes: 1024 * 1024, blocked: [], policy: { mode: "allowlist", ask: "on-miss", askFallback: "deny", sensitivePaths: "ask", allowlist: [], blocked: [] }, childEnv: childEnvOf({}), lookUp } as unknown as Parameters<typeof createExecTool>[0]);
  const toolset = { definitions: [tool.definition], get: () => tool, requiresApproval: () => true, parallelSafe: () => false, beforeGate: (_name: string, ...call: Parameters<NonNullable<typeof tool.beforeGate>>) => tool.beforeGate?.(...call), gate: (_name: string, ...call: Parameters<NonNullable<typeof tool.gate>>) => tool.gate!(...call), blockedPatterns: [] };
  let asked = 0;
  const approvals = { canAsk: () => true, request: async () => ((asked += 1), meanwhile(), { status: "approved", by: "dev", decision: "allow-once" }) };
  const caller = new ToolCaller({ approvals, approvalLevel: () => "careful", binDir: join(dir, "bin"), lookUp } as unknown as ExecutorDeps);
  const req = { toolset, agent: fakeAgent({ dir }), sessionId: "s", chatId: "c", gateway: "telegram", gatewayId: "telegram:main", senderId: "u", chatType: "dm" } as unknown as TurnRequest;
  const result = await caller.run(req, { id: "c1", name: "exec", arguments: args } as ToolCall, 4_000);
  return { asked, text: String(result.content), isError: result.isError === true };
}

describe.skipIf(process.platform !== "linux")("a command that needs a drive which does not answer", () => {
  test("is refused in words, whatever of it is there, and one that only names the drive runs", async () => {
    const refused: [Record<string, unknown>, string][] = [
      [{ command: `bash ${DRIVE}/x.sh` }, `${DRIVE}/x.sh`],
      [{ command: `timeout 9 bash ${DRIVE}/x.sh` }, `${DRIVE}/x.sh`],
      [{ command: [`${DRIVE}/bin/tool`, "--now"] }, `${DRIVE}/bin/tool`],
      [{ command: `cd ${DRIVE} && bash x.sh` }, `${DRIVE}/x.sh`],
      [{ command: `cat ${DRIVE}/.env` }, `${DRIVE}/.env`],
      [{ command: `bash -c "bash -c '. ${DRIVE}/z.sh'"` }, `${DRIVE}/z.sh`],
      [{ command: "ls", cwd: DRIVE }, DRIVE],
    ];
    for (const [args, path] of refused) {
      const { asked, text, isError } = await run(args);
      expect({ args, asked, isError }).toEqual({ args, asked: 0, isError: true });
      expect(text).toContain(none(path));
    }
    // Once for all of them: the first is waited for, and none is asked beside it.
    expect(looked).toEqual([`${DRIVE}/x.sh`]);
    // What puts such a drive right names it too, and needs nothing on it.
    for (const command of [`echo ${DRIVE}`, `echo umount ${DRIVE}; bash own.sh`]) expect([command, (await run({ command })).isError]).toEqual([command, false]);
  }, 20_000);

  test("is refused as it runs too, where the drive went away while its question waited", async () => {
    away = false;
    const { asked, text, isError } = await run({ command: `bash ${DRIVE}/x.sh` }, () => (away = true));
    expect([asked, isError, text]).toEqual([1, true, `Not run: ${none(`${DRIVE}/x.sh`)}`]);
  }, 20_000);

  test("is any call with a path of the drive among its arguments, and an agent's folder there is none of the call's", async () => {
    const ctx = { workspaceDir: dir, workspaceRoots: [dir, `${DRIVE}/work`], readOnlyRoots: [`${DRIVE}/read`, "/usr"] } as unknown as ToolContext;
    const [path, notes] = [`${DRIVE}/a.txt`, join(dir, "notes.md")];
    for (const args of [{ path }, { paths: [notes, path] }, { cwd: path }, { workdir: path }, { file: path }, { files: [{ path: notes }, { path, send: true }] }, { attachments: [path] }]) {
      expect([args, await reached(args, ctx, lookUp)]).toEqual([args, { refused: none(path) }]);
    }
    // By a way too long to be opened as it is written, which every tool reads as the short one it is.
    const round = "/tmp/../".repeat(1_000);
    for (const args of [{ path: `${round}${path}` }, { paths: [`a/${"../b/".repeat(1_000)}..${"/..".repeat(40)}${path}`] }]) {
      expect([args, await reached(args, ctx, lookUp)]).toEqual([args, { refused: none(path) }]);
    }
    for (const args of [{}, { path: "notes.md" }, { path: `/${"a/".repeat(3_000)}${path}` }, { content: path, text: `${path} is a file` }, { command: ["umount", DRIVE] }]) {
      expect([args, await reached(args, ctx, lookUp)]).toEqual([args, { ctx: { ...ctx, workspaceRoots: [dir], readOnlyRoots: ["/usr"] } }]);
    }
    // Asked where every call goes through, before the tool hears of it.
    const heard: unknown[] = [];
    const tool = { definition: { name: "look", description: "", parameters: { type: "object", properties: {} } }, requiresApproval: false, execute: async (args: unknown) => (heard.push(args), { content: "looked", isError: false }) };
    const toolset = { definitions: [tool.definition], get: () => tool, requiresApproval: () => false, parallelSafe: () => false, gate: () => ({ action: "run", via: "allowlist" }), blockedPatterns: [] };
    const caller = new ToolCaller({ approvals: { canAsk: () => false }, approvalLevel: () => "careful", binDir: join(dir, "bin"), lookUp } as unknown as ExecutorDeps);
    const req = { toolset, agent: fakeAgent({ dir }), sessionId: "s", chatId: "c", gateway: "telegram", gatewayId: "telegram:main", senderId: "u", chatType: "dm" } as unknown as TurnRequest;
    const call = async (args: Record<string, unknown>) => String((await caller.run(req, { id: "c1", name: "look", arguments: args } as ToolCall, 4_000)).content);
    expect([await call({ path }), await call({ path: "notes.md" }), heard]).toEqual([`Not run: ${none(path)}`, "looked", [{ path: "notes.md" }]]);
    away = false;
    for (const done of held) done();
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    expect(await reached({ path }, ctx, lookUp)).toEqual({ ctx });
  }, 20_000);
});
