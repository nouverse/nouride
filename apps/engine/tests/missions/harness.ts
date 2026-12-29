/**
 * The missions service on a real, migrated database, with everything it reaches faked: what it says to the chat, the
 * turns it queues, the jobs it stops, the checks it runs, the approvals it has parked, and the clock.
 */

import { join } from "node:path";
import { titleFromGoal, type ApprovalStatus, type MessageEnvelope } from "@nouride/shared";
import { openAndMigrate } from "@/db/index.ts";
import type { CheckResult } from "@/modules/missions/checks.ts";
import type { Review } from "@/modules/missions/checking.ts";
import type { MissionsDeps, Said } from "@/modules/missions/deps.ts";
import { Missions } from "@/modules/missions/missions.ts";
import { MissionStore } from "@/modules/missions/missions.store.ts";
import type { MissionsInForce } from "@/modules/missions/slots.ts";
import type { AnswerReach } from "@/modules/missions/asking.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { NotesStore, type PlanStep } from "@/modules/notes/store.ts";
import { ownReason } from "../../../dashboard/src/modules/missions/lib/reasons.ts";
import { tempDir } from "../helpers.ts";

/** Let what was started settle — a mission's first turn and its checks are queued from promises, not timers. */
async function drain(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

/**
 * The daemon's side of a route test, as far as whose a mission is goes (`web/control/whose.ts`): one person holding
 * the accounts these tests sign in as and the chat id this harness starts missions from, so what a test starts is
 * its account's own to read and change. A test about another person's mission says its own people.
 */
export const STARTERS_CTX = {
  config: { people: [{ key: "starter", name: "Starter", ids: ["web:usr_admin", "web:usr_operator", "web:usr_viewer", "web:usr_1", "web:usr_op", "telegram:8142"] }] },
};

/**
 * A turn queued, for a reason the mission's page has words for: one it has none for is read out to a person as what the
 * agent was told to do about it, so a reason new here needs its words there first.
 */
function takeTurn(queued: MessageEnvelope[], envelope: MessageEnvelope): boolean {
  if (!ownReason(envelope.text)) throw new Error(`The mission's page has no words for why this turn starts (apps/dashboard/src/modules/missions/lib/reasons.ts): ${envelope.text}`);
  queued.push(envelope);
  return true;
}

/** The approvals' record as the missions' routes read it, with nothing asked and nothing answered. */
export const NO_APPROVALS = { pending: () => [], recentlySettledForChat: () => [] };

export const SETTINGS: MissionsInForce = { perAgent: 1, maxRunning: 2, limitHours: 8, limitTurns: 50, limitTokens: 50_000_000 };

/** The ports for folders no mission names, where a test lists some: each one asked about, and the ones removed. */
function leftFolders(options: { left?: () => { agentId: string; id: string; changedAt: number }[]; unsavedInLeft?: (missionId: string) => string[]; leftUncommitted?: (mission: Mission) => Promise<string[]>; answerReach?: AnswerReach | null }) {
  const asked: string[] = [];
  const removed: string[] = [];
  const removeLeft = async (agentId: string, missionId: string, how?: { keepUnsaved: boolean }) => {
    asked.push(`${agentId}:${missionId}`);
    // As the daemon's: what is uncommitted holds a folder only where the removal asks first.
    const unsaved = how?.keepUnsaved ? (options.unsavedInLeft?.(missionId) ?? []) : [];
    if (unsaved.length === 0) removed.push(missionId);
    return unsaved;
  };
  // What an ended mission's notice reads of its folder: only where a test says what is there.
  const unsaved = options.leftUncommitted ? { leftBehind: options.leftUncommitted } : {};
  // How an answer reaches a turn at work, where a test is about the words `ask` gives for it.
  const reach = options.answerReach !== undefined ? { answerReach: () => options.answerReach ?? null } : {};
  return { asked, removed, ports: { ...(options.left ? { folders: options.left, removeLeft } : {}), ...unsaved, ...reach } };
}

/**
 * A start as a person makes one from a DM. An agent's start gives a title, which a test that is not about titles
 * leaves to its goal.
 */
function asStarted(goal: string, extra: Partial<Parameters<Missions["start"]>[0]>): Parameters<Missions["start"]>[0] {
  const named = extra.byAgent && extra.title === undefined ? { title: titleFromGoal(goal) } : {};
  return { agentId: "nova", goal, startedBy: "8142", gatewayId: "telegram:nova", chatId: "8142", ...named, ...extra };
}

/** The ports a test hands the service as they are, each only where the test names one. */
function handedOver(options: Pick<MissionsDeps, "sourceRepository" | "runsOnCli" | "tellDraft" | "freeToDelete" | "worksOn">): Partial<MissionsDeps> {
  return {
    ...(options.worksOn ? { worksOn: options.worksOn } : {}),
    ...(options.sourceRepository ? { sourceRepository: options.sourceRepository } : {}),
    ...(options.runsOnCli ? { runsOnCli: options.runsOnCli } : {}),
    ...(options.tellDraft ? { tellDraft: options.tellDraft } : {}),
    ...(options.freeToDelete ? { freeToDelete: options.freeToDelete } : {}),
  };
}

/** The message that would start a mission's next turn: the last one queued for it, or one that says to go on. */
function lastQueued(queued: readonly MessageEnvelope[], mission: Mission): MessageEnvelope {
  return [...queued].reverse().find((one) => one.chatId === mission.id) ?? ({ gatewayId: "web:mission", chatId: mission.id, text: "continue.", senderId: "nouride:system", raw: { via: "mission" } } as MessageEnvelope);
}

/** A reviewer that cannot run. */
async function noReviewer(): Promise<Review> {
  throw new Error("the model is down");
}

export async function missionsHarness(options: { workbenchSince?: () => { at: number; first: boolean }; settings?: Partial<MissionsInForce>; agents?: string[]; jobAllowed?: (jobId: string) => readonly string[]; prepare?: (mission: Mission) => Promise<string | void>; branchRefusal?: (request: { agentId: string; workdir: string; branch: string }) => Promise<string | null>; sourceRepository?: (workdir: string) => string; runsOnCli?: (agentId: string) => boolean; worksOn?: MissionsDeps["worksOn"]; freeToDelete?: (agentId: string) => boolean; readBrief?: (path: string) => string | null; goalBriefOf?: (mission: Mission) => string | null; stopTurn?: (mission: Mission) => void; helperTokens?: (missionId: string, since: number) => number; runningTokens?: (missionId: string) => number; personSaid?: (mission: Mission) => string | null; turnStartedAt?: (turnId: string) => number | null; checkRefusal?: (request: { agentId: string; workdir?: string }, command: string) => string | null; steerTurn?: MissionsDeps["steerTurn"]; /** Whether a mission's page opens from its chat, which makes its notices cards: absent, they are typed. */ pageOf?: MissionsDeps["pageOf"]; diskLow?: () => number | null; left?: () => { agentId: string; id: string; changedAt: number }[]; unsavedInLeft?: (missionId: string) => string[]; unsavedIn?: (mission: Mission) => string[]; leftUncommitted?: (mission: Mission) => Promise<string[]>; answerReach?: AnswerReach | null; noFolder?: (mission: Mission) => boolean; tellDraft?: MissionsDeps["tellDraft"]; /** Ports as a test has them, in place of the ones faked here. */ ports?: Partial<MissionsDeps>; /** Awaited before a brief is written to its folder: held, a test sees what waits for it; thrown from, a brief that could not be written. */ briefWritten?: (mission: Mission) => Promise<void> } = {}) {
  const db = await openAndMigrate(join(tempDir("missions"), "nouride.db"));
  const store = new MissionStore(db);
  /** Each thing said in a mission's chat, whole: its words, and what went with them. */
  const told: ({ mission: string } & Said)[] = [];
  const queued: MessageEnvelope[] = [];
  const killed: string[] = [];
  /** The missions whose CLI session was let go. */
  const letGo: string[] = [];
  /** The missions asked to end what their commands had left running, as they ended. */
  const endedLeft: string[] = [];
  const stopped: string[] = [];
  const removed: string[] = [];
  /** The removals that asked to keep a folder holding work nobody committed. */
  const keepingUnsaved: string[] = [];
  const left = leftFolders(options);
  const delivered: string[] = [];
  /** What each file delivered was captioned with, in the same order. */
  const captions: string[] = [];
  let unsent: string[] = [];
  /** Each `report.md` sent, by mission, and what it held (0.8.11). */
  const reports: { mission: string; report: string }[] = [];
  let reportRefused: string | null = null;
  /** Each `BRIEF.md` sent into a chat, by mission, and what it held. */
  const briefsSent: { mission: string; text: string }[] = [];
  let briefRefused: string | null = null;
  /** What reached the chat, in order: a notice, a `BRIEF.md`, a `report.md`, the files. */
  const sent: string[] = [];
  const remembered: string[] = [];
  /** Each mission handed to skill learning as it ended. */
  const learned: string[] = [];
  /** Every mission handed on as it ended, with how: what keeps a mission another agent started for both agents' chats. */
  const helped: string[] = [];
  /** Each draft's `BRIEF.md`, by mission (0.8.11): what `draftFolder` wrote; the folders it made. */
  const briefs = new Map<string, string>();
  const folders: string[] = [];
  /** Each mission's given files, by mission and name, kept where its own folder's `inputs/` would be. */
  const given = new Map<string, Map<string, Uint8Array>>();
  const givenPath = (mission: Pick<Mission, "agentId" | "id">, name: string) => `/work/private/${mission.agentId}/missions/${mission.id}/inputs/${name}`;
  const notes = new NotesStore(join(tempDir("mission-notes"), "notes"));
  const parked = new Map<string, { id: string; what: string }[]>();
  /** How a mission's approvals settled once no longer parked. */
  const settled = new Map<string, ApprovalStatus[]>();
  const jobs = new Map<string, { id: string; gatewayId: string; chatId: string; service?: boolean; command?: string }[]>();
  const asleep = new Set<string>();
  /** The agents whose own list leaves `mission` out, by id: a test adds one to turn the tool off for it. */
  const missionOff = new Set<string>();
  const agents = new Set(options.agents ?? ["nova", "nox"]);
  let checks: (mission: Mission, signal: AbortSignal) => Promise<CheckResult> = async () => ({ passed: true, failed: null });
  let review: ((mission: Mission, earlier?: string, signal?: AbortSignal) => Promise<Review>) | undefined;
  let now = 1_000_000;
  const settings = { ...SETTINGS, ...options.settings };

  const deps: MissionsDeps = {
    ...(options.jobAllowed ? { jobAllowed: options.jobAllowed } : {}),
    store,
    settings: () => settings,
    // Each agent's name as people know it, not its id: "Nova", as a pack's display name says it.
    agents: { exists: (id) => agents.has(id), asleep: (id) => asleep.has(id), privateDir: (id) => `/work/private/${id}`, nameOf: (id) => `${id[0]!.toUpperCase()}${id.slice(1)}`, missionOff: (id) => (missionOff.has(id) ? `${id[0]!.toUpperCase()}${id.slice(1)}` : null) },
    notes,
    jobs: { running: (agentId) => jobs.get(agentId) ?? [], kill: (id) => (killed.push(id), true) },
    parked: (mission) => parked.get(mission.id) ?? [],
    settled: (mission) => settled.get(mission.id) ?? [],
    withdraw: (mission) => void parked.delete(mission.id),
    letGoCli: (mission) => void letGo.push(mission.id),
    endLeft: (mission) => void endedLeft.push(`${mission.id} ${mission.status}`),
    tell: async (mission, text, how) => void (told.push({ ...how, mission: mission.id, text }), sent.push("notice")),
    queueTurn: (envelope) => takeTurn(queued, envelope),
    stopTurn: (mission) => {
      stopped.push(mission.id);
      options.stopTurn?.(mission);
    },
    branchRefusal: options.branchRefusal ?? (async () => null),
    ...handedOver(options),
    readBrief: options.readBrief ?? ((path: string) => [...briefs.entries()].find(([id]) => path.includes(`/missions/${id}/`))?.[1] ?? null), readOwnBrief: (path: string) => [...briefs.entries()].find(([id]) => path.includes(`/missions/${id}/`))?.[1] ?? null,
    draftFolder: async (mission: Mission, brief?: string) => {
      folders.push(mission.id);
      if (brief !== undefined) await options.briefWritten?.(mission);
      if (brief !== undefined) briefs.set(mission.id, brief);
      return briefs.has(mission.id);
    },
    briefOf: (mission: Mission) => (briefs.has(mission.id) ? `/work/private/${mission.agentId}/missions/${mission.id}/BRIEF.md` : null),
    ...(options.goalBriefOf ? { goalBriefOf: options.goalBriefOf } : {}),
    ...(options.checkRefusal ? { checkRefusal: options.checkRefusal } : {}),
    ...(options.helperTokens ? { helperTokens: (mission: Mission, since: number) => options.helperTokens!(mission.id, since) } : {}),
    ...(options.runningTokens ? { runningTokens: (mission: Mission) => options.runningTokens!(mission.id) } : {}),
    ...(options.personSaid ? { personSaid: options.personSaid } : {}),
    ...(options.turnStartedAt ? { turnStartedAt: options.turnStartedAt } : {}),
    ...(options.steerTurn ? { steerTurn: options.steerTurn } : {}),
    ...(options.pageOf ? { pageOf: options.pageOf } : {}),
    ...(options.diskLow ? { diskLow: options.diskLow } : {}),
    ...(options.workbenchSince ? { workbenchSince: options.workbenchSince } : {}),
    ...left.ports,
    prepare: options.prepare ?? (async () => {}),
    check: (mission, signal) => checks(mission, signal),
    review: (mission, signal, earlier) => (review ? review(mission, earlier, signal) : Promise.resolve({ pass: true, findings: "", tokens: 0 })),
    remember: async (mission) => void remembered.push(mission.id),
    learn: (mission) => void learned.push(mission.id),
    helped: (mission) => void helped.push(`${mission.id} ${mission.status} by ${mission.byAgent ?? "a person"}`),
    remove: async (mission, how) => {
      if (how?.keepUnsaved) keepingUnsaved.push(mission.id);
      // No folder of its own there: nothing to remove, and said as that.
      if (options.noFolder?.(mission)) return null;
      // As the daemon's: with work nobody committed and `keepUnsaved`, it is named and nothing is removed.
      const unsaved = how?.keepUnsaved ? (options.unsavedIn?.(mission) ?? []) : [];
      if (unsaved.length === 0) removed.push(mission.id);
      return unsaved;
    },
    // Its folder is there until it is removed, as a mission's is.
    folderKept: (mission) => !removed.includes(mission.id) && options.noFolder?.(mission) !== true,
    deliver: async (_mission, files) => (delivered.push(...files.map((file) => file.path)), captions.push(...files.map((file) => file.caption)), sent.push("files"), unsent),
    heldBack: (_mission, path) => /(^|\/)\.env$/.test(path),
    keepInput: async (mission, name, bytes) => void (given.get(mission.id) ?? given.set(mission.id, new Map()).get(mission.id)!).set(name, bytes),
    dropInput: async (mission, name) => given.get(mission.id)?.delete(name) === true,
    inputsOf: (mission) => [...(given.get(mission.id) ?? new Map<string, Uint8Array>()).entries()].map(([name, bytes]) => ({ name, path: givenPath(mission, name), size: bytes.byteLength })).sort((a, b) => a.name.localeCompare(b.name)),
    ownBytes: (_mission, path) => [...given.entries()].flatMap(([, files]) => [...files.entries()]).find(([name]) => path.endsWith(`/inputs/${name}`))?.[1] ?? null,
    sendReport: async (mission) => (reports.push({ mission: mission.id, report: mission.report ?? "" }), sent.push("report.md"), reportRefused),
    sendBrief: async (mission, text) => (briefsSent.push({ mission: mission.id, text }), sent.push("BRIEF.md"), briefRefused),
    now: () => now,
    ...options.ports,
  };
  let missions = new Missions(deps);

  return {
    db,
    store,
    /** The service — a new one after `restart`. */
    get missions() {
      return missions;
    },
    /** The daemon started again over the same database: a new service, nothing the last one held in memory. */
    restart: () => void (missions = new Missions(deps)),
    told,
    queued,
    killed,
    letGo,
    endedLeft,
    stopped,
    removed,
    keepingUnsaved,
    askedLeft: left.asked,
    removedLeft: left.removed,
    delivered,
    captions,
    setUnsent: (names: string[]) => void (unsent = names),
    reports,
    setReportRefused: (why: string | null) => void (reportRefused = why),
    briefsSent,
    setBriefRefused: (why: string | null) => void (briefRefused = why),
    sent,
    remembered,
    learned,
    helped,
    briefs,
    given,
    folders,
    notes,
    parked,
    settled,
    jobs,
    asleep,
    missionOff,
    settings,
    setChecks: (fn: (mission: Mission, signal: AbortSignal) => Promise<CheckResult>) => void (checks = fn),
    setReview: (fn: (mission: Mission, earlier?: string, signal?: AbortSignal) => Promise<Review>) => void (review = fn),
    /** From here on the reviewer cannot run: a mission that says it is done comes to its person, to accept or send back. */
    reviewerDown: () => void (review = noReviewer),
    tick: (ms: number) => void (now += ms),
    now: () => now,
    /** A checklist for a mission, as `notes` would keep it from its `steps`. */
    async plan(missionId: string, steps: PlanStep[], agentId = "nova"): Promise<void> {
      await notes.keepPlan({ agentId, gatewayId: "web:mission", chatId: missionId }, "Mission", steps);
    },
    /** Start one in a DM, as a person would from a chat — and let its first turn be queued. */
    async start(goal = "write the report", extra: Partial<Parameters<Missions["start"]>[0]> = {}): Promise<Mission> {
      const result = missions.start(asStarted(goal, extra));
      if ("refused" in result) throw new Error(result.refused);
      await drain();
      return result.mission;
    },
    /** Run the turn its last queued message would start, and end it as given. */
    turn(mission: Mission, outcome: Partial<{ toolCalls: number; worked: number; tokens: number; tokensUnknown: boolean; failed: boolean; error: string; interrupted: boolean; readOutside: boolean; outOfOutput: true }> = {}, during?: () => void) {
      const shape = missions.shapeFor(mission.agentId, lastQueued(queued, mission));
      if (!shape) return null;
      // What the agent says through `mission` comes while its turn runs.
      during?.();
      shape.ended({ toolCalls: outcome.toolCalls ?? outcome.worked ?? 1, worked: outcome.worked ?? 1, tokens: outcome.tokens ?? 1000, failed: outcome.failed ?? false, interrupted: outcome.interrupted ?? false, readOutside: outcome.readOutside ?? false, ...(outcome.error ? { error: outcome.error } : {}), ...(outcome.tokensUnknown ? { tokensUnknown: true } : {}), ...(outcome.outOfOutput ? { outOfOutput: true } : {}) });
      return shape;
    },
    /** A turn in which the agent writes its checklist — kept on disk, so awaited before the turn ends. */
    async turnPlanning(mission: Mission, steps: PlanStep[], outcome: { worked: number }) {
      const shape = missions.shapeFor(mission.agentId, lastQueued(queued, mission));
      if (!shape) return null;
      await notes.keepPlan({ agentId: mission.agentId, gatewayId: "web:mission", chatId: mission.id }, "Mission", steps);
      shape.ended({ toolCalls: outcome.worked, worked: outcome.worked, tokens: 1000, failed: false, interrupted: false, readOutside: false });
      return shape;
    },
    /** Let what a turn queued settle — checks run in the background. */
    async settle(): Promise<void> {
      await drain();
    },
  };
}
