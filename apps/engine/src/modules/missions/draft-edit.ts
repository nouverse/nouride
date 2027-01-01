/**
 * Acting on a draft (0.8.11, `drafts.ts` decides): its folder and brief written and its notice sent when it is drafted,
 * and again — saying what changed — when the agent changes it from its chat or a person does on the dashboard; and that
 * notice settled as it starts.
 */

import { createLogger } from "@nouride/shared";
import { buttonsFor } from "./actions.ts";
import { briefOf, sendBrief } from "./brief-sent.ts";
import { aboutIt, draftCard, draftChangedCard, pressedCard } from "./cards.ts";
import { briefWithInputs } from "./inputs.ts";
import { heldBack } from "./decide.ts";
import type { MissionsDeps } from "./deps.ts";
import { changedDraft, draftChangedLine, draftNotice, isDraft, ownLimits, type DraftChange, type DraftEditor } from "./drafts.ts";
import type { Missions } from "./missions.ts";
import { called } from "./notices.ts";
import { draftAnswered, pageOpens, saidIn } from "./telling.ts";
import type { Mission } from "./types.ts";
import { ownFolderOf } from "./worktree.ts";

const log = createLogger("missions");

/** What a draft's notice goes out with: nothing of it for one just made, but the brief it was given. */
interface Announced {
  brief?: string | undefined;
  /** What changed, in words. None: the draft is new. */
  changed?: readonly string[];
  /** Its agent wrote the brief anew. */
  rewritten?: boolean;
  /** What it is about is told anew: a chat that cannot rewrite its card hears it with the change. */
  retold?: boolean;
}

const namesOf = (deps: MissionsDeps) => (agentId: string): string => deps.agents.nameOf?.(agentId) ?? agentId;

/** What the dispatcher would hold a mission back for were it started now, in the queue notice's words, or null. */
export function behindNow(deps: MissionsDeps, mission: Mission): string | null {
  return heldBack(mission, deps.store.open(), deps.settings(), (id) => deps.store.get(id), namesOf(deps));
}

/**
 * The draft's folder made and its brief written, then its notice sent, with Start it and Drop it. A card without them
 * was taken for a draft that cannot be started; the dashboard's own chat has them on the page its card opens beside it.
 * Where the page opens from the chat, its brief is read there. Where it does not, the brief goes under the notice as a
 * file: when an agent makes the draft or an automation's run does (its goal may name a brief, and nobody typed it just
 * now), and again when its agent writes the brief anew (`rewritten`). A person's own draft, or their change to a brief,
 * is not sent back to them. Resolves to why the brief could not be written — the notice then says it has none — or null.
 */
export async function announceDraft(deps: MissionsDeps, mission: Mission, { brief, changed = [], rewritten = false, retold = false }: Announced = {}): Promise<string | null> {
  let failed: string | null = null;
  let has = false;
  try {
    // Its own `BRIEF.md`, or a file its goal names: either is what the person is sent.
    has = (await deps.draftFolder?.(mission, brief)) === true || briefOf(deps, mission) !== null;
  } catch (err) {
    failed = err instanceof Error ? err.message : String(err);
    log.warn("a draft's folder or brief could not be written", { mission: mission.id, error: failed });
  }
  // Started or dropped while its folder was made: a notice of it now would ask for what has been said.
  const now = deps.store.get(mission.id);
  if (!now || !isDraft(now)) return failed;
  // Said, so a start is known to be a place in the queue.
  const behind = behindNow(deps, mission);
  const onPage = pageOpens(deps, mission);
  const card = draftCard(mission, namesOf(deps), changed);
  const buttons = draftAnswered(deps, mission) === "page" ? [] : buttonsFor(mission);
  const whole = saidIn(deps, mission, { typed: draftNotice(mission, namesOf(deps), has, changed, behind, ownLimits(mission, deps.settings())), card }, buttons);
  // Its one notice: sent when it is made, rewritten where it stands when it changes (`draft-notices.ts`). A daemon
  // with no such chat (a test bench) says it as any notice.
  if (deps.tellDraft) await deps.tellDraft(mission, whole, changed.length > 0 ? saidIn(deps, mission, { typed: draftChangedLine(mission, changed), card: draftChangedCard(card, retold) }, buttons) : null);
  else await deps.tell(mission, whole.text, whole);
  if (has && !onPage && ((changed.length === 0 && (mission.byAgent !== null || mission.jobId !== null)) || rewritten)) await sendBrief(deps, mission);
  return failed;
}

/** Its start, on its notice as a draft in place of the buttons: by whom. What it works on is in the notice that it started (`begin.ts`). */
export async function draftStarted(deps: MissionsDeps, mission: Mission, by: string, on?: string): Promise<void> {
  const card = { mark: "working" as const, ...pressedCard(mission, "▶", `Started by ${by}`) };
  await deps.draftOver?.(mission, saidIn(deps, mission, { typed: `${called(mission)}: started by ${by}.`, card }), { ...(on ? { on } : {}), alone: false });
}

export type DraftEdited = { mission: Mission; changed: string[]; briefFailed: string | null } | { refused: string };

/** A change to a draft, checked as a start is, saved and said in its chat again. A started mission's stays its own. */
export async function editDraft(missions: Missions, deps: MissionsDeps, id: string, change: DraftChange, editor: DraftEditor): Promise<DraftEdited> {
  const mission = missions.find(id);
  if (!mission) return { refused: `No mission ${id}.` };
  const ownFolder = ownFolderOf(deps.agents.privateDir(mission.agentId), mission.id);
  const result = changedDraft(mission, change, editor, { exists: deps.agents.exists, store: deps.store, now: missions.now(), ownFolder, judges: deps });
  if ("refused" in result) return result;
  const next = result.mission;
  if (next.branch && next.workdir !== ownFolder && (next.branch !== mission.branch || next.workdir !== mission.workdir)) {
    const refused = await missions.branchRefusal({ agentId: next.agentId, workdir: next.workdir, branch: next.branch });
    if (refused) return { refused };
  }
  // Started or dropped while git answered: the change is not saved over what happened.
  const now = deps.store.get(mission.id);
  if (!now || now.updatedAt !== mission.updatedAt) return { refused: `Mission ${id} changed meanwhile. Look at it again.` };
  deps.store.save(next);
  deps.changed?.(next);
  log.info("a draft changed", { mission: next.id, by: editor.byAgent ?? "a person", changed: result.changed });
  // A brief written anew keeps the files it was given named under it (`inputs.ts`).
  const given = deps.inputsOf?.(next) ?? [];
  // With none left too: the brief as it was typed may still name the one taken away.
  const brief = change.brief !== undefined ? briefWithInputs(change.brief, given) : undefined;
  const briefFailed = await announceDraft(deps, next, { brief, changed: result.changed, rewritten: change.brief !== undefined && editor.byAgent !== undefined, retold: aboutIt(next) !== aboutIt(mission) });
  return { mission: next, changed: result.changed, briefFailed };
}
