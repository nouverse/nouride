/**
 * The weekly review of the skill library (`reflection/curator.ts`): what grew or names this environment is tightened,
 * what covers one subject is merged, what nobody reads is archived — each a draft that waits, and approving one does
 * what it says.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import type { LLMProvider, SkillLearningSection } from "@nouride/shared";
import { skillsDirFor, updateExistingSkill, writeNewSkill, type AgentRegistry } from "@nouride/persona";
import { migrate } from "@/db/index.ts";
import type { AuditEntry, AuditPort } from "@/commons/audit.store.ts";
import type { ProviderRegistry } from "@/modules/llm/providers.ts";
import { DraftStore, ReflectionEngine, ReviewStore, ToolMemory } from "@/modules/reflection/index.ts";
import { fakeAgent } from "../helpers.ts";

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-review-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const NOW = Date.UTC(2026, 9, 23);
const DAY = 86_400_000;
const LEARNING: SkillLearningSection = { mode: "ask", model: "", notifyChat: false };
const procedure = (n: number) => Array.from({ length: n }, (_, i) => `${i + 1}. Step ${i + 1}: check the service and restart it when it is stuck.`).join("\n");

/**
 * An engine over a pool, a provider that answers the merge question with `merge` and every rewrite with a short body:
 * `rewritten`, or as a list one rewrite after another, its last from then on. `watchedSince`: when the skills' reads
 * began to be kept — long ago unless a test says otherwise.
 */
async function library(options: { merge?: unknown; cutFirst?: true; rewritten?: string | string[]; read?: Record<string, number>; watchedSince?: number; agent?: Record<string, unknown>; install?: { provider: string; model: string } } = {}) {
  const db: SqliteDb = openDatabase(join(tempDir(), "nouride.db"));
  migrate(db);
  const agentsDir = tempDir();
  const drafts = new DraftStore(db, () => NOW);
  const reviews = new ReviewStore(db, () => clock.now);
  const clock = { now: NOW };
  const asked = { merge: 0, rewrite: 0, throughCli: 0, instructions: [] as string[] };
  const rewrites = Array.isArray(options.rewritten) ? options.rewritten : [options.rewritten ?? "## Procedure\n1. Check the service.\n2. Restart it when it is stuck."];
  const provider = {
    async chat(request: { messages: { content: string }[]; maxTokens?: number }) {
      const instruction = request.messages[0]?.content ?? "";
      const merge = instruction.includes("You review a library of skills");
      // `cutFirst`: the merge question's answer is cut at the room it was first given.
      if (merge && options.cutFirst && (request.maxTokens ?? 0) < 1_000) return { text: '{"merge": [{"into": "deploy', cutAtLimit: true, toolCalls: [], stopReason: "max_tokens" as const, usage: { inputTokens: 1, outputTokens: 1 } };
      asked.instructions.push(instruction);
      if (merge) asked.merge += 1;
      else asked.rewrite += 1;
      const text = merge
        ? JSON.stringify({ merge: options.merge ?? [] })
        : JSON.stringify({ description: "", requires: "", body: rewrites[Math.min(asked.rewrite, rewrites.length) - 1]! });
      return { text, toolCalls: [], stopReason: "stop" as const, usage: { inputTokens: 1, outputTokens: 1 } };
    },
  } as unknown as LLMProvider;
  const agent = fakeAgent();
  // `agent`: what a test's agent differs in, a coding CLI and no model among them.
  Object.assign(agent.config, options.agent);
  const config = { ...LEARNING };
  const audited: AuditEntry[] = [];
  const engine = new ReflectionEngine({
    config,
    drafts,
    toolMemory: new ToolMemory(db, () => NOW),
    reviews,
    lastRead: (paths) =>
      new Map(
        paths.map((path) => {
          const read = Object.entries(options.read ?? {}).find(([name]) => path.includes(`/${name}/`));
          return [path, { readAt: read?.[1] ?? null, since: options.watchedSince ?? Date.UTC(2026, 0, 1), reads: 0, readsSinceChange: 0 }] as const;
        }),
      ),
    registry: { get: (id: string) => (id === agent.config.id ? agent : undefined), enabled: () => [agent], reloadAll: async () => {} } as unknown as AgentRegistry,
    providers: { get: () => provider, throughCli: () => ({ ...provider, chat: async (request: never) => ((asked.throughCli += 1), provider.chat(request)) }) } as unknown as ProviderRegistry,
    agentsDir,
    ...(options.install ? { llmDefaults: options.install } : {}),
    audit: { record: (entry: AuditEntry) => void audited.push(entry) } as unknown as AuditPort,
    now: () => clock.now,
  });
  const skill = (name: string, body: string, extra: { author?: string; created?: string; description?: string } = {}) =>
    writeNewSkill(agentsDir, { name, description: extra.description ?? `Use when ${name} is needed.`, body, ...(extra.author === undefined ? { author: "nouva" } : extra.author ? { author: extra.author } : {}), created: extra.created ?? "2026-10-20" });
  return { engine, config, drafts, reviews, agentsDir, asked, clock, audited, skill, path: (name: string) => join(skillsDirFor(agentsDir), name, "SKILL.md") };
}

describe("the review on an install with no model of Nouride's, every agent on a coding CLI", () => {
  const ON_CLI = { external: { cli: "claude-code" }, llm: { ...fakeAgent().config.llm, provider: "" } };

  test("asks the agent's coding CLI: a long skill is tightened as on any install", async () => {
    const h = await library({ agent: ON_CLI });
    await h.skill("home-pc-ops", procedure(300));
    expect(await h.engine.library.run()).toMatchObject({ tighten: ["home-pc-ops"] });
    expect(h.asked).toMatchObject({ rewrite: 1, throughCli: 1 });
  });

  test("where the install names a model, an agent on a coding CLI is asked of the install's, not of its CLI", async () => {
    const h = await library({ agent: { external: { cli: "claude-code" } }, install: { provider: "main", model: "m-default" } });
    await h.skill("home-pc-ops", procedure(300));
    expect(await h.engine.library.run()).toMatchObject({ tighten: ["home-pc-ops"] });
    expect(h.asked).toMatchObject({ rewrite: 1, throughCli: 0 });
  });

  // The `[llm]` its pack kept is not a model of the review: with none named by the install, its CLI is asked.
  test("a model its pack alone names does not take the review from its CLI", async () => {
    const h = await library({ agent: { external: { cli: "claude-code" } } });
    await h.skill("home-pc-ops", procedure(300));
    expect(await h.engine.library.run()).toMatchObject({ tighten: ["home-pc-ops"] });
    expect(h.asked).toMatchObject({ rewrite: 1, throughCli: 1 });
  });
});

describe("what the review proposes", () => {
  test("a body past the limit is tightened — shorter, and waiting for a person", async () => {
    const h = await library();
    await h.skill("home-pc-ops", procedure(300));
    const report = await h.engine.library.run();
    expect(report).toMatchObject({ tighten: ["home-pc-ops"], merge: [], archive: [] });
    const [draft] = h.drafts.pending();
    expect(draft).toMatchObject({ name: "home-pc-ops", target: "home-pc-ops", triggerKind: "curation", retire: [] });
    expect(draft!.body.length).toBeLessThan(procedure(300).length);
  });

  // A lesson from a conversation comes back as edits; a review exists to shorten the whole, and asks for the whole.
  test("a tightening is asked for as the skill rewritten, not as edits to it", async () => {
    const h = await library();
    await h.skill("home-pc-ops", procedure(300));
    await h.engine.library.run();
    const rewrite = h.asked.instructions.find((instruction) => !instruction.includes("You review a library of skills"))!;
    expect(rewrite).toContain("This skill is to be rewritten.");
    expect(rewrite).toContain('"body": "the whole improved markdown body, in English"');
    expect(rewrite).not.toContain("Change it with edits");
  });

  test("a skill naming a machine's address is tightened too, whatever its size", async () => {
    const h = await library();
    await h.skill("pc-streaming", "1. ssh to 172.16.42.7 and start the streaming service");
    expect((await h.engine.library.run() as { tighten: string[] }).tighten).toEqual(["pc-streaming"]);
  });

  test("a tightening keeps the tools the skill needs when the rewrite names none", async () => {
    const h = await library();
    await writeNewSkill(h.agentsDir, { name: "home-pc-ops", description: "Use when the PC is stuck.", body: procedure(300), author: "nouva", needsTools: "exec, send", created: "2026-10-20" });
    await h.engine.library.run();
    expect(h.drafts.pending()[0]!.needsTools).toBe("exec, send");
  });

  test("a merge question whose answer was cut at its limit is asked again with more room, not read as nothing to merge", async () => {
    const h = await library({ cutFirst: true, merge: [{ into: "deployment", skills: ["deployment-docker"], why: "one subject" }] });
    for (const name of ["deployment", "deployment-docker"]) await h.skill(name, procedure(5));
    expect(await h.engine.library.run()).toMatchObject({ merge: [{ into: "deployment", retire: ["deployment-docker"] }] });
  });

  test("skills covering one subject are merged into one, the others named to archive on approval", async () => {
    const h = await library({ merge: [{ into: "deployment", skills: ["deployment-docker", "deployment-k8s"], why: "one subject" }] });
    for (const name of ["deployment", "deployment-docker", "deployment-k8s"]) await h.skill(name, procedure(3));
    const report = await h.engine.library.run();
    expect(report).toMatchObject({ merge: [{ into: "deployment", retire: ["deployment-docker", "deployment-k8s"] }] });
    expect(h.drafts.pending()[0]).toMatchObject({ name: "deployment", target: "deployment", retire: ["deployment-docker", "deployment-k8s"] });
  });

  test("a skill nobody read in 45 days, and older than that, is proposed for the archive — with no model call", async () => {
    const h = await library({ read: { "fresh-and-read": NOW - DAY } });
    await h.skill("audit-one-workbook", procedure(3), { created: "2026-08-01" });
    await h.skill("fresh-and-read", procedure(3), { created: "2026-08-01" });
    await h.skill("new-this-week", procedure(3), { created: "2026-10-20" });
    const report = await h.engine.library.run();
    expect(report).toMatchObject({ archive: ["audit-one-workbook"], tighten: [] });
    expect(h.asked.rewrite).toBe(0);
    expect(h.drafts.pending()[0]).toMatchObject({ name: "audit-one-workbook", retire: ["audit-one-workbook"] });
  });

  test("a skill whose reads have been kept for less than 45 days is not archived, however old it is", async () => {
    // The first review on a live box: the audit log kept 14 days, and "no read in it" was taken for "none in 45".
    const h = await library({ watchedSince: NOW - 14 * DAY });
    await h.skill("monthly-report", procedure(3), { created: "2026-06-01" });
    expect(await h.engine.library.run()).toMatchObject({ archive: [] });
    h.clock.now = NOW + 32 * DAY;
    expect(await h.engine.library.run()).toMatchObject({ archive: ["monthly-report"] });
    expect(h.drafts.pending()[0]?.triggerReason).toContain("not read since 2026-10-09");
  });

  test("a person's skill is theirs: never tightened, merged or archived", async () => {
    const h = await library();
    await h.skill("hand-written", procedure(300), { author: "", created: "2026-01-01" });
    expect(await h.engine.library.run()).toEqual({ tighten: [], merge: [], archive: [], declined: [] });
  });

  const NAMES_A_MACHINE = "1. ssh to 172.16.42.7 and start the streaming service";

  test("a rewrite that kept the address it was asked to take out is refused: the review's revision is judged whole", async () => {
    const h = await library({ rewritten: `${NAMES_A_MACHINE}\n2. Check it answers.` });
    await h.skill("pc-streaming", NAMES_A_MACHINE);
    expect(await h.engine.library.run()).toMatchObject({ tighten: [], declined: [{ skill: "pc-streaming" }] });
    expect(h.drafts.pending()).toEqual([]);
  });

  test("refused, it goes back to its writer once: a second rewrite without the address waits for a person", async () => {
    const h = await library({ rewritten: [`${NAMES_A_MACHINE}\n2. Check it answers.`, "1. ssh to <host> and start the streaming service"] });
    await h.skill("pc-streaming", NAMES_A_MACHINE);
    expect(await h.engine.library.run()).toMatchObject({ tighten: ["pc-streaming"] });
    expect(h.asked.rewrite).toBe(2);
    expect(h.drafts.pending().map((draft) => draft.body)).toEqual(["1. ssh to <host> and start the streaming service"]);
  });

  test("a rewrite that is not shorter is refused, and nothing waits", async () => {
    const h = await library({ rewritten: procedure(400) });
    await h.skill("home-pc-ops", procedure(300));
    const report = await h.engine.library.run();
    expect(report).toMatchObject({ tighten: [], declined: [{ skill: "home-pc-ops" }] });
    expect(h.drafts.pending()).toEqual([]);
  });
});

describe("approving what it proposed", () => {
  test("an archive moves the skill out of the pool and writes nothing", async () => {
    const h = await library();
    await h.skill("audit-one-workbook", procedure(3), { created: "2026-08-01" });
    await h.engine.library.run();
    const outcome = await h.engine.approve(h.drafts.pending()[0]!.id, "gading");
    expect(outcome.ok).toBe(true);
    expect(existsSync(h.path("audit-one-workbook"))).toBe(false);
    expect(existsSync(join(skillsDirFor(h.agentsDir), ".archive", "audit-one-workbook", "SKILL.md"))).toBe(true);
    // The audit row says what left the pool, not a skill name beside an empty path.
    expect(h.audited.find((entry) => entry.action === "skill_draft_updated")?.details).toMatchObject({ archived: ["audit-one-workbook"] });
  });

  test("a merge rewrites the one kept and archives the others", async () => {
    const h = await library({ merge: [{ into: "deployment", skills: ["deployment-docker"], why: "one subject" }] });
    for (const name of ["deployment", "deployment-docker"]) await h.skill(name, procedure(3));
    await h.engine.library.run();
    expect((await h.engine.approve(h.drafts.pending()[0]!.id, "gading")).ok).toBe(true);
    expect(readFileSync(h.path("deployment"), "utf8")).toContain("Restart it when it is stuck");
    expect(existsSync(h.path("deployment-docker"))).toBe(false);
    expect(existsSync(join(skillsDirFor(h.agentsDir), ".archive", "deployment-docker"))).toBe(true);
    expect(h.audited.find((entry) => entry.action === "skill_draft_updated")?.details).toMatchObject({ skill: "deployment", archived: ["deployment-docker"] });
  });

  test("not once a skill it would archive was written again: its new lines are in no draft", async () => {
    const h = await library({ merge: [{ into: "deployment", skills: ["deployment-docker"], why: "one subject" }] });
    for (const name of ["deployment", "deployment-docker"]) await h.skill(name, procedure(3));
    await h.engine.library.run();
    await updateExistingSkill(h.agentsDir, { name: "deployment-docker", description: "Use when deploying with Docker.", body: `${procedure(3)}\n4. Never push on Friday.`, author: "nouva", updated: "2026-10-23" });
    expect(await h.engine.approve(h.drafts.pending()[0]!.id, "gading")).toMatchObject({ ok: false, error: expect.stringContaining('"deployment-docker" was changed') });
    expect(readFileSync(h.path("deployment-docker"), "utf8")).toContain("Never push on Friday.");
  });
});

describe("when it runs", () => {
  test("once a week, and never while learning is off", async () => {
    const h = await library();
    await h.skill("home-pc-ops", procedure(300));
    expect(await h.engine.library.reviewIfDue()).not.toBeNull();
    h.clock.now += 6 * DAY;
    expect(await h.engine.library.reviewIfDue()).toBeNull();
    h.clock.now += 2 * DAY;
    expect(await h.engine.library.reviewIfDue()).not.toBeNull();
    expect(h.reviews.last()?.ranAt).toBe(h.clock.now);
    h.config.mode = "off";
    h.clock.now += 8 * DAY;
    expect(await h.engine.library.reviewIfDue()).toBeNull();
  });
});
