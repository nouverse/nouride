/**
 * The install the dashboard's mount test looks at, as a daemon serves it — what `tests/contracts/dashboard-wire.test.ts`
 * asks the real routes over the real stores, and holds `apps/dashboard/tests/fixtures/wire.json` to.
 *
 * Signed in as an admin with a session, as the dashboard is: the control token is the host's credential, which
 * `/auth/me` reports as such, not a person. Everything is the daemon's own — the pipeline the bench wires as boot
 * does, the settings, setup and account services, an approval gate, a memory filed by its nightly pass and the pass
 * that reports on it, MCP tokens, the skills hub, a conversation's work notes. Only what lies past the box is stood in for: the model list a
 * provider gives, the skill hubs' search answers, and the host's resident memory.
 *
 * Ids, paths, the version and clocks are normalised — `ses_1`, `/srv/nouride/data`, one instant, durations 0 — so
 * the file changes when a shape does, not when the test runs or the release is bumped.
 */

import { join } from "node:path";
import { Hono } from "hono";
import { setModifiedTime, writeTextFile } from "@nouride/runtime";
import { sessionIdFor, type Job, type JobStep } from "@nouride/shared";
import { SecretStore } from "@nouride/secrets";
import { startMemoryPass } from "@/boot/memory-pass.ts";
import { VERSION } from "@/commons/version.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import type { DaemonContext } from "@/commons/context.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { createLicenseService, Licenses } from "@/modules/license/index.ts";
import { accountOf } from "@/modules/mcp-server/app-person.ts";
import { McpTokenStore } from "@/modules/mcp-server/tokens.store.ts";
import { CronStore, type JobInput } from "@/modules/cron/cron.store.ts";
import { Quiet } from "@/modules/cron/quiet.ts";
import { CronScheduler } from "@/modules/cron/scheduler.ts";
import { WatchStore } from "@/modules/cron/watch.store.ts";
import { Missions } from "@/modules/missions/missions.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import { NotesStore, STALE_AFTER_MS } from "@/modules/notes/store.ts";
import { TIDY_PAST_FACTS } from "@/modules/memory/consolidate.ts";
import { SetupService } from "@/modules/setup/service.ts";
import { createSkillsCatalog } from "@/modules/skills-hub/catalog.ts";
import { SkillHub } from "@/modules/skills-hub/index.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { TurnRecorder, stepsInto } from "@/modules/turns/recorder.ts";
import { SESSION_COOKIE } from "@/modules/users/auth.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { RoomNameStore } from "@/modules/rooms/room-names.store.ts";
import { RoomPinStore } from "@/modules/rooms/room-pins.store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { buildHealth, installFingerprint } from "@/modules/web/health.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { GatewaySwitch } from "@/boot/gateway-switch.ts";
import { cheapPasswords } from "../../helpers.ts";
import { ANSWERS, nouverse } from "../../license/nouverse.ts";
import { GADING_DM, SAM_DM, at, household, proposedIn, scripted, type Household } from "../../memory/fixture.ts";
import { BENCH_MACHINE, pipelineBench, type Bench } from "../../pipeline-bench.ts";

/** One instant every clock reads as. */
const INSTANT = 1_760_000_000_000;

/**
 * Each fixture, by the path the dashboard asks for, and how it is asked here. A conversation's two are asked with the
 * session's own id; the search with the words a person would type.
 */
const ASKED: Record<string, (ids: { session: string; mission: string; automation: string; watch: string }) => string> = {
  // Every automation, one of them with its runs and the change an agent suggested to it, and the steps that wait.
  "/automations": () => "/automations",
  "/automations/cron_1": (ids) => `/automations/${ids.automation}`,
  // One that watches, with its marks, a run that said the same as last time, and off since it told.
  "/automations/cron_6": (ids) => `/automations/${ids.watch}`,
  "/automations/waiting": () => "/automations/waiting",
  "/policy/quiet-hours": () => "/policy/quiet-hours",
  "/sessions/ses_1/turns": (ids) => `/sessions/${ids.session}/turns`,
  "/sessions/ses_1/live": (ids) => `/sessions/${ids.session}/live?after=0`,
  "/sessions/ses_1/notes": (ids) => `/sessions/${ids.session}/notes`,
  // What a conversation with the agent is answered with, and the models its picker suggests (`ChatChoice`).
  "/chat/choices": () => "/chat/choices?agent=nouva",
  "/chat/models": () => "/chat/models?agent=nouva",
  "/missions": () => "/missions",
  "/missions/msn_1": (ids) => `/missions/${ids.mission}`,
  "/policy/missions": () => "/policy/missions",
  "/policy/steering": () => "/policy/steering",
  "/auth/devices": () => "/auth/devices",
  "/setup/state": () => "/setup/state",
  "/auth/me": () => "/auth/me",
  "/status": () => "/status",
  "/health": () => "/health",
  "/setup/presets": () => "/setup/presets",
  "/web-search": () => "/web-search",
  "/secrets": () => "/secrets",
  "/providers": () => "/providers",
  "/providers/ollama/models": () => "/providers/ollama/models",
  "/skills/hub/search": () => "/skills/hub/search?q=pdf",
  "/skills/hub/popular": () => "/skills/hub/popular",
  "/mcp-server": () => "/mcp-server",
  "/mcp/library": () => "/mcp/library",
  "/agents/nouva/mcp": () => "/agents/nouva/mcp",
  "/people": () => "/people",
  "/groups": () => "/groups",
  "/chats": () => "/chats",
  "/chat-list": () => "/chat-list",
  "/memory/settings": () => "/memory/settings",
  "/llm/tiers": () => "/llm/tiers",
  "/memory/status": () => "/memory/status",
  "/memory/people": () => "/memory/people",
  "/memory/documents/gading": () => "/memory/documents/gading",
  "/memory/documents/shared": () => "/memory/documents/shared",
  "/memory/episodes": () => "/memory/episodes",
  "/memory/changes": () => "/memory/changes",
  "/memory/proposals": () => "/memory/proposals",
  "/memory/failed": () => "/memory/failed",
  "/memory/agents": () => "/memory/agents",
  "/memory/graph": () => "/memory/graph",
  // The graph as its "What to show" asks for it, each answered by its query: the knowledge base over the
  // conversations, and the knowledge base alone.
  "/memory/graph?show=both": () => "/memory/graph?show=both",
  "/memory/graph?show=documents": () => "/memory/graph?show=documents",
  "/memory/facets": () => "/memory/facets",
  "/knowledge": () => "/knowledge",
  "/knowledge/house/documents": () => "/knowledge/house/documents",
  "/knowledge/house/document": () => "/knowledge/house/document?path=router.md",
  "/knowledge/house/related": () => "/knowledge/house/related?path=router.md",
  // What waits for an admin's yes in each (0.8.20): nothing, as the route answers it; a test that wants one waiting
  // answers it itself.
  "/knowledge/house/pending": () => "/knowledge/house/pending",
  "/knowledge/health/pending": () => "/knowledge/health/pending",
  "/knowledge/health/documents": () => "/knowledge/health/documents",
  "/knowledge/health/document": () => "/knowledge/health/document?path=lab-2026-10.md",
  "/knowledge/health/related": () => "/knowledge/health/related?path=lab-2026-10.md",
  "/knowledge/search": () => "/knowledge/search?q=router",
  // A Community that holds no license, where Nouverse has a Pro for its machine.
  "/license": () => "/license",
};

/** Nouverse's skills catalog as the box asks it, in the shape Nouverse answers in: a pick from a repository, and one of ClawHub's. */
const SKILLS_CATALOG = "https://catalog.test/skills-catalog";
const catalogSkill = (fields: Record<string, unknown>, pinned: number | null) => ({ title: null, description: "", version: null, license: null, installs: 0, stars: 0, updatedAt: null, ...fields, _meta: { "tech.nouverse/catalog": { pinned } } });
const CATALOG_SKILLS = [
  catalogSkill({ ref: "github:anthropics/skills/skills/pdf", source: "github", name: "pdf", description: "Read, fill and make PDF files.", owner: "anthropics", url: "https://github.com/anthropics/skills/tree/main/skills/pdf", stars: 51234, license: "Apache-2.0" }, 1),
  catalogSkill({ ref: "clawhub:pskoett/self-improving-agent", source: "clawhub", name: "self-improving-agent", title: "self improving agent", description: "Keeps what it learned.", owner: "pskoett", url: "https://clawhub.ai/pskoett/self-improving-agent", version: "4.0.5", installs: 492992, stars: 4020 }, null),
];

/** What lies past the box: a provider's model list, Nouverse's skills catalog, and the skill hubs — one answering, one down. */
function outside(): typeof fetch {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  return (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("http://127.0.0.1:11434/v1/models")) return json({ object: "list", data: [{ id: "llama3.2", object: "model" }, { id: "qwen3:8b", object: "model" }] });
    if (url.startsWith(SKILLS_CATALOG)) {
      return json({ success: true, message: "", error: null, payload: { skills: CATALOG_SKILLS, metadata: { count: 2, total: 4012, limit: 24, offset: 0, nextOffset: 24, syncedAt: "2026-10-19T02:01:02.666Z" } } });
    }
    if (url.startsWith("https://skills.sh/api/search")) return json({ skills: [{ id: "anthropics/skills/pdf", source: "anthropics/skills", skillId: "pdf", name: "pdf", installs: 205751 }] });
    return json({ error: "unavailable" }, 503);
  }) as typeof fetch;
}

/**
 * A memory with something in each of its views, written by its nightly pass from a scripted model: a profile and the
 * shared page, summaries with tags, someone's word about somebody else, a house rule waiting for a person, two facts
 * that disagree, a plan nobody has spoken of for long, a profile tidied, a conversation the model never summarized and
 * left after its attempts, and transcripts archived.
 */
async function remembered(h: Household): Promise<void> {
  // Searched by meaning, through the provider whose model list the Settings page reads.
  h.config.memory.semantic = { enabled: true, provider: "ollama", model: "bge-m3", dimensions: 4 };
  h.dm(GADING_DM, "nouva", "Aku pakai MacBook M3 sekarang, mau ke Bali bulan depan", "Oke, dicatat.", at(14, 5));
  h.clock.now = at(15);
  await h.memory.pass(
    scripted([
      { when: "Bali", answer: { summary: "Planning a trip to Bali.", tags: ["travel"], importance: 3, facts: [{ person: "gading", op: "add", section: "Work", text: "Uses a MacBook M3." }] } },
    ]).ask,
  );
  h.dm(SAM_DM, "nix", "Mas Gading udah ganti laptop, lampu teras mati jam 22", "Oke.", at(20));
  h.dm(GADING_DM, "nouva", "Router di lorong ya", "Oke.", at(21));
  h.clock.now = at(22);
  await h.memory.pass(
    scripted([
      { when: "ganti laptop", answer: { summary: "Sam says Gading has a new laptop.", tags: ["home"], facts: [{ person: "gading", op: "add", section: "Work", text: "Got a new laptop." }], shared: [{ op: "add", section: "House", text: "The porch light goes off at 22:00." }] } },
      { when: "lorong", answer: { summary: "Where the router is.", tags: ["home"], shared: [{ op: "add", section: "House", text: "The router is in the hall." }] } },
    ]).ask,
  );
  const router = (await proposedIn(h)).find((proposal) => JSON.stringify(proposal.operation).includes("router"));
  if (router) await h.memory.approve(router.id);

  // A profile past what the pass is shown of it, tidied once: two facts merged, one dropped. Three wait for a person.
  const notes = Array.from({ length: TIDY_PAST_FACTS - 3 }, (_, n) => `- Keeps note ${n + 1} about the garden. ([[2026-09-0${(n % 9) + 1}-0900-nix]]) {sam}`);
  await writeTextFile(h.vault.person("sam"), ["---", "type: person", "name: Kak Sam", "---", "", "## Hardware", "- Owns a MacBook Air M1. ([[2026-09-01-0900-nix]]) {sam}", "- Owns a MacBook Air M1 laptop. ([[2026-09-05-0900-nix]]) {sam}", ...notes, "## Life", "- Was born on 3 March. (in doubt 7f2a) ([[2026-09-01-0900-nix]]) {sam}", "- Was born on 13 March. (in doubt 7f2a) ([[2026-09-05-0900-nix]]) {sam}", "## Plans", "- Wants to learn the piano. ([[2026-09-05-0900-nix]]) {sam}", ""].join("\n"));
  await h.memory.sync();

  h.dm(GADING_DM, "nouva", "Cari memori soal board STB", "Sebentar.", at(22, 10));
  h.clock.now = at(23);
  const unsummarized = scripted([{ when: "## Group", answer: { merge: [{ n: [1, 2], text: "Owns a MacBook Air M1 laptop." }], remove: [3] } }], { tags: [] }).ask;
  for (let night = 0; night < 4; night += 1) await h.memory.pass(unsummarized);

  // Half a year on: the filed conversations' transcripts are compacted, and kept in the archive.
  h.clock.now = at(23) + (h.config.memory.transcriptDays + 1) * 86_400_000;
  await h.memory.pass(scripted([]).ask);
  await h.memory.embedCatchUp();
}

/**
 * A knowledge base with something in each of its views: a collection everyone may be answered from, its documents read
 * (one linking another) and a photo kept but not read; one kept to two people and about one of them, for one agent;
 * one for a group; and one put away. Read, and embedded with the rest.
 */
async function kept(h: Household): Promise<void> {
  const put = (path: string, text: string) => writeTextFile(join(h.knowledgeRoot, path), text);
  await put("house/knowledge.toml", 'name = "House"\ndescription = "How the house runs: the router, the wifi, the bins."\nreaders = "everyone"\n');
  await put("house/router.md", "# Router\nThe router is in the hall. Its admin page is at 192.168.0.1.\n## Wifi\nThe password is in [[Wifi]].\n");
  await put("house/wifi.md", "# Wifi\nThe guest network is called Rumah-Tamu.\n");
  await put("house/porch.jpg", "a photo, not read");
  await put("health/knowledge.toml", 'name = "Kak Sam\'s check-ups"\ndescription = "Lab results and the next check-up dates"\nagents = ["nouva"]\nreaders = ["gading", "sam"]\nabout = ["sam"]\n');
  await put("health/lab-2026-10.md", "# Lab results, October\nBlood test on 12 October: all within range. The next one is in April.\n");
  await put("family/knowledge.toml", 'name = "Family"\nreaders = "group:telegram:main:-100200"\n');
  await put("family/recipes.md", "# Recipes\nRendang, the way Mum makes it.\n");
  await put("old/knowledge.toml", 'name = "Old notes"\narchived = true\n');
  await put("old/router-2019.md", "# The old router\nReplaced in 2024.\n");
  // One time for every file: written a millisecond apart or in the same one, two documents ranked equal sat in either
  // order (the graph puts the newest first), and the fixture differed from one run to the next.
  for (const path of ["house/router.md", "house/wifi.md", "house/porch.jpg", "health/lab-2026-10.md", "family/recipes.md", "old/router-2019.md"]) {
    setModifiedTime(join(h.knowledgeRoot, path), INSTANT);
  }
  await h.memory.knowledge.sync();
  await h.memory.embedCatchUp();
}

/** A conversation with one finished turn and one at work: a call, a helper's call, a wait on an approval. */
/** The tester's own conversation with nouva: begun by their account, as the dashboard begins one, so it is theirs to read. */
function conversation(bench: Bench, account: string): { session: string; done: string; working: string } {
  const session = bench.sessions.load({ agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" });
  const where = { sessionId: session.id, agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" };
  const done = TurnRecorder.begin(bench.turns, { ...where, senderId: account, prompt: "is the disk full?" })!;
  done.step("tool", "exec df -h", { callId: "c1", name: "exec" });
  done.step("tool_done", "exec ok · 12ms", { callId: "c1", name: "exec", error: false, outcome: "ok" });
  done.finish({ status: "done", reply: "No — 40% used.", model: "test-model", toolCalls: 1, inputTokens: 120, outputTokens: 8 });
  // A second earlier than the turn at work, as it was: begun in the same millisecond, it reads as a newer finished one.
  bench.db.prepare("UPDATE turn_records SET started_at = started_at - 1000 WHERE id = ?").run(done.id);
  const working = TurnRecorder.begin(bench.turns, { ...where, senderId: account, prompt: "clean the build" })!;
  working.step("reasoning", "The build directory is large; a helper can check the cache.");
  working.step("tool", "delegate 1 task", { callId: "c2", name: "delegate" });
  stepsInto(bench.turns, working.id, { via: "delegate", by: "nouva" })!("tool", "du -sh cache", { callId: "c3", name: "exec" });
  working.step("waiting", "waiting for approval: exec", { callId: "c4", name: "exec", approvalId: "apr_1" });
  // Written as a finished turn writes it — the conversation is known by its id, as its work notes are looked up.
  bench.sessions.save(where, [{ role: "user", content: "is the disk full?", timestamp: Date.now() }, { role: "assistant", content: "No — 40% used." }], 12);
  return { session: session.id, done: done.id, working: working.id };
}

/**
 * The conversation's work notes, as the agent's tools leave them: a task with its sub-headings and the plan kept with
 * it — a step of each state, the skipped one with why — and a task untouched for two weeks, set aside by the sweep.
 */
async function workNotes(dataDir: string): Promise<NotesStore> {
  let now = INSTANT - STALE_AFTER_MS - 86_400_000;
  const notes = new NotesStore(join(dataDir, "notes"), () => now);
  const key = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" };
  await notes.write(key, "Try the remote cache", "Parked: the remote cache needs a token nobody has.");
  now = INSTANT;
  await notes.write(key, "Clean the build", "### Goal\nFree space on the build disk.\n\n### Done\n- Measured the cache: 41 GB.\n\n### Next\n- Ask before deleting anything.");
  await notes.keepPlan(key, "Clean the build", [
    { text: "Measure the cache", state: "done" },
    { text: "Ask before deleting", state: "active" },
    { text: "Delete artifacts older than a week", state: "pending" },
    { text: "Prune Docker images", state: "skipped", reason: "no Docker on this box" },
  ]);
  await notes.sweep(now);
  return notes;
}

/**
 * Two missions of nouva's, as a person starts them from the dashboard: one at work, its checklist part done with a note
 * on the finished step, and one stopped. Each has a folder of its own, so no mission id is in a path.
 */
async function missions(bench: Bench, notes: NotesStore, account: string): Promise<{ missions: Missions; working: string; stopped: string }> {
  const service = new Missions({
    store: new MissionStore(bench.db),
    settings: () => ({ perAgent: 2, maxRunning: 2, limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 }),
    agents: { exists: () => true, asleep: () => false, privateDir: () => "/srv/nouride/workspace/private/nouva" },
    notes,
    parked: () => [],
    tell: async () => {},
    queueTurn: () => true,
    stopTurn: () => {},
    branchRefusal: async () => null,
    prepare: async () => {},
    check: async () => ({ passed: true, failed: null }),
    review: async () => ({ pass: true, findings: "", tokens: 0 }),
    now: () => INSTANT,
  });
  const start = (goal: string, workdir: string) => {
    const started = service.start({ agentId: "nouva", goal, checks: ["test -s report.md"], workdir, startedBy: account, gatewayId: "web:dashboard", chatId: "missions" });
    if ("refused" in started) throw new Error(started.refused);
    return started.mission.id;
  };
  const working = start("Write a report on the disk usage of the build box", "/srv/nouride/workspace/shared/report");
  await notes.keepPlan({ agentId: "nouva", gatewayId: "web:mission", chatId: working }, "Mission", [
    { text: "Measure each directory", state: "done", note: "du in sizes.txt — build/ is 41 GB" },
    { text: "Write report.md", state: "active" },
    { text: "Check it reads well", state: "pending" },
  ]);
  const stopped = start("Tidy the old logs", "/srv/nouride/workspace/shared/logs");
  service.stop(stopped, "tester");
  return { missions: service, working, stopped };
}

/**
 * Automations, one of each kind the page draws: a list of steps on a timer whose newest run failed its command, had
 * its agent look into it and now waits for a person; a change an agent suggested to it; one thing at a time of day
 * that ran; a webhook; a list an agent proposed, started by hand; and one that watches, which told and turned itself
 * off. The steps run through the scheduler itself, so each outcome is what a run writes, with a stand-in for the
 * agent's turn and no chat to deliver to.
 */
async function automations(bench: Bench, account: string): Promise<{ cron: NonNullable<ControlDeps["cron"]>; names: [string, string][] }> {
  const where = { gatewayId: "telegram:main", chatId: "-100200" };
  const store = new CronStore({ db: bench.db, config: bench.config.cron, timezone: "Asia/Jakarta", now: () => INSTANT });
  // Quiet hours set, as an install that uses them has: the afternoon the fixture is asked in is outside them.
  bench.config.cron.quietHours = "22:00-07:00";
  const scheduler = new CronScheduler({
    store,
    config: bench.config.cron,
    now: () => INSTANT,
    watch: new WatchStore(bench.db, () => INSTANT),
    quiet: new Quiet({ hours: () => bench.config.cron.quietHours, timeZone: () => "Asia/Jakarta", now: () => INSTANT }),
    executors: {
      runTurn: async () => ({ text: "The payment service was restarting after its update. It answers again now, and nothing else is down." }),
      dispatchTurn: () => "sent",
      deliver: async () => ({ ok: true }),
      commandSandbox: () => ({ cwd: bench.dataDir, env: {} }),
    },
  });
  // The tester's own, as one made on the dashboard is its maker's: the pages open on "mine".
  const make = (input: Omit<JobInput, "agentId" | "target" | "createdBy" | "owner">): Job => store.create({ agentId: "nouva", target: where, createdBy: "usr_1", owner: `web:${account}`, ...input });
  const check: JobStep = { id: "check", kind: "command", argv: ["sh", "-lc", "echo 'the shop answered 503' >&2; exit 22"], then: "end", whenFailed: "next" };
  const find: JobStep = { id: "find", kind: "agentTurn", name: "Find out why", message: "The shop's health check failed. Find out why and say what you found." };
  const ok: JobStep = { id: "ok", kind: "approval", ask: "Send what was found to the group?", whenFailed: "end" };
  const tell: JobStep = { id: "tell", kind: "systemEvent", name: "Tell the group", text: "The shop was down. What we found is above." };

  const shop = make({ name: "Shop health check", trigger: { kind: "every", everyMs: 600_000 }, payload: { kind: "steps", steps: [check, find, ok, tell] } });
  await scheduler.runNow(shop.id, "usr_1");
  const proposal = { by: "nouva", gatewayId: where.gatewayId, chatId: where.chatId, for: "usr_1", at: INSTANT };
  const change = make({
    name: "Shop health check",
    trigger: { kind: "every", everyMs: 600_000 },
    payload: { kind: "steps", steps: [check, find, ok, tell, { id: "log", kind: "command", name: "Note it down", argv: ["sh", "-lc", "date >> outages.log"] }] },
    proposal: { ...proposal, replaces: shop.id },
  });
  const brief = make({ name: "Morning brief", trigger: { kind: "cron", expr: "0 7 * * *" }, payload: { kind: "agentTurn", message: "Sum up what came in overnight, in five lines." } });
  await scheduler.runNow(brief.id, "usr_1");
  const order = make({ name: "New order", trigger: { kind: "webhook" }, payload: { kind: "agentTurn", message: "A new order came in. Read what was sent and say who ordered what." } });
  const backup = make({
    name: "Backup check",
    trigger: { kind: "manual" },
    payload: { kind: "steps", steps: [{ id: "s1", kind: "command", argv: ["sh", "-lc", "ls backups | tail -1"], whenEmpty: "next" }, { id: "s2", kind: "agentTurn", message: "Say whether last night's backup is there." }] },
    proposal,
  });

  /**
   * The watch: a camera's webhook with a script in front of it, marked to go on only when what it says changed, on an
   * automation that tells once, at once whatever the hour. Three calls, as the camera makes them: it tells and turns
   * itself off; turned on again it reads the same and ends at the script; then something else is at the door, and it
   * tells and is off again. So the page has each: the marks, a step that said the same as last time, and an
   * automation off because it told.
   */
  const door = make({
    name: "Door camera",
    trigger: { kind: "webhook" },
    payload: { kind: "steps", steps: [{ id: "read", kind: "command", name: "Read what the camera saw", argv: ["cat"], onlyChanged: true }, { id: "say", kind: "systemEvent", name: "Say so", text: "Somebody is at the door." }] },
    delivery: { mode: "announce", once: true, atOnce: true },
  });
  for (const body of ["a person at the door", "a person at the door", "a parcel at the door"]) {
    store.setEnabled(door.id, true, "usr_1");
    await scheduler.runNow(door.id, "camera", { body });
  }

  const jobs = [shop, change, brief, order, backup, door];
  const runs = jobs.flatMap((job) => store.runs(job.id));
  const hook = store.get(order.id)?.webhookToken ?? "";
  const camera = store.get(door.id)?.webhookToken ?? "";
  return {
    cron: { store, scheduler, timezone: "Asia/Jakarta" },
    names: [
      ...jobs.map((job, n): [string, string] => [job.id, `cron_${n + 1}`]),
      ...runs.map((run, n): [string, string] => [run.id, `run_${n + 1}`]),
      [hook, "hook_1"],
      [`/hooks/${hook}`, "/hooks/hook_1"],
      [camera, "hook_2"],
      [`/hooks/${camera}`, "/hooks/hook_2"],
    ],
  };
}

/** The License page's service on an install that swaps its own files, and Nouverse with a Pro on sale for its machine. */
function licensesOf(dataDir: string): Licenses {
  const offer = { ...ANSWERS.offer.body, payload: { ...ANSWERS.offer.body.payload, build: { state: "available", tag: "v0.8.99" }, targets: ["darwin-arm64", "linux-arm64", "linux-x64"] } };
  return new Licenses({
    dataDir,
    edition: "community",
    version: VERSION,
    machine: "attic",
    env: {},
    service: createLicenseService("https://service.test", nouverse({ "/offer": { status: 200, body: offer } }).fetchImpl),
    facts: async () => ({ version: VERSION, edition: "basic", installDir: dataDir, installDirWritable: true, supervisor: "systemd", restartsOnExit: true, compiled: true, platform: "linux", arch: "x64", musl: false }),
    track: () => "latest",
    update: { pending: () => false, change: () => new Promise(() => {}), download: () => ({ status: "idle", received: 0, total: null, tag: null, artifact: null, path: null, error: null }) },
    plugin: () => undefined,
    hostedFor: () => undefined,
    restart: () => {},
    audit: () => {},
    timers: [],
  });
}

/**
 * A Telegram group nouva talks in, named by Telegram and renamed by the operator, where a family member and a stranger
 * spoke.
 */
function aGroup(bench: Bench): void {
  const where = { agentId: "nouva", gatewayId: "telegram:main", chatId: "-100200" };
  bench.sessions.save(where, [{ role: "user", content: "Gading: lampu teras mati", timestamp: INSTANT }, { role: "assistant", content: "Kucek." }], 10);
  const log = new RoomMessageStore(bench.db);
  log.record({ id: "g1", gatewayId: where.gatewayId, chatId: where.chatId, senderId: "999", senderName: "Tetangga", text: "halo", at: INSTANT });
  log.record({ id: "g2", gatewayId: where.gatewayId, chatId: where.chatId, senderId: "814", senderName: "gading_n", text: "lampu teras mati", at: INSTANT + 1 });
  const names = new RoomNameStore(bench.db);
  names.setPlatformTitle("telegram", where.chatId, "Keluarga Besar");
  names.choose("telegram", where.chatId, "Rumah");
}

/** Ids and paths by the names the fixture gives them, clocks to one instant, durations (`ms`, `…Ms`) to 0. */
function normalised(value: unknown, names: Map<string, string>): unknown {
  if (typeof value === "string") {
    let out = names.get(value) ?? value;
    for (const [from, to] of names) if (from.startsWith("/") && out.includes(from)) out = out.split(from).join(to);
    // A clock written as text (a secret's `addedAt`, 0.8.19) is the same one instant as one written as a number.
    return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(out) ? new Date(INSTANT).toISOString() : out;
  }
  if (typeof value === "number") return value >= 1_000_000_000 ? INSTANT : value;
  if (Array.isArray(value)) return value.map((item) => normalised(item, names));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === "ms" || (key.endsWith("Ms") && typeof item === "number") ? 0 : normalised(item, names)]));
  }
  return value;
}

/** The whole install, with the routes mounted over it as the daemon mounts them, and the tester signed in. */
export async function wholeInstall() {
  const home = await household({ embed: (texts) => texts.map(() => [1, 0, 0, 0]) });
  const bench = await pipelineBench({
    config: {
      providers: {
        test: { kind: "openai", base_url: "https://fake.test/v1", api_key: "testkey" },
        ollama: { kind: "openai", base_url: "http://127.0.0.1:11434/v1", api_key: "testkey" },
      },
      people: home.config.people.map((person) => ({ key: person.key, name: person.name, ids: person.ids })),
      mcp_server: { enabled: true },
    },
    deps: ({ db }) => ({ roomMessages: new RoomMessageStore(db) }),
  });
  const { config, db, dataDir, agentsDir, registry, providers } = bench;
  const audit = new AuditLog(db);
  const approvals = new SqliteApprovalGate({ db, timeoutMs: 300_000 });
  // The household's memory settings, one object, so the Settings page describes the memory it shows.
  config.memory = home.config.memory;
  config.daemon.timezone = home.config.daemon.timezone;
  const pass = startMemoryPass({ config, registry, providers, memory: home.memory, now: () => home.clock.now });
  const close = () => {
    clearInterval(pass.timer);
    approvals.shutDown();
    audit.stop();
    bench.dispose();
    home.close();
  };
  try {
    await remembered(home);
    await kept(home);
    const configPath = join(dataDir, "config.toml");
    await writeTextFile(configPath, "");
    const secrets = await SecretStore.open(dataDir, { TESTKEY: "sk-test" });
    await secrets.set("team_brave", "EXAMPLE-not-a-real-key");
    // The MCP library: a remote server waiting for its login, and a stdio one nouva uses with the library's variable.
    await writeTextFile(
      join(agentsDir, "mcp.toml"),
      ['[[servers]]', 'name = "notion"', 'transport = "streamable-http"', 'url = "https://mcp.notion.com/mcp"', "",
        '[[servers]]', 'name = "github"', 'transport = "stdio"', 'command = "npx"', 'args = ["-y", "@acme/github-mcp"]', 'env_secrets = { GITHUB_TOKEN = "mcp-lib-github-github_token" }', ""].join("\n"),
    );
    await secrets.set("mcp-lib-github-github_token", "EXAMPLE-not-a-real-token");
    await writeTextFile(join(agentsDir, "nouva", "mcp.toml"), "[servers.github]\non = true\n");
    await registry.reload("nouva");
    const users = new UserStore({ db, passwords: cheapPasswords, audit });
    const tester = await users.create({ username: "tester", password: "tester-password-1", role: "admin", createdBy: "test" });
    // The tester's account is one of a household person's, as each account is someone in People: what that person said
    // here and on the apps is the tester's to read.
    const gading = config.people.find((person) => person.key === "gading")!;
    gading.ids = [...(gading.ids ?? []), `web:${tester.id}`];
    const cookie = `${SESSION_COOKIE}=${users.startSession(tester.id).token}`;
    const mcpTokens = new McpTokenStore(db, (person) => accountOf(config.people, person, (id) => users.byId(id) !== null));
    const token = mcpTokens.create({ person: "gading", agents: ["nouva"], scopes: ["agents", "memory"], label: "zed", app: "zed", name: "Zed", now: INSTANT, lastsDays: null }).token;

    const notes = await workNotes(dataDir);
    const work = await missions(bench, notes, tester.id);
    const jobs = await automations(bench, tester.id);
    // On the bench's machine, as its pipeline is: the fixture says how much runs at once, and must not say this laptop's.
    const ctx = { config, db, gateways: bench.gateways, startedAt: Date.now(), configSource: configPath, status: "ready", agentCount: 1, providerErrors: new Map(), machine: BENCH_MACHINE } as unknown as DaemonContext;
    const app = new Hono();
    mountControlRoutes(app, {
      ctx,
      token: "control-token-for-tests-0000000000",
      secrets,
      settings: new SettingsService({ config, configPath, secrets, providers, gatewayStatus: () => ctx.gateways, keyHeld: () => null, audit }),
      setup: new SetupService({ config, configPath, dataDir, agentsDir, secrets, providers, registry, audit, userCount: () => users.count(), fetchImpl: outside() }),
      skillHub: new SkillHub({
        scratchDir: dataDir, agentsDir, reflection: {} as never, fetchImpl: outside(), checkUrlImpl: async () => ({ allowed: true }) as never,
        catalog: createSkillsCatalog({ url: SKILLS_CATALOG, fetch: { fetchImpl: outside(), checkUrlImpl: async () => ({ allowed: true }) as never } }),
      }),
      users,
      audit,
      approvals,
      pipeline: bench.pipeline,
      registry,
      providers,
      access: bench.access,
      sessions: bench.sessions,
      turns: bench.turns,
      events: bench.events,
      // The group's log, as the daemon hands the control plane the one the pipeline writes: what a group last heard.
      roomMessages: new RoomMessageStore(db),
      rooms: new RoomStore(db),
      roomPins: new RoomPinStore(db),
      memory: home.memory,
      memoryPass: pass,
      mcpTokens,
      notes,
      missions: work.missions,
      cron: jobs.cron,
      local: { id: "web:dashboard" },
      licenses: licensesOf(dataDir),
      // As the boot hands it out on a build without the gateway, which the suite runs as: off, and nothing to switch.
      llmGateway: new GatewaySwitch({ carried: false, decidedBy: null, start: async () => { throw new Error("not carried"); }, save: async () => ({ ok: true }) }),
    } as unknown as ControlDeps);

    const ids = conversation(bench, tester.id);
    aGroup(bench);
    const names = new Map<string, string>([
      [ids.session, "ses_1"],
      [ids.done, "turn_1"],
      [ids.working, "turn_2"],
      ...jobs.names,
      [work.working, "msn_1"],
      [work.stopped, "msn_2"],
      [sessionIdFor({ agentId: "nouva", gatewayId: "web:mission", chatId: work.working }), "ses_msn_1"],
      [tester.id, "usr_1"],
      [`web:${tester.id}`, "web:usr_1"],
      [token.id, "tok_1"],
      [installFingerprint(dataDir), "install_1"],
      [VERSION, "0.7.10"],
      ...(await home.memory.proposals()).map((proposal, n): [string, string] => [proposal.id, `prp_${n + 1}`]),
      [dataDir, "/srv/nouride/data"],
      [agentsDir, "/srv/nouride/agents"],
      [home.config.memory.dir, "/srv/nouride/memory"],
    ]);
    const asked = { session: ids.session, mission: work.working, automation: jobs.names[0]![0], watch: jobs.names[5]![0] };
    /** A route, asked as whoever this cookie signs in, with what else the request says. */
    const request = (path: string, as: string | null = cookie, says: Record<string, string> = {}) => app.request(`/api/control${path}`, { headers: { ...says, ...(as ? { cookie: as } : {}) } }, { clientAddress: "203.0.113.10" });
    return { request, ctx, users, bench, home, names, asked, close };
  } catch (error) {
    close();
    throw error;
  }
}

/** Every fixture the mount test answers from, as the routes answer it now. */
export async function wireAnswers(): Promise<Record<string, unknown>> {
  const install = await wholeInstall();
  try {
    const answered: Record<string, unknown> = {};
    for (const [fixture, asked] of Object.entries(ASKED)) {
      const path = asked(install.asked);
      const answer = path === "/health" ? buildHealth(install.ctx, () => ({ rssMb: 64, heapUsedMb: 32 }) as never).payload : await (await install.request(path)).json();
      answered[fixture] = normalised(answer, install.names);
    }
    return answered;
  } finally {
    install.close();
  }
}
