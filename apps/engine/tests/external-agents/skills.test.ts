/**
 * An external agent's Nouride skills reach its CLI (0.8.1): copied into the CLI's skills folder in the agent's own
 * folder, so the Skills tab means the same for it as for any agent. Written only when they changed; a skill switched off
 * is taken out; a skill the person put there themselves is never touched.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILT_IN_CLIS, type CliRow } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import { runAgentCommandsThrough, runCommand } from "@nouride/runtime";
import { privateWorkspace } from "@nouride/persona";
import { cliRows, parseExternalClis } from "@/modules/config/global/external-clis.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { neverForCli, syncSkills, toolsOfCli } from "@/modules/external-agents/skills.ts";
import { eventually } from "../wait.ts";

const dirs: string[] = [];
afterEach(() => {
  runAgentCommandsThrough(null);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ROW = { id: "fake", name: "Fake CLI", skillsDir: ".claude/skills" } as CliRow;

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "external-skills-"));
  dirs.push(dir);
  const skill = (name: string) => {
    mkdirSync(join(dir, "pool", name, "references"), { recursive: true });
    writeFileSync(join(dir, "pool", name, "SKILL.md"), `---\nname: ${name}\n---\nDo ${name}.\n`);
    writeFileSync(join(dir, "pool", name, "references", "more.md"), `More on ${name}.\n`);
    return { name, description: name, path: join(dir, "pool", name, "SKILL.md") };
  };
  const folder = join(dir, "private");
  mkdirSync(join(folder, ".claude", "skills", "mine"), { recursive: true });
  writeFileSync(join(folder, ".claude", "skills", "mine", "SKILL.md"), "The person's own.\n");
  const runs: string[][] = [];
  const run: typeof runCommand = (cmd, opts) => (runs.push(cmd), runCommand(cmd, { ...opts, agent: undefined }));
  // Its Nouride tools, both lent to a CLI where its pack holds them: `send`, and `nouride` unless a test leaves it out.
  const agent = (skills: ReturnType<typeof skill>[], enabled = ["send", "nouride"]) => ({ config: { id: "coder", tools: { enabled } }, skills }) as unknown as LoadedAgent;
  return { folder, skill, run, runs, agent };
}

describe("an external agent's skills in its CLI", () => {
  test("are copied whole where the CLI reads a project's, once, and the person's own are left alone", async () => {
    const { folder, skill, run, runs, agent } = setup();
    const skills = [skill("deploy"), skill("review")];
    await syncSkills(agent(skills), ROW, folder, run);
    expect(readFileSync(join(folder, ".claude/skills/deploy/SKILL.md"), "utf8")).toContain("Do deploy.");
    expect(readFileSync(join(folder, ".claude/skills/review/references/more.md"), "utf8")).toBe("More on review.\n");
    const writes = runs.length;
    await syncSkills(agent(skills), ROW, folder, run);
    expect(runs.length).toBe(writes);
    // Switched off: taken out, and only it — a skill that did not change is not taken out and written again, which a
    // CLI watching the folder saw as gone meanwhile (the full suite caught the deploy skill missing). The person's own: kept.
    const unchanged = statSync(join(folder, ".claude/skills/deploy/SKILL.md")).ino;
    await syncSkills(agent([skills[0]!]), ROW, folder, run);
    expect(statSync(join(folder, ".claude/skills/deploy/SKILL.md")).ino).toBe(unchanged);
    expect(existsSync(join(folder, ".claude/skills/review"))).toBe(false);
    expect(existsSync(join(folder, ".claude/skills/deploy/SKILL.md"))).toBe(true);
    expect(readFileSync(join(folder, ".claude/skills/mine/SKILL.md"), "utf8")).toBe("The person's own.\n");
  });

  test("one of the person's own is not replaced by Nouride's of the same name, and it is said once", async () => {
    const { folder, skill, run, agent } = setup();
    writeFileSync(join(folder, ".claude/skills/mine/notes.md"), "Notes.\n");
    symlinkSync(join(folder, "elsewhere"), join(folder, ".claude/skills/linked"));
    const skills = [skill("mine"), skill("linked"), skill("deploy")];
    const said: string[][] = [];
    const sync = (held: typeof skills) => syncSkills(agent(held), ROW, folder, run, [], (names) => said.push(names));
    expect(await sync(skills)).toEqual([]);
    await sync(skills);
    expect(said).toEqual([["mine", "linked"]]);
    expect(readFileSync(join(folder, ".claude/skills/mine/SKILL.md"), "utf8")).toBe("The person's own.\n");
    expect(readFileSync(join(folder, ".claude/skills/mine/notes.md"), "utf8")).toBe("Notes.\n");
    expect(existsSync(join(folder, ".claude/skills/mine/references"))).toBe(false);
    expect(readlinkSync(join(folder, ".claude/skills/linked"))).toBe(join(folder, "elsewhere"));
    expect(existsSync(join(folder, ".claude/skills/deploy/SKILL.md"))).toBe(true);
    // Nor taken out when Nouride's is switched off: it was never Nouride's.
    await sync([]);
    expect(existsSync(join(folder, ".claude/skills/mine/notes.md"))).toBe(true);
    expect(existsSync(join(folder, ".claude/skills/deploy"))).toBe(false);
  });

  test("a copy stopped halfway is finished by the next one, not taken for the person's own", async () => {
    const { folder, skill, run, agent } = setup();
    const review = skill("review");
    const stopped: typeof runCommand = async (cmd, opts) => {
      await run(cmd, opts);
      throw new Error("the daemon stopped");
    };
    await expect(syncSkills(agent([review]), ROW, folder, stopped)).rejects.toThrow("the daemon stopped");
    writeFileSync(join(folder, ".claude/skills/review/SKILL.md"), "half");
    await syncSkills(agent([review]), ROW, folder, run);
    expect(readFileSync(join(folder, ".claude/skills/review/SKILL.md"), "utf8")).toContain("Do review.");
    await syncSkills(agent([]), ROW, folder, run);
    expect(existsSync(join(folder, ".claude/skills/review"))).toBe(false);
  });

  test("a skill given a new name leaves no folder of its old one beside the new", async () => {
    // What an update that renames a built-in skill is to the copy: the agent holds the new name and no longer the old.
    const { folder, skill, run, agent } = setup();
    await syncSkills(agent([skill("typeset"), skill("deploy")]), ROW, folder, run);
    expect(existsSync(join(folder, ".claude/skills/typeset/SKILL.md"))).toBe(true);
    await syncSkills(agent([skill("documents"), skill("deploy")]), ROW, folder, run);
    expect(existsSync(join(folder, ".claude/skills/typeset"))).toBe(false);
    expect(readFileSync(join(folder, ".claude/skills/documents/SKILL.md"), "utf8")).toContain("Do documents.");
    expect(readFileSync(join(folder, ".claude/skills/.nouride-skills"), "utf8")).not.toContain("typeset");
    // A folder of the old name the person put there themselves is not Nouride's to take out.
    expect(readFileSync(join(folder, ".claude/skills/mine/SKILL.md"), "utf8")).toBe("The person's own.\n");
  });

  test("a file edited inside a skill — not its SKILL.md — is copied again", async () => {
    // Its folder's and its SKILL.md's ages were what said it changed: an edit in references/ never reached the CLI.
    const { folder, skill, run, agent } = setup();
    const review = skill("review");
    await syncSkills(agent([review]), ROW, folder, run);
    writeFileSync(join(review.path, "..", "references", "more.md"), "More on review, edited.\n");
    await syncSkills(agent([review]), ROW, folder, run);
    expect(readFileSync(join(folder, ".claude/skills/review/references/more.md"), "utf8")).toBe("More on review, edited.\n");
  });

  test("not a skill that needs a tool the CLI neither has nor is lent (0.8.1, the live box)", async () => {
    // Nix was given the nouride skill, which sends it to the `nouride` tool — not one a CLI has, nor one its pack held.
    const { folder, skill, run, agent } = setup();
    const cli = { ...skill("nouride"), needsTools: ["exec", "nouride"] };
    const deploy = { ...skill("deploy"), needsTools: ["exec", "read", "send"] };
    await syncSkills(agent([cli, deploy], ["send"]), ROW, folder, run);
    expect(existsSync(join(folder, ".claude/skills/nouride"))).toBe(false);
    expect(existsSync(join(folder, ".claude/skills/deploy/SKILL.md"))).toBe(true);
  });

  test("an agent whose pack holds `nouride` is given the skill that needs it, the orchestrator or not; a tool nobody on a CLI is lent still leaves a skill out", async () => {
    // The tool switched on for an agent that is not the orchestrator did nothing: its CLI was not given the skill.
    const { folder, skill, run, agent } = setup();
    const cli = { ...skill("nouride"), needsTools: ["exec", "nouride"] };
    const updater = { ...skill("updater"), needsTools: ["no_such_tool"] };
    await syncSkills(agent([cli, updater]), ROW, folder, run);
    expect([existsSync(join(folder, ".claude/skills/nouride/SKILL.md")), existsSync(join(folder, ".claude/skills/updater"))]).toEqual([true, false]);
    expect([neverForCli("nouride"), neverForCli("no_such_tool"), neverForCli("exec")]).toEqual([false, true, false]);
    expect([toolsOfCli(["nouride", "send"]).includes("nouride"), toolsOfCli(["send"]).includes("nouride"), toolsOfCli(["no_such_tool"]).includes("no_such_tool")]).toEqual([true, false, false]);
  });

  test("a link in a skill is copied as a link, not read as a file — and the skill not left out (0.8.1, the live box)", async () => {
    // x-twitter-poster links node_modules/playwright to the box's own; read as a file it was a folder, and the whole
    // skill was skipped as unreadable.
    const { folder, skill, run, agent } = setup();
    const poster = skill("poster");
    const shared = join(folder, "..", "global-playwright");
    mkdirSync(shared, { recursive: true });
    mkdirSync(join(poster.path, "..", "tools", "node_modules"), { recursive: true });
    symlinkSync(shared, join(poster.path, "..", "tools", "node_modules", "playwright"));
    expect(await syncSkills(agent([poster]), ROW, folder, run)).toEqual([]);
    expect(readlinkSync(join(folder, ".claude/skills/poster/tools/node_modules/playwright"))).toBe(shared);
    expect(readFileSync(join(folder, ".claude/skills/poster/SKILL.md"), "utf8")).toContain("Do poster.");
  });

  test("its list of what Nouride copied, made a link, is not read through: the copy is refused, nothing else read (0.8.1)", async () => {
    const { folder, skill, run, agent } = setup();
    const elsewhere = join(folder, "..", "elsewhere.txt");
    writeFileSync(elsewhere, "not the agent's\n");
    symlinkSync(elsewhere, join(folder, ".claude/skills/.nouride-skills"));
    await expect(syncSkills(agent([skill("deploy")]), ROW, folder, run)).rejects.toThrow("is a link");
    expect(readFileSync(elsewhere, "utf8")).toBe("not the agent's\n");
  });

  test("a CLI that reads no project skills gets none", async () => {
    const { folder, skill, run, runs, agent } = setup();
    await syncSkills(agent([skill("deploy")]), { ...ROW, skillsDir: undefined } as CliRow, folder, run);
    expect(runs).toEqual([]);
  });

  test("a skill it cannot read is left out and named; the others are still copied (0.8.1, the live box)", async () => {
    // A skill an agent made was the daemon's alone to read (750): copying as the agent stopped every other skill too.
    const { folder, skill, run, agent } = setup();
    const locked = skill("locked");
    chmodSync(join(locked.path, ".."), 0o000);
    try {
      expect(await syncSkills(agent([locked, skill("deploy")]), ROW, folder, run)).toEqual(["locked"]);
      expect(readFileSync(join(folder, ".claude/skills/deploy/SKILL.md"), "utf8")).toContain("Do deploy.");
    } finally {
      chmodSync(join(locked.path, ".."), 0o755);
    }
  });

  test("a new version that cannot be read leaves the old copy in place, is said once for each change, and is tried again", async () => {
    const { folder, skill, run, runs, agent } = setup();
    const review = skill("review");
    const fresh = skill("fresh");
    const copy = join(folder, ".claude/skills/review/SKILL.md");
    const sync = () => syncSkills(agent([review, fresh]), ROW, folder, run);
    await syncSkills(agent([review]), ROW, folder, run);
    writeFileSync(join(review.path, "..", "references", "more.md"), "More on review, edited.\n");
    const locked = [join(review.path, "..", "references", "more.md"), join(fresh.path, "..", "SKILL.md")];
    for (const file of locked) chmodSync(file, 0o000);
    try {
      expect((await sync()).sort()).toEqual(["fresh", "review"]);
      expect(readFileSync(copy, "utf8")).toContain("Do review.");
      expect(existsSync(join(folder, ".claude/skills/fresh"))).toBe(false);
      const writes = runs.length;
      expect(await sync()).toEqual([]);
      expect(runs.length).toBe(writes);
      writeFileSync(join(review.path, "..", "references", "added.md"), "Added.\n");
      expect(await sync()).toEqual(["review"]);
    } finally {
      for (const file of locked) chmodSync(file, 0o644);
    }
    expect(await sync()).toEqual([]);
    expect(readFileSync(join(folder, ".claude/skills/review/references/more.md"), "utf8")).toBe("More on review, edited.\n");
    expect(existsSync(join(folder, ".claude/skills/fresh/SKILL.md"))).toBe(true);
    // Still Nouride's after failing: switched off, both are taken out.
    await syncSkills(agent([]), ROW, folder, run);
    expect(existsSync(join(folder, ".claude/skills/review"))).toBe(false);
  });

  test("a folder of a skill that may not be opened is not an empty one: its files stay in the old copy, and the skill is named", async () => {
    const { folder, skill, run, agent } = setup();
    const review = skill("review");
    const sync = () => syncSkills(agent([review]), ROW, folder, run);
    await sync();
    const closed = join(review.path, "..", "references");
    const copy = join(folder, ".claude/skills/review/references/more.md");
    chmodSync(closed, 0o000);
    try {
      expect(await sync()).toEqual(["review"]);
      expect(readFileSync(copy, "utf8")).toBe("More on review.\n");
    } finally {
      chmodSync(closed, 0o755);
    }
    expect(await sync()).toEqual([]);
    expect(readFileSync(copy, "utf8")).toBe("More on review.\n");
  });

  test("a skill whose folder went since the agent loaded is taken out, not named as one it could not read (0.8.8, the live box)", async () => {
    // Three skill drafts approved one after another: each reloaded every pack, and a reload's copy that waited behind the
    // one before still held github-pr, archived by a merge meanwhile — "could not read some skills" for each CLI agent.
    const { folder, skill, run, agent } = setup();
    const [deploy, merged] = [skill("deploy"), skill("github-pr")];
    await syncSkills(agent([deploy, merged]), ROW, folder, run);
    expect(existsSync(join(folder, ".claude/skills/github-pr/SKILL.md"))).toBe(true);
    renameSync(join(merged.path, ".."), join(folder, "..", "archived-github-pr"));
    expect(await syncSkills(agent([deploy, merged]), ROW, folder, run)).toEqual([]);
    expect(existsSync(join(folder, ".claude/skills/github-pr"))).toBe(false);
    expect(readFileSync(join(folder, ".claude/skills/.nouride-skills"), "utf8")).not.toContain("github-pr");
    expect(readFileSync(join(folder, ".claude/skills/deploy/SKILL.md"), "utf8")).toContain("Do deploy.");
  });

  test("a project's skills from its skill_roots reach the CLI too, and one named like the agent's own stays the agent's (0.8.9)", async () => {
    // A CLI works in its own folder, not the repository: Nix's pack could name /opt/projects/nouride and the repo's
    // testing skill still never reached it.
    const { folder, skill, run, agent } = setup();
    const repo = join(folder, "..", "repo", ".agents", "skills");
    const project = (name: string, body: string) => {
      mkdirSync(join(repo, name), { recursive: true });
      writeFileSync(join(repo, name, "SKILL.md"), `---\nname: ${name}\n---\n${body}\n`);
      return { name, description: name, path: join(repo, name, "SKILL.md"), scope: "project" as const };
    };
    const own = skill("deploy");
    await syncSkills(agent([own]), ROW, folder, run, [project("repo-testing", "The repo's testing."), project("deploy", "Deploy however the repository says.")]);
    expect(readFileSync(join(folder, ".claude/skills/repo-testing/SKILL.md"), "utf8")).toContain("The repo's testing.");
    expect(readFileSync(join(folder, ".claude/skills/deploy/SKILL.md"), "utf8")).toContain("Do deploy.");
    // Gone from the project, gone from the CLI, at the next copy.
    await syncSkills(agent([own]), ROW, folder, run, []);
    expect(existsSync(join(folder, ".claude/skills/repo-testing"))).toBe(false);
  });
});

describe("an external agent's skills when its pack reloads", () => {
  test("are copied as it reloads, into its CLI's profile — a skill switched off is out before the next message", async () => {
    // The Skills tab reloads the pack; the copy waited for the next message, and Claude Code, which watches its skills
    // folder, could take that message with the list from before. And they went to the agent's folder's .claude/skills,
    // which Claude Code never read: that folder is the agent's HOME, where it reads no project skills (on the live box,
    // its log said `project=[]`). Its profile's skills folder is read wherever it works.
    const { skill } = setup();
    const dir = mkdtempSync(join(tmpdir(), "external-skills-host-"));
    dirs.push(dir);
    const folder = privateWorkspace(dir, "coder");
    const profile = join(folder, ".cli", "fake", "work");
    mkdirSync(profile, { recursive: true });
    const row = { ...ROW, skillsDir: "skills", profileEnv: "FAKE_HOME" } as CliRow;
    const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
    const agent = (skills: ReturnType<typeof skill>[]) => ({ config: { id: "coder", external: { cli: "fake", profile: "work" }, tools: { enabled: [] } }, skills }) as unknown as LoadedAgent;
    const [deploy, review] = [skill("deploy"), skill("review")];
    service.reloaded(agent([deploy, review]));
    await eventually(() => existsSync(join(profile, "skills/review/SKILL.md")), 4_000, "the skills copied into the profile");
    service.reloaded(agent([deploy]));
    await eventually(() => !existsSync(join(profile, "skills/review")), 4_000, "the skill switched off taken out");
    expect(readFileSync(join(profile, "skills/deploy/SKILL.md"), "utf8")).toContain("Do deploy.");
    expect(existsSync(join(folder, ".claude"))).toBe(false);
  });

  test("with the skills its skill_roots bring, read at each copy", async () => {
    const { skill } = setup();
    const dir = mkdtempSync(join(tmpdir(), "external-skills-host-"));
    dirs.push(dir);
    const folder = privateWorkspace(dir, "coder");
    const profile = join(folder, ".cli", "fake", "work");
    mkdirSync(profile, { recursive: true });
    const row = { ...ROW, skillsDir: "skills", profileEnv: "FAKE_HOME" } as CliRow;
    let project = [{ ...skill("repo-testing"), scope: "project" as const }];
    const service = new ExternalAgents({
      rows: () => [row], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} },
      projectSkills: async () => project,
    });
    const agent = { config: { id: "coder", external: { cli: "fake", profile: "work" }, tools: { enabled: [] } }, skills: [skill("deploy")] } as unknown as LoadedAgent;
    service.reloaded(agent);
    await eventually(() => existsSync(join(profile, "skills/repo-testing/SKILL.md")), 4_000, "the project's skill copied into the profile");
    expect(existsSync(join(profile, "skills/deploy/SKILL.md"))).toBe(true);
    project = [];
    await service.syncSkills(agent, row);
    expect(existsSync(join(profile, "skills/repo-testing"))).toBe(false);
  });
});

describe("each built-in coding CLI is given its agent's skills where it reads its own", () => {
  // Grok Build and Antigravity each read user skills from a folder of their own, and their rows named none: an agent
  // on either was offered every Nouride skill on its Skills tab and held none, so a link its fetch was refused went
  // unread where the skill written for it would have read it.
  function host() {
    const { skill } = setup();
    const dir = mkdtempSync(join(tmpdir(), "external-skills-rows-"));
    dirs.push(dir);
    const accounts = join(dir, "accounts");
    const service = new ExternalAgents({ rows: () => [...BUILT_IN_CLIS], workspaceDir: () => dir, signInsDir: () => accounts, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
    const folder = (id: string) => {
      mkdirSync(privateWorkspace(dir, id), { recursive: true });
      return privateWorkspace(dir, id);
    };
    const agent = (id: string, cli: string) => ({ config: { id, external: { cli }, tools: { enabled: [] } }, skills: [skill("deploy")] }) as unknown as LoadedAgent;
    /** Antigravity signed in as an account on the Models page: what its sign-in wrote, in the account's own folder. */
    const signedIn = () => {
      const at = join(accounts, "antigravity", "default", ".gemini", "antigravity-cli");
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, "antigravity-oauth-token"), "a-sign-in");
    };
    return { service, folder, agent, signedIn, row: (id: string) => service.row(id)! };
  }

  test("every one of them names a folder", () => {
    expect(BUILT_IN_CLIS.filter((row) => !row.skillsDir).map((row) => row.id)).toEqual([]);
  });

  test("Grok Build's in its profile folder, which it is pointed at wherever it works", async () => {
    const { service, folder, agent, row } = host();
    const nix = agent("nix", "grok");
    // Its profile folder, which its first start makes.
    const profile = join(folder("nix"), ".cli", "grok", "default");
    mkdirSync(profile, { recursive: true });
    expect(await service.syncSkills(nix, row("grok"))).toEqual([]);
    expect(readFileSync(join(profile, "skills", "deploy", "SKILL.md"), "utf8")).toContain("Do deploy.");
    expect(service.skillsReach(nix)).toEqual({ reach: true });
  });

  test("Antigravity's under its HOME, where that is the agent's own folder: agents with their own users, or an account's sign-in given to it", async () => {
    const own = host();
    runAgentCommandsThrough({ prefix: () => ["env"], put: (_agent, path) => ["/bin/sh", "-c", 'mkdir -p "${0%/*}" && cat > "$0"', path], putUnder: () => [], getUnder: () => [] });
    const nova = own.agent("nova", "antigravity");
    const home = own.folder("nova");
    expect(await own.service.syncSkills(nova, own.row("antigravity"))).toEqual([]);
    expect(readFileSync(join(home, ".gemini", "config", "skills", "deploy", "SKILL.md"), "utf8")).toContain("Do deploy.");
    expect(own.service.skillsReach(nova)).toEqual({ reach: true });
    runAgentCommandsThrough(null);

    const given = host();
    given.signedIn();
    const kuro = given.agent("kuro", "antigravity");
    const folder = given.folder("kuro");
    expect(await given.service.syncSkills(kuro, given.row("antigravity"))).toEqual([]);
    expect(existsSync(join(folder, ".gemini", "config", "skills", "deploy", "SKILL.md"))).toBe(true);
    expect(given.service.skillsReach(kuro)).toEqual({ reach: true });
  });

  test("and not where its HOME is the one every agent shares: nothing is written, and its Skills tab is told an account brings them", async () => {
    // Agents that share the daemon's user share its HOME, and Antigravity signed in from the agent's own tab reads its
    // skills there: on a Mac, the person's own folder of them. One agent's skills are not every agent's, nor the person's.
    const { service, folder, agent, row } = host();
    const nova = agent("nova", "antigravity");
    const home = folder("nova");
    expect(await service.syncSkills(nova, row("antigravity"))).toEqual([]);
    expect(existsSync(join(home, ".gemini"))).toBe(false);
    expect(service.skillsReach(nova)).toEqual({ reach: false, account: true });
    // A pack reloaded copies in the background: the agent's copies run one after another, so the next one ending
    // says that one, had it begun, has ended too.
    service.reloaded(nova);
    expect(await service.syncSkills(nova, row("antigravity"))).toEqual([]);
    expect(existsSync(join(home, ".gemini"))).toBe(false);
  });

  test("a CLI of a person's own, whose row names no folder, is told nothing would bring them", () => {
    const dir = mkdtempSync(join(tmpdir(), "external-skills-rows-"));
    dirs.push(dir);
    const mine = { id: "mine", name: "Mine", command: "mine", args: [], install: "x", versionArgs: ["--version"], instructionFile: "AGENTS.md" } as CliRow;
    const service = new ExternalAgents({ rows: () => [mine], workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
    expect(service.skillsReach({ config: { id: "nox", external: { cli: "mine" } }, skills: [] } as unknown as LoadedAgent)).toEqual({ reach: false });
  });
});

describe("a coding CLI a person adds is given its agent's skills where its row says it reads its own", () => {
  // Its row could name no folder, so an agent on it was offered every skill on its Skills tab and held none.
  function host() {
    const { skill } = setup();
    const dir = mkdtempSync(join(tmpdir(), "external-skills-own-"));
    dirs.push(dir);
    // The rows as a start reads them from the daemon's config, beside the built-in ones.
    const rows = cliRows(
      parseExternalClis([
        { id: "profiled", command: "profiled", args: ["acp"], profile_env: "PROFILED_HOME", skills_dir: "skills" },
        { id: "homely", command: "homely", args: ["acp"], skills_dir: ".config/homely/skills" },
      ]),
    );
    const service = new ExternalAgents({ rows: () => rows, workspaceDir: () => dir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
    const folder = (id: string) => {
      mkdirSync(privateWorkspace(dir, id), { recursive: true });
      return privateWorkspace(dir, id);
    };
    const agent = (id: string, cli: string) => ({ config: { id, external: { cli }, tools: { enabled: [] } }, skills: [skill("deploy")] }) as unknown as LoadedAgent;
    return { service, folder, agent, row: (id: string) => service.row(id)! };
  }

  test("in its profile folder, where its row names the variable that points it at one", async () => {
    const { service, folder, agent, row } = host();
    const nox = agent("nox", "profiled");
    const home = folder("nox");
    const profile = join(home, ".cli", "profiled", "default");
    mkdirSync(profile, { recursive: true });
    expect(await service.syncSkills(nox, row("profiled"))).toEqual([]);
    expect(readFileSync(join(profile, "skills", "deploy", "SKILL.md"), "utf8")).toContain("Do deploy.");
    expect(readFileSync(join(profile, "skills", "deploy", "references", "more.md"), "utf8")).toBe("More on deploy.\n");
    // In the profile, not beside it in the agent's folder.
    expect(existsSync(join(home, "skills"))).toBe(false);
    expect(service.skillsReach(nox)).toEqual({ reach: true });
  });

  test("under its HOME where its row names no profile folder and that HOME is the agent's own, and nowhere where every agent shares it", async () => {
    const { service, folder, agent, row } = host();
    const nova = agent("nova", "homely");
    const home = folder("nova");
    // Agents that share the daemon's user share its HOME: one agent's skills are not written there.
    expect(await service.syncSkills(nova, row("homely"))).toEqual([]);
    expect(existsSync(join(home, ".config"))).toBe(false);
    expect(service.skillsReach(nova)).toEqual({ reach: false, account: true });
    // Each agent its own user: its HOME is its own folder.
    runAgentCommandsThrough({ prefix: () => ["env"], put: (_agent, path) => ["/bin/sh", "-c", 'mkdir -p "${0%/*}" && cat > "$0"', path], putUnder: () => [], getUnder: () => [] });
    expect(await service.syncSkills(nova, row("homely"))).toEqual([]);
    expect(readFileSync(join(home, ".config", "homely", "skills", "deploy", "SKILL.md"), "utf8")).toContain("Do deploy.");
    expect(service.skillsReach(nova)).toEqual({ reach: true });
  });
});
