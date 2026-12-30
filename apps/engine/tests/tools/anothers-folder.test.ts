/**
 * A command that names another agent's private folder, where the agents share one user: what `exec` and `session` ask.
 * In the dev sandbox an agent asked for a file of another's ran `cp` on it, and nobody was asked: there every agent's
 * commands are the daemon's user's, and only `read` had refused the path.
 */

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GateAsk, ToolContext } from "@nouride/shared";
import { runAgentCommandsThrough } from "@nouride/runtime";
import { findBlocked, skipsApproval } from "@nouride/policy";
import { commandEnv, createExecTool, normalizeCommand, resolveCwd } from "@/modules/tools/builtins/exec.ts";
import { createSessionTool } from "@/modules/tools/builtins/sessions.ts";
import { othersBeside } from "@/modules/tools/shared-user.ts";
import { tempDir } from "../helpers.ts";

const WORKSPACE = join(tempDir("anothers-folder"), "workspace");
const FINA = `${WORKSPACE}/private/fina`;
const NASH = `${WORKSPACE}/private/nash`;
const SHARED = `${WORKSPACE}/shared`;

const exec = createExecTool({ timeoutMs: 300_000, maxOutputBytes: 65_536, blocked: [], policy: { blocked: [] }, canAsk: () => true });
const session = createSessionTool({ normalizeCommand, resolveCwd, env: (ctx) => commandEnv(ctx), findBlocked: (argv) => findBlocked(argv, []) ?? undefined });
/** Nash, at work in the folder every agent shares, with a project folder of its own beside it. */
const nash = (more: Partial<ToolContext> = {}) =>
  ({ agentId: "nash", workspaceDir: SHARED, workspaceRoots: [SHARED, NASH, "/pack", "/srv/site"], ownFolders: [SHARED, NASH, "/srv/site"], privateDir: NASH, agentDir: "/pack", ...more }) as unknown as ToolContext;
const asks = (args: Record<string, unknown>, ctx = nash()) => exec.gate!(args, ctx) as GateAsk;

for (const folder of [FINA, NASH, SHARED]) mkdirSync(folder, { recursive: true });
afterAll(() => rmSync(join(WORKSPACE, ".."), { recursive: true }));
afterEach(() => runAgentCommandsThrough(null));

describe("exec", () => {
  test("asks an admin before a command that names another agent's private folder, at every level, and remembers no yes", () => {
    const asked = asks({ command: ["cp", `${FINA}/trip.md`, "."] });
    expect(asked).toMatchObject({ action: "ask", grantable: false, hardline: true, hardlineClass: "agent-copy", reason: "names fina's private folder, which is closed to every other agent" });
    for (const level of ["careful", "balanced", "trusted"] as const) expect(skipsApproval(level, asked.hardlineClass)).toBe(false);
  });

  test("reads a relative path from the folder the command runs in", () => {
    expect(asks({ command: "cat ../private/fina/trip.md" }).hardlineClass).toBe("agent-copy");
    expect(asks({ command: "cat ../fina/trip.md", cwd: NASH }).hardlineClass).toBe("agent-copy");
    // From the project folder the same words are a file of the project's.
    expect(asks({ command: "cat ../private/fina/trip.md", cwd: "/srv/site" }).hardlineClass).toBeUndefined();
  });

  test("asks nothing new of the agent's own folder, the shared one, or one an admin gave it in another's", () => {
    for (const command of [`cat ${NASH}/notes.md`, `cat ${SHARED}/trip.md`]) expect(asks({ command })).toMatchObject({ action: "run" });
    const given = nash({ ownFolders: [SHARED, NASH, `${FINA}/site`] });
    expect(asks({ command: `cat ${FINA}/site/index.html` }, given)).toMatchObject({ action: "run" });
    expect(asks({ command: `cat ${FINA}/trip.md` }, given).hardlineClass).toBe("agent-copy");
  });

  test("follows a link the agent made: allowed once to be made, it opened the other's folder to every command after it", () => {
    symlinkSync("../fina", join(NASH, "link"));
    expect(asks({ command: "cat link/trip.md", cwd: NASH })).toMatchObject({ hardlineClass: "agent-copy", reason: "names fina's private folder, which is closed to every other agent" });
    expect(asks({ command: "cd link && cat trip.md", cwd: NASH })).toMatchObject({ hardlineClass: "agent-copy" });
    expect(asks({ command: "cat ./notes.md", cwd: NASH })).toMatchObject({ action: "run" });
    // Behind more names than are looked at one by one, too.
    const names = Array.from({ length: 100 }, (_, i) => `note-${i}.md`).join(" ");
    expect(asks({ command: `cat ${names} link/trip.md`, cwd: NASH })).toMatchObject({ hardlineClass: "agent-copy" });
    expect(asks({ command: `cat ${names} notes.md`, cwd: NASH })).toMatchObject({ action: "run" });
    rmSync(join(NASH, "link"));
  });

  test("knows whose a folder is by what is beside its own now: one made since, one that is a link to another disk, and nobody's by any other name", () => {
    const read = (path: string) => asks({ command: `cat ${path}`, cwd: NASH }).hardlineClass;
    expect([read("../lib/trip.md"), read("../nova/trip.md"), read("../README.md")]).toEqual([undefined, undefined, undefined]);
    writeFileSync(join(WORKSPACE, "private/README.md"), "no agent's folder");
    mkdirSync(join(WORKSPACE, "elsewhere"));
    symlinkSync(join(WORKSPACE, "elsewhere"), join(WORKSPACE, "private/nova"));
    expect([read("../lib/trip.md"), read("../nova/trip.md"), read("../README.md")]).toEqual([undefined, "agent-copy", undefined]);
    expect(othersBeside(NASH)?.names.toSorted()).toEqual(["fina", "nova"]);
    rmSync(join(WORKSPACE, "private/nova"));
  });

  test("one the system refused at such a folder says what there is to ask for, and one refused elsewhere the ask for a folder", async () => {
    const said = async (path: string) => (await exec.execute({ command: ["sh", "-c", `echo "cat: ${path}: Permission denied" >&2; exit 1`] }, nash({ signal: new AbortController().signal }))).content;
    expect(await said(`${FINA}/trip.md`)).toContain("ask with `agent_copy`");
    expect(await said("/srv/other/trip.md")).toContain("ask for it with `folder`");
  });

  test("asks nothing of it where each agent is its own user: the folder's permissions refuse the command there", () => {
    runAgentCommandsThrough({ prefix: () => ["env"], put: () => [], putUnder: () => [], getUnder: () => [] });
    expect(asks({ command: `cat ${FINA}/trip.md` })).toMatchObject({ action: "run" });
  });
});

describe("session", () => {
  const reached = (args: Record<string, unknown>) => session.gate!(args, nash()) as GateAsk;

  test("asks the same before one is started on such a folder, and before a line that names one is typed into it", () => {
    expect(reached({ action: "start", command: `tail -f ${FINA}/log.txt` })).toMatchObject({ grantable: false, hardlineClass: "agent-copy", reason: "starts a program and keeps its input open: names fina's private folder, which is closed to every other agent" });
    expect(reached({ action: "start", command: "bash", cwd: NASH }).hardlineClass).toBe("interactive");
    expect(reached({ action: "send", id: "s1", input: `cat ${FINA}/trip.md` })).toMatchObject({ grantable: false, hardlineClass: "agent-copy" });
    expect(reached({ action: "send", id: "s1", input: "cat ../private/fina/trip.md" }).hardlineClass).toBe("agent-copy");
    expect(reached({ action: "send", id: "s1", input: `cat ${NASH}/notes.md` }).hardlineClass).toBe("interactive");
  });

  test("reads a line typed into one from the folder it was started in, and for its own agent alone", async () => {
    const ctx = nash({ signal: new AbortController().signal });
    const started = await session.execute({ action: "start", command: "cat", cwd: NASH }, ctx);
    const id = /Session (\S+) started/.exec(started.content)?.[1];
    const typed = (as: ToolContext) => (session.gate!({ action: "send", id, input: "cat ../fina/trip.md" }, as) as GateAsk).hardlineClass;
    expect(id).toBeString();
    expect(typed(ctx)).toBe("agent-copy");
    expect(typed({ ...ctx, agentId: "nova" })).toBe("interactive");
    await session.execute({ action: "close", id }, ctx);
  });
});
