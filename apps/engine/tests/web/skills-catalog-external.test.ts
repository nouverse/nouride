/**
 * The Skills page's per-agent row for an agent a coding CLI answers (0.8.1): a skill that needs `exec` is one its CLI
 * runs with its own shell, not one it lacks. Counted against its Nouride toolset, every such skill was marked yellow —
 * "has this skill but not exec" — for Kuro, a Codex agent, on the live box. And (0.8.13) one needing a tool no coding
 * CLI is ever given is not "missing" it either: no pack edit clears that, so it is said apart. `nouride` was such a tool
 * for every agent but the orchestrator, and is not one any more: a person switched it on for Nix, and the skill that
 * needs it stayed not Nix's, with the row counting it as on.
 */

import { afterAll, expect, test } from "bun:test";
import { Hono } from "hono";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { registerSkillRoutes } from "@/modules/web/control/routes/skills.ts";

const root = mkdtempSync(join(tmpdir(), "nouride-skills-external-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("an external agent's skill needing the shell or a file tool is not missing it; one no CLI is given is said apart", async () => {
  const agentsDir = join(root, "agents");
  for (const [name, needs] of [["deployment", "exec, read"], ["self-update", "exec, nouride"], ["updater", "update"]] as const) {
    mkdirSync(join(agentsDir, "skills", name), { recursive: true });
    writeFileSync(join(agentsDir, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name}.\nneeds_tools: ${needs}\n---\nDo it.\n`);
  }
  const agent = (id: string, external: boolean, enabled = ["read", "nouride"]) => ({ config: { id, displayName: id, skills: {}, tools: { enabled }, ...(external ? { external: { cli: "codex" } } : {}) } });
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "gading", role: "operator" });
    await next();
  });
  // Nexa is the orchestrator, on a coding CLI; Kuro is on one too, and is not.
  registerSkillRoutes(app as never, {
    ctx: { config: { daemon: { agentsDir, orchestrator: "nexa" }, skills: { off: [] } } },
    registry: { all: () => [agent("nouva", false), agent("kuro", true), agent("nexa", true)] },
    audit: { skillReads: () => new Map() },
  } as never);
  const { skills } = (await (await app.request("/skills/catalog")).json()) as { skills: { name: string; agents: { id: string; offered?: boolean; missingTools: string[]; notForCli?: string[] }[] }[] };
  const row = (skill: string, id: string) => skills.find((entry) => entry.name === skill)!.agents.find((entry) => entry.id === id)!;
  expect(row("deployment", "nouva").missingTools).toEqual(["exec"]);
  expect(row("deployment", "kuro").missingTools).toEqual([]);
  // `nouride` is lent to each of them, its pack holding the tool: the skill is its, with nothing said apart, the
  // orchestrator or not.
  for (const id of ["kuro", "nexa"]) expect({ missingTools: row("self-update", id).missingTools, notForCli: row("self-update", id).notForCli, offered: row("self-update", id).offered }).toEqual({ missingTools: [], notForCli: undefined, offered: true });
  // `update` is not a CLI's own, nor lent to any: not a gap a pack edit fills, but a skill that is not its.
  for (const id of ["kuro", "nexa"]) expect(row("updater", id)).toMatchObject({ missingTools: [], notForCli: ["update"], offered: false });
  expect({ missingTools: row("updater", "nouva").missingTools, notForCli: row("updater", "nouva").notForCli }).toEqual({ missingTools: ["update"], notForCli: undefined });
  // One whose pack leaves the tool out lacks it, as an agent Nouride runs would: a gap a pack edit fills, not one nothing will.
  const without = new Hono<{ Variables: { principal: unknown } }>();
  without.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "gading", role: "operator" });
    await next();
  });
  registerSkillRoutes(without as never, { ctx: { config: { daemon: { agentsDir, orchestrator: "nexa" }, skills: { off: [] } } }, registry: { all: () => [agent("nexa", true, ["read"])] }, audit: { skillReads: () => new Map() } } as never);
  const listed = (await (await without.request("/skills/catalog")).json()) as { skills: { name: string; agents: { id: string; missingTools: string[]; notForCli?: string[] }[] }[] };
  const own = listed.skills.find((entry) => entry.name === "self-update")!.agents[0]!;
  expect({ missingTools: own.missingTools, notForCli: own.notForCli }).toEqual({ missingTools: ["nouride"], notForCli: undefined });
  // For an agent Nouride runs itself, a tool it holds is just held — and one it lacks, missing as before.
  expect(row("self-update", "nouva")).toEqual(expect.objectContaining({ missingTools: ["exec"] }));
  expect(row("self-update", "nouva").notForCli).toBeUndefined();
});

test("a skill is offered to an agent only where it is given: on, not off for every agent, the agent running, a coding CLI holding each tool", async () => {
  const agentsDir = join(root, "agents-offered");
  for (const [name, needs] of [["deployment", "exec, read"], ["self-update", "exec, nouride"], ["updater", "update"], ["slides", "send_file"], ["paused", "read"]] as const) {
    mkdirSync(join(agentsDir, "skills", name), { recursive: true });
    writeFileSync(join(agentsDir, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name}.\nneeds_tools: ${needs}\n---\nDo it.\n`);
  }
  const agent = (id: string, more: Record<string, unknown> = {}) => ({ config: { id, displayName: id, enabled: true, skills: {}, tools: { enabled: ["read", "nouride"] }, ...more } });
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "gading", role: "operator" });
    await next();
  });
  registerSkillRoutes(app as never, {
    ctx: { config: { daemon: { agentsDir }, skills: { off: ["paused"] } } },
    registry: {
      all: () => [
        agent("nouva"),
        agent("kuro", { external: { cli: "codex" } }),
        agent("nero", { skills: { deployment: false } }),
        agent("sleepy", { enabled: false }),
      ],
    },
    audit: { skillReads: () => new Map() },
  } as never);
  const { skills } = (await (await app.request("/skills/catalog")).json()) as { skills: { name: string; agents: { id: string; enabled: boolean; offered: boolean; missingTools: string[] }[] }[] };
  const offered = (skill: string) => Object.fromEntries(skills.find((entry) => entry.name === skill)!.agents.map((entry) => [entry.id, entry.offered]));
  // Nouride's own agent is given a skill it lacks a tool for, marked unavailable; a coding CLI is given what it can run.
  expect(offered("deployment")).toEqual({ nouva: true, kuro: true, nero: false, sleepy: false });
  // One needing `nouride`, which Kuro's pack holds and its CLI is lent: given.
  expect(offered("self-update")).toEqual({ nouva: true, kuro: true, nero: true, sleepy: false });
  // One needing a tool no coding CLI is given, and one needing a tool Kuro's pack leaves out: on for Kuro, not given.
  expect(offered("updater")).toEqual({ nouva: true, kuro: false, nero: true, sleepy: false });
  expect(offered("slides")).toEqual({ nouva: true, kuro: false, nero: true, sleepy: false });
  expect(skills.find((entry) => entry.name === "slides")!.agents.find((entry) => entry.id === "kuro")).toMatchObject({ enabled: true, missingTools: ["send_file"] });
  // Off for every agent: given to none, whatever each one's own switch says.
  expect(offered("paused")).toEqual({ nouva: false, kuro: false, nero: false, sleepy: false });
  expect(skills.find((entry) => entry.name === "paused")!.agents.every((entry) => entry.enabled)).toBe(true);
});
