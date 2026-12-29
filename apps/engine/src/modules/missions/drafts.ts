/**
 * Drafts (0.8.11, RFC MISSION_DRAFTS): a mission an agent starts from a chat waits for the person's start — its goal,
 * its brief, its checks and who signs it off shown first, and changed before anything runs. On 2026-10-31 three RFC
 * missions ran with a reviewer judging documents for a person who was in the chat to read them, and none could be
 * changed once asked for. A draft is a proposal (`waiting` for an `accept`, never started): its buttons, its place under
 * needs-you and its start on a yes were there already.
 */

import { hoursLimit, missionLimitRefusal, plural, titleFromGoal, type MissionsSection } from "@nouride/shared";
import { afterRefusal } from "./decide.ts";
import { GAP } from "./notices.ts";
import { millions, shortId } from "./page.ts";
import { briefFilesOf, briefRefusal, gistOf, LIMIT_KEYS, startRefusal, titleRefusal, type CheckJudges, type StartRequest } from "./start.ts";
import type { MissionsPort } from "./missions.store.ts";
import type { Mission } from "./types.ts";
import { ownFolderOf } from "./worktree.ts";

/**
 * A brief its goal names by its path — "audit KK 1.3a per /…/audit_rina/BRIEF.md" — where the mission has no `BRIEF.md`
 * of its own (0.8.11): it is shown on the mission's page, as its report is. Its real path, every link
 * followed, and only inside the agent's private workspace: the daemon reads it, so a goal naming a path through a
 * linked folder must not put the daemon's own files — its control token — on a page. `real` is `realPathStrict`.
 */
export function goalBrief(goal: string, privateDir: string, real: (path: string) => string | null): string | null {
  const root = real(privateDir);
  if (!root) return null;
  for (const path of briefFilesOf(goal)) {
    const resolved = real(path);
    if (resolved && resolved.startsWith(`${root}/`)) return resolved;
  }
  return null;
}

/** The brief's file, in the mission's own folder: what the work is, why, what to read, what done means. */
export const BRIEF_FILE = "BRIEF.md";

/** Not started and waiting for the person's start: a draft — the agent's own, or a proposal a turn nobody typed made. */
export function isDraft(mission: Pick<Mission, "status" | "waitKind" | "startedAt">): boolean {
  return mission.status === "waiting" && mission.waitKind === "accept" && mission.startedAt === null;
}

/** Where its brief is: in the folder the daemon makes for it under its agent's own (`ownFolderOf`). */
export function briefPath(privateDir: string, missionId: string): string {
  return `${ownFolderOf(privateDir, missionId)}/${BRIEF_FILE}`;
}

/** Who signs its result off, as the person reads it: the reviewer, or its checks alone. */
export function signedOffBy(mission: Pick<Mission, "reviewOn">): string {
  return mission.reviewOn ? "the reviewer" : "its checks";
}

/** The settings a draft's own limits are read against. */
type LimitSettings = Pick<MissionsSection, "limitHours" | "limitTurns" | "limitTokens">;

/**
 * A draft's limits where they are its own and not the settings', as the person reads them before starting it — or
 * null. Their start is their yes to these: an agent may draft with more than the settings give, and nothing else
 * would put that in front of them.
 */
export function ownLimits(mission: Pick<Mission, "limits">, settings: LimitSettings): string | null {
  const { hours, turns, tokens } = mission.limits;
  const own = [
    hours !== settings.limitHours ? `${hoursLimit(hours)} of work (usually ${hoursLimit(settings.limitHours)})` : "",
    turns !== settings.limitTurns ? `${turns} ${plural(turns, "turn")} (usually ${settings.limitTurns})` : "",
    tokens !== settings.limitTokens ? `${millions(tokens)} tokens (usually ${millions(settings.limitTokens)})` : "",
  ].filter(Boolean);
  return own.length > 0 ? `Its own limits before it asks you whether to go on: ${own.join(" · ")}` : null;
}

/**
 * The draft's notice: what the person decides on before anything runs, with a line saying what changed when it is sent
 * again after an edit. The proposal said "💡 … proposes a mission" and its goal, and the person started it without the
 * checks or the sign-off in front of them. `behind`: what would hold it back were it started now, in the dispatcher's
 * words. A person who wanted two drafts to follow the mission at work left them unstarted, since nothing said that
 * a start then is a place in the queue and not a second mission at once.
 */
export function draftNotice(mission: Pick<Mission, "id" | "title" | "goal" | "agentId" | "byAgent" | "byApp" | "checks" | "reviewOn">, nameOf: (agentId: string) => string, brief: boolean, changed: readonly string[] = [], behind: string | null = null, limits: string | null = null): string {
  const id = shortId(mission.id);
  const who = `${nameOf(mission.agentId)}${mission.byAgent && mission.byAgent !== mission.agentId ? `, drafted by ${nameOf(mission.byAgent)}` : ""}`;
  const checks = mission.checks.length === 0 ? "no checks" : `${mission.checks.length} ${plural(mission.checks.length, "check")}`;
  return [
    ...(changed.length > 0 ? [`✎ Draft ${id} changed: ${changed.join(", ")}.`] : []),
    // Its name, then the goal whole: what the person decides on is what it will do, and the name is how it is called after.
    `📝 Draft ${id} · ${who}${mission.byApp ? `, from ${mission.byApp}` : ""}: ${mission.title.trim() || "untitled"}`,
    mission.goal.trim(),
    // Named as the file that follows the notice (`brief-sent.ts`): "on the mission's page" sent a person in a chat app
    // to a dashboard to read what they were about to start.
    `${checks} · signed off by: ${signedOffBy(mission)} · brief: ${brief ? `${BRIEF_FILE}, the file below` : "none"}`,
    // Its own limits (`ownLimits`), where it has any: none, and the notice is as it always was.
    ...(limits ? [limits] : []),
    `Start it: /mission accept ${id} · drop it: /mission stop ${id}`,
    ...(behind ? [`Started now, it waits its turn: ${behind}. It then starts by itself.`] : []),
  ].join(GAP);
}

/**
 * A draft's change in one line, for a chat whose notice cannot be rewritten: what changed and how to start or drop it.
 * The draft whole is on its page, and was in the chat when it was made.
 */
export function draftChangedLine(mission: Pick<Mission, "id">, changed: readonly string[]): string {
  const id = shortId(mission.id);
  return `✎ Draft ${id} changed: ${changed.join(", ")}. Start it: /mission accept ${id} · drop it: /mission stop ${id}`;
}

/**
 * What may change in a draft — the start's own fields, its limits among them: by the person on its page, or by the
 * agent that drafted it, whose change the person reads in its notice before they start it.
 */
export interface DraftChange {
  title?: string;
  goal?: string;
  checks?: readonly string[];
  /** Criteria in words; false for no reviewer; true for the reviewer on the goal. */
  review?: string | boolean;
  /** A folder to work in, or null for the mission's own. */
  workdir?: string | null;
  branch?: string | null;
  limits?: Partial<Mission["limits"]>;
  /** The mission it starts after, by its whole id; null for none, so it starts by itself. */
  after?: string | null;
  /** `BRIEF.md`'s new text, written whole. */
  brief?: string;
  /** What the work is, for its person (`Mission.gist`). Left out beside a new goal, there is none: the last was of the old one. */
  gist?: string;
}

/** Who changes it: an agent's words are working text, held to English as its start is; a person's are theirs. */
export interface DraftEditor {
  byAgent?: string;
  /** That agent had read outside content in the turn it changes the draft in: the draft counts as having read it. */
  outside?: true;
}

/**
 * The draft with a change applied, and what changed in words — or why not. Checked as a start is (`startRefusal`), except
 * the day's count, which the draft is already in.
 */
export function changedDraft(
  mission: Mission,
  change: DraftChange,
  editor: DraftEditor,
  deps: {
    exists: (agentId: string) => boolean;
    store: Pick<MissionsPort, "get">;
    now: number;
    ownFolder: string;
    judges: CheckJudges;
  },
): { mission: Mission; changed: string[] } | { refused: string } {
  if (!isDraft(mission)) return { refused: `Mission ${shortId(mission.id)} has started; a running mission's goal and checks stay as they are. Tell it something instead.` };
  const next: Mission = { ...mission, checks: [...mission.checks], limits: { ...mission.limits } };
  const changed: string[] = [];
  if (change.title !== undefined && change.title.trim() !== mission.title) {
    // Emptied, it is named from its goal again, as one started with none is.
    const why = titleRefusal(change.title, false);
    if (why) return { refused: why };
    next.title = change.title.trim();
    changed.push("title");
  }
  if (change.goal !== undefined && change.goal.trim() !== mission.goal) {
    next.goal = change.goal.trim();
    next.gist = null;
    changed.push("goal");
  }
  if (change.gist !== undefined && gistOf(change.gist) !== next.gist) {
    next.gist = gistOf(change.gist);
    // Beside a new goal or a new brief it is that change said to its person, not one of its own.
    if (!changed.includes("goal") && change.brief === undefined) changed.push("its summary");
  }
  if (change.checks !== undefined) {
    const checks = change.checks.map((check) => (typeof check === "string" ? check.trim() : check)).filter(Boolean);
    if (JSON.stringify(checks) !== JSON.stringify(mission.checks)) {
      next.checks = checks as string[];
      changed.push(checks.length === 0 ? "no checks" : `checks (${checks.length})`);
    }
  }
  if (change.review !== undefined) {
    const on = change.review !== false;
    const criteria = typeof change.review === "string" && change.review.trim() ? change.review.trim() : null;
    if (on !== mission.reviewOn || (typeof change.review === "string" && criteria !== mission.review)) {
      next.reviewOn = on;
      next.review = on ? (typeof change.review === "string" ? criteria : mission.review) : null;
      changed.push(on ? "the reviewer's criteria" : "no reviewer");
    }
  }
  if (change.workdir !== undefined) {
    const workdir = change.workdir?.trim() || deps.ownFolder;
    if (workdir !== mission.workdir) {
      next.workdir = workdir;
      if (workdir === deps.ownFolder) next.branch = null;
      changed.push(workdir === deps.ownFolder ? "its own folder" : `folder ${workdir}`);
    }
  }
  if (change.branch !== undefined && (change.branch?.trim() || null) !== next.branch) {
    next.branch = change.branch?.trim() || null;
    changed.push(next.branch ? `branch ${next.branch}` : "the default branch");
  }
  for (const key of LIMIT_KEYS) {
    const value = change.limits?.[key];
    if (value === undefined || value === mission.limits[key]) continue;
    // The bounds its setting keeps: a draft held 1000 hours where the settings refuse past 168.
    const why = missionLimitRefusal(key, value, `Its ${key} limit`);
    if (why) return { refused: why };
    next.limits[key] = value;
    changed.push(`its ${key} limit`);
  }
  if (change.after !== undefined && (change.after || null) !== mission.after) {
    const first = change.after ? deps.store.get(change.after) : null;
    const why = change.after ? afterRefusal(mission, change.after, (id) => deps.store.get(id)) : null;
    if (why) return { refused: why };
    next.after = first?.id ?? null;
    changed.push(first ? `it starts after ${first.title.trim() || shortId(first.id)}` : "it starts by itself");
  }
  if (change.brief !== undefined) {
    const why = briefRefusal(change.brief, Boolean(editor.byAgent));
    if (why) return { refused: why };
    changed.push("the brief");
  }
  if (changed.length === 0) return { refused: "Nothing in the draft changes." };
  if (editor.outside) next.untrusted = true;
  if (!next.title) next.title = titleFromGoal(next.goal);
  const request: StartRequest = {
    agentId: next.agentId,
    title: next.title,
    goal: next.goal,
    checks: next.checks,
    review: next.reviewOn ? (next.review ?? undefined) : false,
    ...(next.workdir !== deps.ownFolder ? { workdir: next.workdir } : {}),
    ...(next.branch ? { branch: next.branch } : {}),
    startedBy: next.startedBy,
    gatewayId: next.gatewayId,
    chatId: next.chatId,
    ...(editor.byAgent ? { byAgent: editor.byAgent } : {}),
  };
  // The day's count is the start's, and this draft is in it already.
  const refused = startRefusal(request, {
    exists: deps.exists,
    store: { get: (id) => deps.store.get(id), startedByAgentSince: () => 0, draftedByAppSince: () => 0 },
    now: deps.now,
    judges: deps.judges,
  });
  if (refused) return { refused };
  next.updatedAt = deps.now;
  return { mission: next, changed };
}
