/**
 * An agent asks for a folder outside its own (`tools/folder-ask.ts`, `folder`): its file tools refused at one raise the
 * question themselves, and `folder` asks for what its commands or its coding CLI's own tools were refused at. One
 * question for the call, naming each folder, never file by file, at every level and of an admin; a yes to that very
 * question gives exactly what it named, and the call made again goes on, gated as any; a no is not asked again in the
 * conversation; a path no folder can be asked for is refused with why, nobody asked. Through the executor's own caller,
 * a real registry and file writer, and a stand-in root helper.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { realpath } from "node:fs/promises";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { skipsApproval } from "@nouride/policy";
import type { ApprovalRequest, GlobalConfig, Tool, ToolCall, ToolContext } from "@nouride/shared";
import { lends } from "@/modules/external-agents/lent-tools.ts";
import { foldersLine } from "@/modules/external-agents/instruction.ts";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import type { ExecutorDeps, TurnRequest } from "@/modules/llm/executor/types.ts";
import { FOLDER_ASK } from "@/modules/llm/prompt/harness-limits.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { FileService } from "@/modules/setup/files.ts";
import { Folders, type FolderHelper, type FolderHost } from "@/modules/setup/folders.ts";
import { adminOnly } from "@/modules/tools/approval-answerers.ts";
import type { ApprovalAsk } from "@/modules/tools/approval.ts";
import { createFolderAsks, withFolderAsk } from "@/modules/tools/folder-ask.ts";
import { createFolderTool } from "@/modules/tools/builtins/folder.ts";
import { execHint } from "@/modules/tools/builtins/exec-hints.ts";
import { createBuiltinTools, resolveToolset } from "@/modules/tools/registry.ts";
import { fakeAgent, tempDir } from "../helpers.ts";

const PACK = '[llm]\nprovider = "test"\n[tools]\nenabled = ["read", "write", "edit"]\n';

let root = "";
let project = "";
let workspace = "";
let registry: AgentRegistry;
let denials: string[] = [];
let granted: string[] = [];
let looked: { folder: string; has: "r" | "rw" | null } | { refused: string };
/** The folder the stand-in helper finds for a path: `looked`, or one of `others` the path is in. */
let others: string[] = [];
/** The questions a person answered, by id, as the approvals table keeps them. */
let answers: Map<string, Pick<ApprovalRequest, "agentId" | "status" | "hardlineClass" | "reason">>;

const helper: FolderHelper = {
  grant: async (agentId, path, readOnly) => {
    granted.push(`${agentId} ${path}${readOnly ? " read" : ""}`);
    return { how: "given", folder: path, replaced: [] };
  },
  revoke: async () => ({ how: "revoked", stuck: 0 }),
  look: async (_agentId, path) => {
    const other = others.find((one) => path.startsWith(`${one}/`));
    if (other) return { how: "folder", folder: other, has: null };
    return "refused" in looked ? { how: "refused", why: looked.refused } : { how: "folder", ...looked };
  },
  reaches: async () => true,
  list: async () => [],
};

beforeEach(async () => {
  root = tempDir("folder-ask");
  const agents = join(root, "agents");
  mkdirSync(join(agents, "nix"), { recursive: true });
  writeFileSync(join(agents, "nix", "IDENTITY.md"), "# IDENTITY\n- Name: Nix\n");
  writeFileSync(join(agents, "nix", "config.toml"), PACK);
  project = join(root, "people", "peb", "projects");
  mkdirSync(project, { recursive: true });
  workspace = join(root, "install", ".nouride", "workspace", "shared");
  mkdirSync(workspace, { recursive: true });
  registry = await AgentRegistry.create({ agentsDir: agents, llmDefaults: { provider: "test", model: "m", maxTokens: 1000, temperature: 0.5 }, knownProviders: ["test"] });
  denials = [];
  granted = [];
  looked = { folder: project, has: null };
  others = [];
  answers = new Map();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function parts(more: { lookUp?: (path: string) => Promise<unknown>; prepareFails?: true; host?: FolderHost } = {}) {
  const files = new FileService({ agentsDir: join(root, "agents"), configPath: join(root, "config.toml"), registry, config: {} as GlobalConfig, audit: { record: () => {} } as never });
  const folders = new Folders({ registry, files, host: more.host ?? { kind: "users", helper }, places: { nouride: join(root, "install", ".nouride"), workspaceDir: join(root, "install", ".nouride", "workspace") } });
  const asks = createFolderAsks({ folders, denied: () => denials, approval: (id) => answers.get(id) ?? null, ...(more.lookUp ? { lookUp: more.lookUp } : {}) });
  if (more.prepareFails) asks.prepare = async () => Promise.reject(new Error("the root helper is not answering"));
  return { asks, folderTool: createFolderTool(asks) };
}

/** One call through the executor's caller, with the toolset an agent is resolved to, answered as `answer` says. */
async function call(name: string, args: Record<string, unknown>, answer: "approved" | "denied" = "approved", more: Parameters<typeof parts>[0] = {}) {
  const { asks, folderTool } = parts(more);
  const agent = registry.get("nix")!;
  const toolset = resolveToolset(agent, createBuiltinTools({ security: DEFAULT_CONFIG.security }), DEFAULT_CONFIG.security, { folderTool, folderAsks: asks });
  const asked: ApprovalAsk[] = [];
  const approvals = {
    available: true,
    request: async (ask: ApprovalAsk) => {
      asked.push(ask);
      if (answer === "denied") denials.push(ask.reason);
      const id = `apr_${answers.size + 1}`;
      answers.set(id, { agentId: ask.agentId, status: answer, ...(ask.hardlineClass ? { hardlineClass: ask.hardlineClass } : {}), reason: ask.reason });
      return answer === "approved" ? { status: "approved", id, by: "gading", decision: "allow-once" } : { status: "denied" };
    },
    previewOf: () => null,
  };
  const caller = new ToolCaller({ approvalLevel: () => "trusted", approvals } as unknown as ExecutorDeps);
  const req = {
    toolset,
    agent,
    sessionId: "ses_1",
    chatId: "555",
    gateway: "telegram",
    gatewayId: "telegram:nix",
    senderId: "555",
    chatType: "dm",
    workspaceDir: workspace,
    workspaceRoots: [workspace],
    ownFolders: [workspace],
  } as unknown as TurnRequest;
  const toolCall: ToolCall = { id: "c1", name, arguments: args };
  return { result: await caller.run(req, toolCall, 8_000), asked };
}

const pack = () => readFileSync(join(root, "agents", "nix", "config.toml"), "utf8");

describe("a file tool refused at a folder outside the agent's own asks for it itself", () => {
  test("one question for the folder, at every level and of an admin; allowed, it is given, and the call made again writes", async () => {
    const { result, asked } = await call("write", { path: join(project, "notes.md"), content: "meeting notes\n" });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ tool: "write", grantable: false, hardlineClass: "folder", reason: `Nix asks to read and write ${project}.` });
    expect(skipsApproval("trusted", "folder")).toBe(false);
    expect(adminOnly({ hardlineClass: "folder" })).toBe(true);
    expect(granted).toEqual([`nix ${project}`]);
    expect(result).toEqual({ content: `Nix can read and write ${project}. This call has not run yet: make it again now.`, isError: false, metadata: { folderGiven: true } });
    // The yes gave the folder and nothing else: the write is the next call's, gated as any is.
    expect(existsSync(join(project, "notes.md"))).toBe(false);
    expect(pack()).toContain(`roots = ["${project}"]`);
    const again = await call("write", { path: join(project, "notes.md"), content: "meeting notes\n" });
    expect(again.asked).toEqual([]);
    expect(again.result.isError).toBe(false);
    expect(readFileSync(join(project, "notes.md"), "utf8")).toBe("meeting notes\n");
  });

  test("a read asks to read, and is given to read only", async () => {
    writeFileSync(join(project, "a.txt"), "hello\n");
    const { result, asked } = await call("read", { path: join(project, "a.txt") });
    expect(asked[0]?.reason).toBe(`Nix asks to read ${project}.`);
    expect(granted).toEqual([`nix ${project} read`]);
    expect(result.content).toBe(`Nix can read ${project}. This call has not run yet: make it again now.`);
    expect(pack()).toContain(`read_only_roots = ["${project}"]`);
    expect((await call("read", { path: join(project, "a.txt") })).result.content).toContain("hello");
  });

  test("a call that names two folders asks once, for both, and a yes gives both and nothing more", async () => {
    const photos = join(root, "people", "peb", "photos");
    mkdirSync(photos, { recursive: true });
    others = [photos];
    const { result, asked } = await call("read", { paths: [join(project, "a.txt"), join(photos, "b.jpg"), join(project, "c.txt")] });
    expect(asked.map((one) => one.reason)).toEqual([`Nix asks to read ${project} and ${photos}.`]);
    expect(granted).toEqual([`nix ${project} read`, `nix ${photos} read`]);
    expect(result.content).toBe(`Nix can read ${project}. Nix can read ${photos}. This call has not run yet: make it again now.`);
    const mixed = await call("write", { path: join(root, "people", "peb", "other", "x.md"), content: "x" });
    expect(mixed.asked).toHaveLength(1);
    expect(mixed.asked[0]?.reason).toBe(`Nix asks to read and write ${project}.`);
  });

  test("a yes that is not to this very question gives nothing", async () => {
    const { asks } = parts();
    const wants = [{ path: join(project, "a"), access: "write" as const }];
    await asks.prepare({ agentId: "nix" }, wants);
    const question = asks.toAsk({ agentId: "nix", gatewayId: "telegram:nix", chatId: "555" }, wants);
    if (!("folders" in question)) throw new Error("expected a question");
    const ctx = { agentId: "nix", gatewayId: "telegram:nix", chatId: "555", workspaceRoots: [workspace] } as unknown as ToolContext;
    const tries: [string, Pick<ApprovalRequest, "agentId" | "status" | "hardlineClass" | "reason">][] = [
      ["other question", { agentId: "nix", status: "approved", hardlineClass: "folder", reason: `Nix asks to read ${project}.` }],
      ["other class", { agentId: "nix", status: "approved", hardlineClass: "config", reason: question.reason }],
      ["other agent", { agentId: "nox", status: "approved", hardlineClass: "folder", reason: question.reason }],
      ["not answered yes", { agentId: "nix", status: "denied", hardlineClass: "folder", reason: question.reason }],
    ];
    for (const [id, row] of tries) {
      answers.set(id, row);
      expect({ id, given: await asks.give({ ...ctx, approved: { id } }, question) }).toEqual({ id, given: { ok: false, error: "Nothing was given: no admin's yes to this question was found. Ask again." } });
    }
    expect(await asks.give(ctx, question)).toMatchObject({ ok: false });
    expect(granted).toEqual([]);
  });

  test("the folder question comes before the tool's own, and its yes never runs the tool's call", async () => {
    const { asks } = parts();
    const ran: string[] = [];
    const inner: Tool = {
      requiresApproval: false,
      definition: { name: "write", description: "", parameters: { type: "object", properties: {} } },
      fixedList: () => ({ class: "config", reason: "writes a config" }),
      execute: async (args) => {
        ran.push(String(args.path));
        return { content: "written", isError: false };
      },
    };
    const tool = withFolderAsk("write", inner, asks);
    const ctx = { agentId: "nix", gatewayId: "telegram:nix", chatId: "555", workspaceDir: workspace, workspaceRoots: [workspace], ownFolders: [workspace] } as unknown as ToolContext;
    const args = { path: join(project, "config.toml"), content: "x" };
    // The gate asks at once, from what was looked up before it.
    expect(tool.fixedList!(args, ctx)).toBeNull();
    await tool.beforeGate!(args, ctx);
    expect(tool.fixedList!(args, ctx)).toEqual({ class: "folder", reason: `Nix asks to read and write ${project}.` });
    answers.set("apr_1", { agentId: "nix", status: "approved", hardlineClass: "folder", reason: `Nix asks to read and write ${project}.` });
    expect(await tool.execute(args, { ...ctx, approved: { id: "apr_1" } })).toEqual({ content: `Nix can read and write ${project}. This call has not run yet: make it again now.`, isError: false, metadata: { folderGiven: true } });
    expect(ran).toEqual([]);
    // Given, the call made again meets the tool's own question.
    expect(tool.fixedList!(args, ctx)).toEqual({ class: "config", reason: "writes a config" });
  });

  test("more paths outside its folders than one call may ask about are refused, nobody asked", async () => {
    const { result, asked } = await call("read", { paths: ["/a/1", "/b/2", "/c/3", "/d/4"] });
    expect(asked).toEqual([]);
    expect(result.content).toBe("/a/1 is outside your folders. That call names 4 paths outside your folders: ask for the folder they are in with `folder` first.");
  });

  test("denied: nothing given or written, and the same folder is not asked again in the conversation", async () => {
    const first = await call("write", { path: join(project, "notes.md"), content: "x" }, "denied");
    expect(first.result.content).toContain("A human denied this call");
    const again = await call("write", { path: join(project, "other.md"), content: "y" });
    expect(again.asked).toEqual([]);
    expect(again.result.content).toBe(`${join(project, "other.md")} is outside your folders. A person said no to ${project} earlier in this conversation. Do without it, or ask them in words why it is needed.`);
    expect(granted).toEqual([]);
    expect(existsSync(join(project, "notes.md"))).toBe(false);
    expect(pack()).toBe(PACK);
  });

  test("a path no folder can be asked for is refused with why, nobody asked; a path in its own folders asks nothing", async () => {
    looked = { refused: "/home/peb is peb's whole home: name the folder inside it the agent needs." };
    const home = await call("write", { path: "/home/peb/todo.md", content: "x" });
    expect(home.asked).toEqual([]);
    expect(home.result.content).toBe("/home/peb/todo.md is outside your folders. /home/peb is peb's whole home: name the folder inside it the agent needs.");
    const own = await call("write", { path: join(workspace, "fine.md"), content: "ok" });
    expect(own.asked).toEqual([]);
    expect(own.result.isError).toBe(false);
  });
});

describe("another agent's private folder", () => {
  test("is never asked for: its file tools and `folder` are told whose it is, where shared work goes, and what can be copied", async () => {
    mkdirSync(join(root, "agents", "nouva"), { recursive: true });
    writeFileSync(join(root, "agents", "nouva", "IDENTITY.md"), "# IDENTITY\n- Name: Nouva\n");
    writeFileSync(join(root, "agents", "nouva", "config.toml"), PACK);
    await registry.reload("nouva");
    const install = join(root, "install", ".nouride", "workspace");
    const note = join(install, "private", "nouva", "notes", "launch.md");
    mkdirSync(join(install, "private", "nouva", "notes"), { recursive: true });
    writeFileSync(note, "Friday\n");
    // What the helper would say, which knows only that the folder is Nouride's own: it is not asked.
    looked = { refused: `${join(root, "install", ".nouride")} is Nouride's own: no agent is given it.` };
    const said = (path: string) =>
      `${path} is in Nouva's private folder, which no other agent is let into. What agents work on together goes in ${join(install, "shared")}, which each of them reads and writes. For a copy of a file there, or of that agent's sign-in to a site, ask with \`agent_copy\`.`;
    for (const [tool, args, path] of [
      ["read", { path: note }, note],
      ["write", { path: note, content: "Monday\n" }, note],
      ["folder", { path: join(install, "private", "nouva"), access: "write" }, join(install, "private", "nouva")],
    ] as const) {
      const { result, asked } = await call(tool, args);
      expect({ tool, asked, result }).toEqual({ tool, asked: [], result: { content: `${tool === "folder" ? "Refused:" : `${path} is outside your folders.`} ${said(path)}`, isError: true } });
    }
    expect(granted).toEqual([]);
    expect(readFileSync(note, "utf8")).toBe("Friday\n");
    // Its own is no other's: nothing of this is said there.
    expect((await call("read", { path: join(install, "private", "nix", "a.md") })).result.content).not.toContain("private folder, which");
  });
});

describe("a path that does not answer", () => {
  test("its lookup is made off the daemon's thread and given up after three seconds: the call refused, nobody asked, nothing looked up again", async () => {
    const hung = join(root, "hung");
    const looked: string[] = [];
    // Released at the end: a lookup still hanging is kept as one, and a lookup beside it is not made.
    let release = () => {};
    const lookUp = (path: string) => (looked.push(path), path.startsWith(hung) ? new Promise<void>((done) => (release = done)) : realpath(path));
    try {
      const { result, asked } = await call("read", { path: join(hung, "x.txt") }, "approved", { lookUp });
      expect(asked).toEqual([]);
      expect(result).toEqual({ content: `\`${join(hung, "x.txt")}\` did not answer a lookup within 3 seconds, or one beside it has not yet, so nothing was done with it: a drive there may not be answering.`, isError: true });
      expect(granted).toEqual([]);
    } finally {
      release();
      await Promise.resolve();
    }
  }, 15_000);

  test("a call with no id is kept by its session, tool and paths: refused at its run, never looked up there again", async () => {
    // Keyed by the call's id alone, a call with none kept no slow path, and its gate and run looked it up on the
    // daemon's own thread all the same.
    const hung = join(root, "hung-no-id");
    let release = () => {};
    const { asks } = parts({ lookUp: (path) => (path.startsWith(hung) ? new Promise<void>((done) => (release = done)) : realpath(path)) });
    const ran: string[] = [];
    const inner = { definition: { name: "read", description: "", parameters: { type: "object" } }, requiresApproval: false, execute: async () => (ran.push("ran"), { content: "read", isError: false }) } as never;
    const tool = withFolderAsk("read", inner, asks);
    const ctx = { agentId: "nix", sessionId: "ses_9", chatId: "555", gateway: "telegram", gatewayId: "telegram:nix", senderId: "555", workspaceDir: workspace, workspaceRoots: [workspace], signal: new AbortController().signal } as never;
    try {
      await tool.beforeGate!({ path: join(hung, "x.txt") }, ctx);
      const result = await tool.execute({ path: join(hung, "x.txt") }, ctx);
      expect(result).toMatchObject({ isError: true, content: expect.stringContaining("did not answer a lookup within 3 seconds") });
      expect(ran).toEqual([]);
    } finally {
      release();
      await Promise.resolve();
    }
  }, 15_000);

  test("a lookup before the gate that fails is the call's refusal, said, never an error past the turn", async () => {
    const { result, asked } = await call("write", { path: join(project, "notes.md"), content: "x" }, "approved", { prepareFails: true });
    expect(asked).toEqual([]);
    expect(result).toEqual({ content: "Not run: what this call needs looked up before it is asked could not be found out. Make the same call again.", isError: true });
  });
});

describe("`folder`, for what the file tools do not see", () => {
  test("asked of an admin, given, and the agent told to go on; a refusal comes before anyone is asked", async () => {
    const { result, asked } = await call("folder", { path: join(project, "app", "src"), access: "write" });
    expect(asked[0]).toMatchObject({ tool: "folder", grantable: false, hardlineClass: "folder", reason: `Nix asks to read and write ${project}.` });
    expect(result.content).toBe(`Nix can read and write ${project}. Go on with what you were doing there.`);
    expect(granted).toEqual([`nix ${project}`]);
    looked = { refused: "/etc is the system's own: no agent is given it." };
    const refused = await call("folder", { path: "/etc", access: "read" });
    expect(refused.asked).toEqual([]);
    expect(refused.result.content).toBe("Refused: /etc is the system's own: no agent is given it.");
  });

  test("at a folder that is the agent's own already it answers, and refuses nothing: nobody asked, and how a command its CLI's sandbox refused there is run", async () => {
    const shared = join(root, "install", ".nouride", "workspace", "shared");
    const mine = join(root, "install", ".nouride", "workspace", "private", "nix", "site");
    mkdirSync(mine, { recursive: true });
    const answer = (path: string) => ({
      content: `${path} is yours already, and nobody has to open it: read and write there with your own tools. Where your coding CLI's own sandbox refused a command there, run that command again asking for escalated permissions.`,
      isError: false,
    });
    for (const path of [shared, mine]) {
      // The root helper's sentence, and Nouride's own where every agent runs as its user.
      looked = { refused: `${path} is already the agent's own.` };
      for (const host of [undefined, { kind: "shared", user: "nouride" }] as const) {
        const { result, asked } = await call("folder", { path, access: "write" }, "approved", host ? { host } : {});
        expect({ asked, result }).toEqual({ asked: [], result: answer(path) });
      }
    }
    expect(granted).toEqual([]);
  });

  test("every agent that holds a file tool or exec has it, or a coding CLI's; one with neither does not; a CLI is lent it", () => {
    const { folderTool } = parts();
    const tools = createBuiltinTools({ security: DEFAULT_CONFIG.security });
    const names = (enabled: string[], external = false) =>
      resolveToolset(fakeAgent({ config: { ...fakeAgent().config, tools: { enabled, approvalRequired: [], blocked: [] }, ...(external ? { external: { cli: "claude-code", profile: "p" } } : {}) } }), tools, DEFAULT_CONFIG.security, { folderTool }).definitions.map((one) => one.name);
    expect(names(["read"])).toContain("folder");
    expect(names(["exec"])).toContain("folder");
    expect(names(["web_search"])).not.toContain("folder");
    expect(names([], true)).toContain("folder");
    expect(lends("folder")).toBe(true);
  });
});

describe("what the agent reads about it", () => {
  test("a command refused at a person's folder is pointed at `folder`, never at sudo; /usr keeps its own line", () => {
    expect(execHint("cat: /home/peb/projects/a.txt: Permission denied\n", 1)).toBe(
      "[hint] A folder outside your own is closed to you until a person lets you in: ask for it with `folder` (once, for the folder or its repository), then go on. Never tell a person to run sudo or change its permissions.",
    );
    expect(execHint("touch: cannot touch '/srv/data/x': Read-only file system\n", 1)).toContain("`folder`");
    expect(execHint("cp: cannot create regular file '/usr/local/bin/x': Permission denied\n", 1)).toContain("/usr is the system's");
  });

  test("refused at another agent's private folder, which nobody is let into, it is pointed at a copy and the shared folder, not at an ask that is refused", () => {
    const own = { privateDir: "/srv/nouride/workspace/private/nash", beside: () => ["fina", "nova"], folders: ["/srv/nouride/workspace/shared", "/srv/nouride/workspace/private/nova/site"] };
    const said = (output: string) => execHint(output, 1, undefined, own) ?? "";
    for (const line of ["cat: /srv/nouride/workspace/private/fina/notes/launch.md: Permission denied\n", "ls: cannot open directory '/srv/nouride/workspace/private/': Permission denied\n", "Error: EACCES: permission denied, open '/srv/nouride/workspace/private/fina/a.md'\n"]) {
      expect(said(line)).toContain("ask with `agent_copy`");
      expect(said(line)).toContain("do not ask for it with `folder`");
      expect(said(line)).toContain("the shared folder");
    }
    // Its own, one it was given there, and another's that was only named beside a refusal elsewhere: the line for any other folder.
    for (const line of ["bash: /srv/nouride/workspace/private/nash/run.sh: Permission denied\n", "touch: cannot touch '/srv/nouride/workspace/private/nova/site/a': Permission denied\n", "/srv/nouride/workspace/private/fina is not mine\ncat: /home/peb/a.txt: Permission denied\n"]) {
      expect(said(line)).toContain("ask for it with `folder`");
      expect(said(line)).not.toContain("agent_copy");
    }
  });

  test("a script of a folder it holds that is not executable is said to be that, and no folder is asked for", () => {
    const held = mkdtempSync(join(tmpdir(), "held-"));
    try {
      writeFileSync(join(held, "deploy.sh"), "echo hi\n", { mode: 0o644 });
      writeFileSync(join(held, "run"), "#!/usr/bin/env python3\n", { mode: 0o644 });
      writeFileSync(join(held, "data.txt"), "1\n", { mode: 0o444 });
      writeFileSync(join(held, "tool.sh"), "#!/bin/sh\n", { mode: 0o755 });
      const said = (file: string, folders = [held]) => execHint(`bash: line 1: ${join(held, file)}: Permission denied\n`, 126, undefined, { privateDir: "/w/private/nash", beside: () => [], folders }) ?? "";
      expect(said("deploy.sh")).toBe(`[hint] \`${join(held, "deploy.sh")}\` is not executable. Run it through its interpreter (\`bash <file>\` for a shell script), or \`chmod +x\` it first.`);
      expect(said("run")).toContain("is not executable");
      // Written to and refused, refused though it may run, or in a folder it does not hold: the line as before.
      for (const other of [said("data.txt"), said("tool.sh"), said("deploy.sh", [])]) expect(other).not.toContain("is not executable");
    } finally {
      rmSync(held, { recursive: true, force: true });
    }
  });

  test("the harness and a coding CLI's block say the ask in one line, and its folders", () => {
    expect(FOLDER_ASK).toContain("asked for with `folder`");
    expect(FOLDER_ASK).toContain("Never tell a person to run sudo, change its permissions or edit a file for it.");
    expect(foldersLine("/w/private/nix", "/w/shared", ["/home/peb/projects"], ["/home/peb/photos"])).toBe(
      "Your folders: your own, /w/private/nix, and /w/shared (every agent's, read and write), /home/peb/projects (read and write), /home/peb/photos (read only). A folder outside these you need is asked for with `folder` when your own tools are refused there: a person answers once, and you go on. Never tell a person to run sudo, change its permissions or edit a file for it.",
    );
  });
});
