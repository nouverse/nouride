/**
 * The two decisions a human makes about a draft: keep it, which writes the skill, or discard it.
 *
 * **Nothing else writes a skill.** `approveDraft` is reached from a person (a slash command, a dashboard button, the
 * CLI) or, where learning is automatic, from the pass itself through this same function: one writer, so the rule on a
 * skill a person wrote, the provenance, the reload and the audit row are one set and not two.
 */

import { createLogger } from "@nouride/shared";
import { VALID_SKILL_NAME, archivePoolSkill, updateExistingSkill, writeNewSkill, type AgentRegistry } from "@nouride/persona";
import type { AuditPort } from "@/commons/audit.store.ts";
import { changedSince, skillTexts } from "./basis.ts";
import { applyEdits } from "./draft-fields.ts";
import type { DraftsPort } from "./drafts.store.ts";
import { installedFields } from "./install.ts";
import { readPool, writeRefusal } from "./pool.ts";
import type { DraftEdits, SkillDraft } from "./types.ts";

const log = createLogger("reflection");

export interface DecisionDeps {
  drafts: DraftsPort;
  agentsDir: string;
  builtinSkillsDir?: string;
  registry: Pick<AgentRegistry, "reloadAll">;
  audit?: AuditPort;
  /** A skill was changed by an approved draft: its reads are counted from here. */
  skillChanged?: (path: string) => void;
  /** The draft's messages in a chat that carry its buttons: rewritten once it is decided, wherever that was. */
  cards?: { decided(draft: SkillDraft, how: "approved" | "denied"): void };
  now: () => number;
}

export type ApprovalOutcome =
  | { ok: true; draft: SkillDraft; path: string; /** Why the agents could not be loaded again after it, where they could not: nobody has the skill yet. */ notLoaded?: string }
  | { ok: false; error: string; /** Set where a page has more to say than that nothing was kept. */ why?: "changed-since" | "being-decided" };

/**
 * The drafts whose approval is under way. It reads the status, then waits for the disk and a reload before it marks the
 * row, and a discard or a newer draft in between answered that the draft was gone while the skill was written all the same.
 */
const deciding = new Set<string>();

export const beingDecided = (id: string): boolean => deciding.has(id);

/** A waiting draft a newer one may take the place of: none while it is being approved. */
export const undecided = (draft: SkillDraft | null): SkillDraft | null => (draft && !deciding.has(draft.id) ? draft : null);

export type DiscardOutcome = { ok: true } | { ok: false; error: string; why?: "being-decided" };

const BEING_DECIDED = { ok: false, error: "is being decided right now", why: "being-decided" } as const;

/** One approval or discard of a draft at a time: the second is told so. */
export async function approveDraft(deps: DecisionDeps, id: string, by: string, edits?: DraftEdits): Promise<ApprovalOutcome> {
  if (deciding.has(id)) return { ...BEING_DECIDED, error: `the draft ${BEING_DECIDED.error}` };
  deciding.add(id);
  try {
    return await writeDraft(deps, id, by, edits);
  } finally {
    deciding.delete(id);
  }
}

/**
 * Approve: write the skill into the pool and reload every pack.
 *
 * Exactly what `skill_write` does without `why`, through the same writer. A new skill is on for the agent that learned it
 * (`agents:`), an update reaches whoever has it, and a merge or an archive moves the retired skills to `.archive/`.
 *
 * The row is marked approved only after the write succeeded. A draft marked approved beside a pool that does not
 * have the skill is the one state nobody could diagnose from either surface.
 *
 * And once it has, whatever the reload does: the skill is in the pool, so the draft is decided. Marked only after a
 * reload that worked, a failed one left the draft waiting beside its own skill, and a second approval was refused
 * for the skill being there. Only a deny cleared it, and the skill stayed. That the agents were not loaded again is
 * said with the approval (`notLoaded`): the prompts are stale, and somebody has to know to put it right.
 */
async function writeDraft(deps: DecisionDeps, id: string, by: string, edits?: DraftEdits): Promise<ApprovalOutcome> {
  const draft = deps.drafts.get(id);
  if (!draft) return { ok: false, error: `no draft "${id}"` };
  if (draft.status !== "pending") {
    return { ok: false, error: `draft "${draft.name}" was already ${draft.status}` };
  }

  const fields = applyEdits(draft, edits ?? {});
  if (!VALID_SKILL_NAME.test(fields.name)) {
    return { ok: false, error: `"${fields.name}" is not a valid skill name` };
  }

  /**
   * A skill a person wrote is not the loop's to rewrite, checked again here.
   *
   * The triage step already refuses to name one, so reaching this is either a draft raised before
   * somebody replaced an agent's skill with their own, or a client calling the route directly.
   * Both are exactly why the check is repeated at the write: the first gate is advice to a model
   * and this one is the rule.
   */
  // A create is checked too: a new skill under a built-in's name would shadow it. See `writeRefusal`.
  const refusal = await writeRefusal(deps.agentsDir, deps.builtinSkillsDir, draft.target ?? fields.name, !draft.target);
  if (refusal) return { ok: false, error: refusal };

  // A body the person sends is one they wrote over the skill as the Skills page shows it now; the draft's own is not.
  if (draft.basedOn && edits?.body === undefined) {
    const changed = changedSince(draft.basedOn, await skillTexts(await readPool(deps.agentsDir, deps.builtinSkillsDir)));
    if (changed) {
      return {
        ok: false,
        error: `"${changed}" was changed after this draft was made, and approving it would take those changes out. Open the draft on the Skills page, which shows them: edit it there and approve, or discard it.`,
        why: "changed-since",
      };
    }
  }

  const today = new Date(deps.now()).toISOString().slice(0, 10);
  const document = {
    name: fields.name,
    description: fields.description,
    ...(fields.requires ? { requires: fields.requires } : {}),
    ...(fields.needsTools ? { needsTools: fields.needsTools } : {}),
    body: fields.body,
    author: draft.agentId,
    verifiedBy: by,
    ...installedFields(draft),
    ...(draft.files.length > 0 ? { files: draft.files } : {}),
    ...(draft.removeFiles.length > 0 ? { removeFiles: draft.removeFiles } : {}),
  };

  /**
   * Two verbs, one gate.
   *
   * `updateExistingSkill` overwrites and keeps the original `author` and `created`; `writeNewSkill`
   * refuses to overwrite. Which one runs is decided by the draft, not by whether a file happens to
   * be there — an update whose target was deleted while the draft waited must fail loudly rather
   * than quietly becoming a create.
   */
  // A proposal to archive a skill retires the skill it names, and writes nothing.
  const archiveOnly = draft.retire.includes(draft.name);
  const written = archiveOnly
    ? { ok: true as const, path: "" }
    : draft.target
    ? await updateExistingSkill(deps.agentsDir, { ...document, updated: today })
    : await writeNewSkill(deps.agentsDir, {
        ...document,
        created: today,
        // On for the agent whose work it came from; another turns it on in its `skills.toml`. An installed skill was
        // asked for by name, for whoever wants it.
        ...(draft.triggerKind !== "external_install" ? { agents: draft.agentId } : {}),
      });
  if (!written.ok) return { ok: false, error: written.error };
  // After the write: a merge's others are archived only once the skill that holds them is on disk.
  const archived: string[] = [];
  const archivedTo: string[] = [];
  for (const name of draft.retire) {
    const moved = await archivePoolSkill(deps.agentsDir, name);
    if (moved.ok) {
      archived.push(name);
      archivedTo.push(moved.path);
    } else log.warn("an approved draft could not archive a skill", { draft: id, skill: name, error: moved.error });
  }

  let notLoaded: string | undefined;
  try {
    await deps.registry.reloadAll();
  } catch (err) {
    notLoaded = String(err);
    log.warn("a draft's skill was written, and the agents could not be loaded again", { draft: id, skill: fields.name, path: written.path, error: notLoaded });
  }

  deps.drafts.markApproved(id, by, written.path || archivedTo[0] || "");
  deps.cards?.decided(draft, "approved");
  if (draft.target && written.path) deps.skillChanged?.(written.path);
  deps.audit?.record({
    action: draft.target ? "skill_draft_updated" : "skill_draft_approved",
    agentId: draft.agentId,
    actor: by,
    details: {
      draft: id,
      skill: fields.name,
      path: written.path,
      ...(draft.target ? { updated: draft.target } : {}),
      ...(draft.files.length > 0 ? { files: draft.files.map((file) => file.path) } : {}),
      // What left the pool — the audit row of an archive otherwise names a skill and an empty path.
      ...(archived.length > 0 ? { archived } : {}),
      ...(notLoaded ? { agents_not_loaded: notLoaded } : {}),
    },
  });
  log.info(archiveOnly ? "skill archived" : draft.target ? "skill improved" : "skill draft approved", {
    draft: id,
    skill: fields.name,
    actor: by,
    ...(archived.length > 0 ? { archived } : {}),
  });

  return { ok: true, draft: deps.drafts.get(id)!, path: written.path, ...(notLoaded ? { notLoaded } : {}) };
}

/** Discard: the row goes, transcript and all. */
export function denyDraft(deps: Pick<DecisionDeps, "drafts" | "audit" | "cards">, id: string, by: string): DiscardOutcome {
  if (deciding.has(id)) return BEING_DECIDED;
  const draft = deps.drafts.get(id);
  if (!draft || draft.status !== "pending") return { ok: false, error: "was already decided" };

  deps.drafts.deny(id);
  deps.cards?.decided(draft, "denied");
  deps.audit?.record({
    action: "skill_draft_denied",
    agentId: draft.agentId,
    actor: by,
    details: { draft: id, skill: draft.name },
  });
  log.info("skill draft discarded", { draft: id, skill: draft.name, actor: by });
  return { ok: true };
}
