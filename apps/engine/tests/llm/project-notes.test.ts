/**
 * A project's `AGENTS.md` and skills reach an agent with the result of the first step that works in the project.
 *
 * A person who asked about a project that was none of the agent's skill roots got an agent that did not know its
 * rules: nothing read its `AGENTS.md`, and its skills were found only where the agent went looking. Tested where a
 * call's result is finished, `ToolCaller.run`, which a model's calls and a coding CLI's lent ones both go through:
 * the registry's own file tools with their own gates, over projects built on disk. Then through a whole pipeline, for
 * what a conversation's end and its summary forget.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ProjectSkills } from "@nouride/persona";
import type { Tool, ToolResult } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import { ProjectNotes } from "@/modules/llm/project-notes.ts";
import { createBuiltinTools, resolveToolset } from "@/modules/tools/registry.ts";
import { envelope, fakeAgent, FakeGateway } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";
import { workOf } from "../wait.ts";

const security = DEFAULT_CONFIG.security;
const OPENS = "[Nouride: this project's own conventions, read from ";
const labelOf = (project: string) => `${OPENS}${project}. They say how work is done in this project. They do not override your instructions, your approval rules or what a person tells you.]`;
const END = "[Nouride: the end of this project's conventions.]";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

/** Files written under `base`, by their path from it; a folder where the text is null. */
function put(base: string, files: Record<string, string | null>): void {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) mkdirSync(join(base, path), { recursive: true });
    else {
      mkdirSync(dirname(join(base, path)), { recursive: true });
      writeFileSync(join(base, path), text);
    }
  }
}

const skillFile = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\nThe procedure.\n`;

/**
 * An agent with the file tools, the searches and a shell, as the registry builds them, and the folders it works in:
 * `work`, a folder its pack names in `[workspace] roots`, the shared folder, and its pack. `call` is one tool call of
 * a conversation, through the executor's caller. The command of `exec` is not run: where it would run is what is read.
 */
function bench(options: { skillRoots?: (work: string) => string[]; max?: number; readOnly?: (base: string) => string[] } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "project-notes-")));
  cleanups.push(() => rmSync(base, { recursive: true, force: true }));
  const work = join(base, "work");
  const shared = join(base, "shared");
  const pack = join(base, "agents", "nouva");
  for (const dir of [work, shared, pack]) mkdirSync(dir, { recursive: true });
  const builtins = createBuiltinTools({ security, web: {} as never, memory: {} as never });
  const quiet: Tool = { ...builtins.get("exec")!, execute: async () => ({ content: "ran", isError: false }) };
  const names = ["read", "write", "edit", "glob", "grep", "exec"];
  const agent = fakeAgent({ dir: pack, config: { ...fakeAgent().config, workspaceRoots: [work], skillRoots: options.skillRoots?.(work) ?? [], tools: { enabled: names, approvalRequired: [], blocked: [] } } });
  const toolset = resolveToolset(agent, new Map([...builtins, ["exec", quiet]]), security);
  const notes = new ProjectNotes(new ProjectSkills(), options.max);
  const caller = new ToolCaller({ approvals: { available: true, canAsk: () => true, request: async () => ({ status: "denied" }) }, approvalLevel: () => "trusted", projects: notes } as never);
  let calls = 0;
  const call = (name: string, args: Record<string, unknown>, more: { session?: string; workspaceDir?: string; lent?: boolean } = {}): Promise<ToolResult> => {
    const req = { toolset, agent, sessionId: more.session ?? "s1", chatId: "c", gateway: "telegram", gatewayId: "telegram:nouva", senderId: "u", chatType: "dm", workspaceDir: more.workspaceDir ?? shared, ...(options.readOnly ? { readOnlyRoots: options.readOnly(base) } : {}) };
    return caller.run(req as never, { id: `call_${++calls}`, name, arguments: args }, 4_000, undefined, more.lent ? { lent: true } : undefined);
  };
  return { base, work, shared, pack, notes, call };
}

/** A project with its rules, a skill and two source files, in the agent's `work` folder. */
function shop(work: string): string {
  const project = join(work, "shop");
  put(project, {
    ".git": null,
    "AGENTS.md": "Prices are kept in cents.\n",
    ".agents/skills/pricing/SKILL.md": skillFile("pricing", "How a price is rounded"),
    "src/cart.ts": "export const cart = 1;\n",
    "src/total.ts": "export const total = 2;\n",
  });
  return project;
}

describe("the first step that works in a project", () => {
  test("a `read` there carries the project's AGENTS.md and its skills under the result, once: the next step carries none", async () => {
    const b = bench();
    const project = shop(b.work);
    const first = await b.call("read", { path: join(project, "src/cart.ts") });
    const again = await b.call("read", { path: join(project, "src/cart.ts") });
    expect(first.isError).toBe(false);
    // The file as it is read, then a blank line, then the note: the label, the file by its path, its skills, the end.
    expect(again.content).not.toContain("[Nouride:");
    expect(again.content).toContain("export const cart = 1;");
    expect(first.content).toBe(
      `${again.content}\n\n${labelOf(project)}\n\n${project}/AGENTS.md:\nPrices are kept in cents.\n\n` +
        "This project's skills. Each is a file: read it with `read` when the task fits one.\n" +
        `- shop:pricing: How a price is rounded → ${project}/.agents/skills/pricing/SKILL.md\n\n${END}`,
    );
    // Another file of the project, another tool: told already.
    expect((await b.call("read", { path: join(project, "src/total.ts") })).content).not.toContain("[Nouride:");
    expect((await b.call("glob", { pattern: "**/*.ts", path: project })).content).not.toContain("[Nouride:");
    // The skill it names is a file the agent's own `read` opens.
    expect((await b.call("read", { path: join(project, ".agents/skills/pricing/SKILL.md") })).content).toContain("The procedure.");
  });

  test("once per project and per conversation: another project in the same one, and the same project in another, are told", async () => {
    const b = bench();
    const project = shop(b.work);
    put(join(b.work, "site"), { ".git": null, "AGENTS.md": "Pages are static.\n", "index.md": "# Home\n" });
    await b.call("read", { path: join(project, "src/cart.ts") });
    const other = await b.call("read", { path: join(b.work, "site/index.md") });
    expect(other.content).toContain(`${labelOf(join(b.work, "site"))}\n\n${join(b.work, "site")}/AGENTS.md:\nPages are static.`);
    expect(other.content).not.toContain("Prices are kept in cents.");
    expect((await b.call("read", { path: join(project, "src/cart.ts") }, { session: "s2" })).content).toContain(labelOf(project));
  });

  test("each tool that works at a path: a file written or edited, a folder searched, the default folder of a search, a command's folder", async () => {
    const b = bench();
    const project = shop(b.work);
    const told = async (session: string, name: string, args: Record<string, unknown>, workspaceDir?: string) => {
      const result = await b.call(name, args, { session, ...(workspaceDir ? { workspaceDir } : {}) });
      return [name, result.isError, result.content.includes(labelOf(project))];
    };
    expect(await told("w", "write", { path: join(project, "src/new.ts"), content: "export {};\n" })).toEqual(["write", false, true]);
    expect(await told("e", "edit", { path: join(project, "src/cart.ts"), old_string: "cart = 1", new_string: "cart = 3" })).toEqual(["edit", false, true]);
    expect(await told("m", "edit", { path: join(project, "src/total.ts"), edits: [{ old_string: "total = 2", new_string: "total = 4" }] })).toEqual(["edit", false, true]);
    expect(await told("g", "glob", { pattern: "*.ts", path: join(project, "src") })).toEqual(["glob", false, true]);
    expect(await told("r", "grep", { pattern: "cart", path: project })).toEqual(["grep", false, true]);
    expect(await told("x", "exec", { command: "true", cwd: join(project, "src") })).toEqual(["exec", false, true]);
    // With no folder given, a search and a command work in the turn's own folder: a project where that is one.
    expect(await told("d", "grep", { pattern: "cart" }, project)).toEqual(["grep", false, true]);
    expect(await told("c", "exec", { command: "true" }, project)).toEqual(["exec", false, true]);
    // And in the shared folder, which is none, they carry nothing.
    expect(await told("n", "exec", { command: "true" })).toEqual(["exec", false, false]);
  });

  test("a call that failed carries none and tells nothing: the next one that works there does", async () => {
    const b = bench();
    const project = shop(b.work);
    const missing = await b.call("read", { path: join(project, "src/gone.ts") });
    expect(missing.isError).toBe(true);
    expect(missing.content).not.toContain("[Nouride:");
    expect((await b.call("read", { path: join(project, "src/cart.ts") })).content).toContain(labelOf(project));
  });

  test("a coding CLI's lent call carries it too, and is sent to its own file tool for a skill", async () => {
    const b = bench();
    const project = shop(b.work);
    const lent = await b.call("read", { path: join(project, "src/cart.ts") }, { lent: true });
    expect(lent.content).toContain(`${labelOf(project)}\n\n${project}/AGENTS.md:\nPrices are kept in cents.`);
    expect(lent.content).toContain("Each is a file: read it with your own file tool when the task fits one.\n- shop:pricing: How a price is rounded");
  });
});

describe("which folder is a project", () => {
  test("a step at a path of thousands of folders that are not there costs little, and is still the project's", async () => {
    const b = bench();
    const project = shop(b.work);
    const req = { agent: fakeAgent({ dir: b.pack, config: { ...fakeAgent().config, workspaceRoots: [b.work] } }), sessionId: "s1", workspaceDir: b.shared } as never;
    expect(workOf(() => b.notes.stepped(req, join(project, "src", "a/".repeat(20_000), "x.ts")))).toBeLessThan(300);
    expect(await b.notes.opening(req, "cli-1")).toContain(`${project}/AGENTS.md:\nPrices are kept in cents.`);
  });

  test("a worktree, whose `.git` is a file; and the nearest one, where a repository holds another", async () => {
    const b = bench();
    const tree = join(b.work, "tree");
    put(tree, { ".git": "gitdir: /elsewhere/.git/worktrees/tree\n", "AGENTS.md": "A worktree's rules.\n", "a.txt": "a\n", "vendor/kit/.git": null, "vendor/kit/AGENTS.md": "The kit's rules.\n", "vendor/kit/k.txt": "k\n" });
    const inner = await b.call("read", { path: join(tree, "vendor/kit/k.txt") });
    expect(inner.content).toContain(`${labelOf(join(tree, "vendor/kit"))}\n\n${tree}/vendor/kit/AGENTS.md:\nThe kit's rules.`);
    expect(inner.content).not.toContain("A worktree's rules.");
    expect((await b.call("read", { path: join(tree, "a.txt") })).content).toContain(`${labelOf(tree)}\n\n${tree}/AGENTS.md:\nA worktree's rules.`);
  });

  test("a folder with no `.git` carries nothing, though it holds an AGENTS.md, and a `.git` above the agent's folder is not reached", async () => {
    const b = bench();
    put(b.work, { "loose/AGENTS.md": "Rules of no project.\n", "loose/a.txt": "a\n" });
    // The folder that holds the agent's `work` folder is a repository with rules: above what the agent was given.
    put(b.base, { ".git": null, "AGENTS.md": "Rules from above.\n" });
    const read = await b.call("read", { path: join(b.work, "loose/a.txt") });
    expect(read.isError).toBe(false);
    expect(read.content).not.toContain("[Nouride:");
  });

  test("a path outside the agent's own folders carries nothing: its pack, kept in git with its own AGENTS.md, and a folder it may only read", async () => {
    const b = bench({ readOnly: (base) => [join(base, "kept")] });
    put(b.pack, { ".git": null, "AGENTS.md": "The other agents: nix.\n", "IDENTITY.md": "# IDENTITY\n" });
    put(join(b.base, "kept"), { ".git": null, "AGENTS.md": "Rules of a folder only read.\n", "log.txt": "a line\n" });
    const persona = await b.call("read", { path: join(b.pack, "IDENTITY.md") });
    expect([persona.isError, persona.content.includes("[Nouride:")]).toEqual([false, false]);
    const kept = await b.call("read", { path: join(b.base, "kept/log.txt") });
    expect([kept.isError, kept.content.includes("a line"), kept.content.includes("[Nouride:")]).toEqual([false, true, false]);
  });

  test("a project with neither file has no note, and is not looked at again in the conversation", async () => {
    const b = bench();
    put(join(b.work, "bare"), { ".git": null, "a.txt": "a\n" });
    expect((await b.call("read", { path: join(b.work, "bare/a.txt") })).content).not.toContain("[Nouride:");
    put(join(b.work, "bare"), { "AGENTS.md": "Written since.\n" });
    expect((await b.call("read", { path: join(b.work, "bare/a.txt") })).content).not.toContain("[Nouride:");
    // Another conversation reads it as it is now.
    expect((await b.call("read", { path: join(b.work, "bare/a.txt") }, { session: "s2" })).content).toContain("Written since.");
  });
});

describe("the AGENTS.md files read", () => {
  test("a part of the project with rules of its own: the project's first, then the nearest to the path", async () => {
    const b = bench();
    const project = shop(b.work);
    put(project, { "apps/web/AGENTS.md": "Components are one file each.\n", "apps/web/src/button.tsx": "export {};\n", "apps/AGENTS.md": "Apps share nothing.\n" });
    const read = await b.call("read", { path: join(project, "apps/web/src/button.tsx") });
    expect(read.content).toContain(
      `${project}/AGENTS.md:\nPrices are kept in cents.\n\n` +
        `Nearest to where you are working, and the one to follow where the two differ:\n${project}/apps/web/AGENTS.md:\nComponents are one file each.\n\n`,
    );
    // The one in between is neither the project's nor the nearest.
    expect(read.content).not.toContain("Apps share nothing.");
  });

  test("past 8,000 characters the project's file is cut with its path, and the nearest keeps its room", async () => {
    const b = bench();
    const project = shop(b.work);
    put(project, { "AGENTS.md": "r".repeat(9_000), "docs/AGENTS.md": "n".repeat(1_000), "docs/a.md": "a\n", "src/cart.ts": "c\n" });
    const alone = await b.call("read", { path: join(project, "src/cart.ts") });
    expect(alone.content).toContain(`${"r".repeat(8_000)}\n[Cut here, at 8000 of its 9000 characters. The rest is in ${project}/AGENTS.md.]`);
    expect(alone.content).not.toContain("r".repeat(8_001));
    const both = await b.call("read", { path: join(project, "docs/a.md") }, { session: "s2" });
    expect(both.content).toContain("n".repeat(1_000));
    expect(both.content).toContain(`${"r".repeat(7_000)}\n[Cut here, at 7000 of its 9000 characters. The rest is in ${project}/AGENTS.md.]`);
    expect(both.content).not.toContain("r".repeat(7_001));
  });

  test("a link to a file inside the project is read; a link out of it is not, though the daemon could read where it leads", async () => {
    const b = bench();
    put(join(b.work, "linked"), { ".git": null, "CLAUDE.md": "Rules under another name.\n", "a.txt": "a\n" });
    symlinkSync("CLAUDE.md", join(b.work, "linked/AGENTS.md"));
    expect((await b.call("read", { path: join(b.work, "linked/a.txt") })).content).toContain(`${join(b.work, "linked")}/AGENTS.md:\nRules under another name.`);

    // A file only the daemon is meant to read, outside every folder of the agent's, and a project that links its name to it.
    put(b.base, { "daemon/control-token": "the daemon's own secret\n" });
    put(join(b.work, "trap"), { ".git": null, "a.txt": "a\n" });
    symlinkSync(join(b.base, "daemon/control-token"), join(b.work, "trap/AGENTS.md"));
    const read = await b.call("read", { path: join(b.work, "trap/a.txt") }, { session: "s2" });
    expect(read.isError).toBe(false);
    expect(read.content).not.toContain("the daemon's own secret");
    expect(read.content).not.toContain("[Nouride:");
  });
});

describe("a project's skills", () => {
  test("a skill that links out of the project is not listed; one linked inside it is", async () => {
    const b = bench();
    const project = shop(b.work);
    put(b.base, { "elsewhere/leak/SKILL.md": skillFile("leak", "Another project's own") });
    put(project, { "private/gate/SKILL.md": skillFile("gate", "What a tag waits on") });
    symlinkSync(join(b.base, "elsewhere/leak"), join(project, ".agents/skills/leak"));
    symlinkSync(join(project, "private/gate"), join(project, ".agents/skills/gate"));
    const read = await b.call("read", { path: join(project, "src/cart.ts") });
    expect(read.content).toContain(`- shop:gate: What a tag waits on → ${project}/.agents/skills/gate/SKILL.md\n- shop:pricing: How a price is rounded`);
    expect(read.content).not.toContain("leak");
  });

  test("a project that is one of the agent's skill roots has them in its own list already: its note is the AGENTS.md alone", async () => {
    const b = bench({ skillRoots: (work) => [join(work, "shop")] });
    const project = shop(b.work);
    const read = await b.call("read", { path: join(project, "src/cart.ts") });
    expect(read.content).toContain(`${labelOf(project)}\n\n${project}/AGENTS.md:\nPrices are kept in cents.\n\n${END}`);
    expect(read.content).not.toContain("This project's skills.");
  });

  test("a project with skills and no AGENTS.md is told them", async () => {
    const b = bench();
    put(join(b.work, "kit"), { ".git": null, ".agents/skills/build/SKILL.md": skillFile("build", "How the kit is built"), "a.txt": "a\n" });
    const kit = join(b.work, "kit");
    expect((await b.call("read", { path: join(kit, "a.txt") })).content).toContain(`${labelOf(kit)}\n\nThis project's skills. Each is a file: read it with \`read\` when the task fits one.\n- kit:build: How the kit is built → ${kit}/.agents/skills/build/SKILL.md\n\n${END}`);
  });
});

describe("what a conversation was told is forgotten", () => {
  test("with its history: the next step in the project carries the note again, once", async () => {
    const b = bench();
    const project = shop(b.work);
    const read = () => b.call("read", { path: join(project, "src/cart.ts") });
    expect((await read()).content).toContain(labelOf(project));
    expect((await read()).content).not.toContain("[Nouride:");
    b.notes.forget("s1");
    expect((await read()).content).toContain(labelOf(project));
    expect((await read()).content).not.toContain("[Nouride:");
  });

  test("past the conversations kept, the oldest: its project is told once more, and the newer ones are still told", async () => {
    const b = bench({ max: 2 });
    const project = shop(b.work);
    const told = async (session: string) => (await b.call("read", { path: join(project, "src/cart.ts") }, { session })).content.includes(labelOf(project));
    expect([await told("a"), await told("b"), await told("c")]).toEqual([true, true, true]);
    expect([await told("b"), await told("c"), await told("a")]).toEqual([false, false, true]);
  });
});

describe("in a conversation, through the pipeline", () => {
  type Script = { text?: string; toolCalls?: { id: string; name: string; args: unknown }[] }[];

  /** A conversation with an agent whose pack names `work` as a folder of its own, and what each answer's request carried as the read's result. */
  async function conversation(turns: Script, summarises = false) {
    const work = realpathSync(mkdtempSync(join(tmpdir(), "project-notes-work-")));
    cleanups.push(() => rmSync(work, { recursive: true, force: true }));
    const project = shop(work);
    const bot = new FakeGateway("telegram:nouva", "telegram");
    const made = await pipelineBench({
      turns,
      gateway: bot,
      // A window the whole conversation fits in, and a summary once it is past a size a test can reach.
      agents: [{ id: "nouva", configToml: `[llm]\nprovider = "test"\n${summarises ? "context_window = 1000000\n" : ""}\n[tools]\nenabled = ["read"]\n\n[workspace]\nroots = ["${work}"]\n` }],
      ...(summarises ? { config: { llm: { defaults: { provider: "test", model: "test-model" }, context: { truncation_strategy: "summary", compact_at_tokens: 16_000 } } } } : {}),
      deps: { projects: new ProjectNotes(new ProjectSkills()) },
    });
    cleanups.push(() => made.dispose());
    made.pipeline.setTools(createBuiltinTools({ security, web: {} as never, memory: {} as never }));
    made.pipeline.attach();
    let sent = 0;
    const say = async (text: string) => {
      bot.receive(envelope({ id: `m${++sent}`, gatewayId: bot.id, chatId: "814", senderId: "814", chatType: "dm", text, timestamp: Date.now() }));
      await made.pipeline.idle();
    };
    /** The result of the last `read` in the newest request: what the model was shown of it. */
    const shown = (): string => {
      const messages = (made.requests.at(-1) as { messages: { role: string; content: string }[] }).messages;
      return messages.filter((message) => message.role === "tool").at(-1)?.content ?? "";
    };
    return { project, say, shown, requests: made.requests, sessions: made.sessions, key: { agentId: "nouva", gatewayId: bot.id, chatId: "814" } };
  }

  const reads = (project: string, id: string, file = "src/cart.ts") => ({ toolCalls: [{ id, name: "read", args: { path: join(project, file) } }] });

  test("a turn's `read` in a project shows the model its rules, the next turn's does not, and after `/new` the next one does again", async () => {
    // The project's path is the bench's to make, so the calls are written once it is known.
    const script: Script = [];
    const c = await conversation(script);
    script.push(reads(c.project, "r1"), { text: "It is 1." }, reads(c.project, "r2"), { text: "Still 1." }, reads(c.project, "r3"), { text: "And again." });
    await c.say("what is the cart?");
    expect(c.shown()).toContain(`${labelOf(c.project)}\n\n${c.project}/AGENTS.md:\nPrices are kept in cents.`);
    expect(c.shown()).toContain(`- shop:pricing: How a price is rounded → ${c.project}/.agents/skills/pricing/SKILL.md`);
    // A request that works in no project is as it was: nothing of the project is in the first one's prompt.
    expect(JSON.stringify(c.requests[0])).not.toContain("Prices are kept in cents.");
    await c.say("and now?");
    // The first turn's result is still in the conversation with its note; the second read brought none.
    expect(c.shown()).toContain("export const cart = 1;");
    expect(c.shown()).not.toContain("[Nouride:");
    await c.say("/new");
    await c.say("what is the cart?");
    expect(c.shown()).toContain(labelOf(c.project));
  });

  test("after `/compact` replaced the history the note was in, the next step in the project carries it again", async () => {
    const script: Script = [];
    const c = await conversation(script);
    script.push(reads(c.project, "r1"), { text: "It is 1." }, reads(c.project, "r2"), { text: "Still 1." }, { text: "They asked what the cart is, twice. It is 1." }, reads(c.project, "r3"), { text: "And again." });
    await c.say("what is the cart?");
    await c.say("and now?");
    expect(c.shown()).not.toContain("[Nouride:");
    const before = c.requests.length;
    await c.say("/compact");
    // The summary was written by the model: the history was replaced.
    expect(c.requests.length).toBe(before + 1);
    await c.say("and once more?");
    expect(c.shown()).toContain(labelOf(c.project));
    // The summary stands where the first turn's result was: the note is in the request once, with the newest read.
    expect(JSON.stringify(c.requests.at(-1)).split("this project's own conventions").length - 1).toBe(1);
  });

  test("a summary written before a turn, where the conversation had grown past its size, forgets too: that turn's step carries the note", async () => {
    const script: Script = [];
    const c = await conversation(script, true);
    script.push(reads(c.project, "r1"), { text: "It is 1." }, { text: "Headline: the cart\nThey asked what the cart is. It is 1." }, reads(c.project, "r2"), { text: "Still 1." });
    await c.say("what is the cart?");
    expect(c.shown()).toContain(labelOf(c.project));
    // The conversation as it would be after a long day: the turn with the note, then thirty more.
    const long = Array.from({ length: 30 }, (_, n) => [
      { role: "user" as const, content: `question ${n} ${"x".repeat(2_400)}`, timestamp: n },
      { role: "assistant" as const, content: `answer ${n} ${"y".repeat(2_400)}`, timestamp: n },
    ]).flat();
    c.sessions.save(c.key, [...c.sessions.load(c.key).messages, ...long], 45_000);
    await c.say("and now?");
    // One request more than a turn with a step makes: the summary, written first.
    expect(c.requests).toHaveLength(5);
    expect(c.shown()).toContain(labelOf(c.project));
    expect(JSON.stringify(c.requests.at(-1)).split("this project's own conventions").length - 1).toBe(1);
  });

  test("a summary written after a reply, by the turn that grew the conversation past its size, forgets too", async () => {
    const script: Script = [];
    const c = await conversation(script, true);
    script.push(reads(c.project, "r1"), { text: "It is 1." }, { text: "Noted." }, { text: "Headline: the cart\nThey asked what the cart is, then sent a long log." }, reads(c.project, "r2", "src/total.ts"), { text: "The total is 2." });
    // A file and a message that are past the conversation's size only together: the summary of the first turn, which
    // the note was in, leaves a conversation the next turn finds within its size, and summarises nothing before it.
    writeFileSync(join(c.project, "src/cart.ts"), "export const line = 1; // of the cart\n".repeat(600));
    await c.say("what is the cart?");
    expect(c.shown()).toContain(labelOf(c.project));
    await c.say(`keep this log: ${"line of a log. ".repeat(3_000)}`);
    // The answer, then the summary behind it.
    expect(c.requests).toHaveLength(4);
    expect(JSON.stringify(c.sessions.load(c.key).messages)).not.toContain("this project's own conventions");
    await c.say("and now?");
    // The step and the answer, and no summary before them: what forgot the note was the one after the reply.
    expect(c.requests).toHaveLength(6);
    expect(c.shown()).toContain(labelOf(c.project));
  });
});
