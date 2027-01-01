/**
 * Skill learning's surface: what the agents and the weekly review have proposed, and `[skills.learning]`.
 *
 * The pool routes next door answer "what exists and who has it". These answer the two questions that
 * only exist once agents can propose — **what is being suggested, where did it come from, and do I
 * want it?**, and **how much should run without me?** Both live here because they are one screen: the
 * only way to know whether the mode is right is to look at the queue it produced, and a setting on a
 * different page from its effect is a setting nobody revisits.
 *
 * The origin transcript is served with the draft rather than behind a second request, because
 * approving a procedure you cannot trace back to the turn that produced it is approving a model's
 * word for it.
 *
 * Registered *before* `registerSkillRoutes`. `/skills/drafts`, `/skills/learning`, `/skills/review` and
 * `/skills/:name/source` do not collide today — the last one's second segment is a name and its third
 * the literal `source` — but specific-before-generic is the rule this directory keeps rather than an
 * accident of position.
 */

import type { LearningEvent, LearningSeen, LearningSettings, SkillDraft } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import type { SkillDraft as StoredDraft } from "@/modules/reflection/types.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { LONG_REQUEST_SECONDS } from "./memory.ts";
import type { LearningField } from "@/modules/config/settings/learning.ts";
import { NO_SETTINGS, notSaved } from "../plain.ts";

/** Each setting a save of skill learning can be refused for, as the Skills page names it. */
const LEARNING_FIELDS: Record<LearningField, string> = {
  mode: "what an agent may do with what it learns",
  model: "the model for the pass",
  notifyChat: "whether new drafts are announced",
};

/** The audit rows that say what learning did, and what each is to a person (`LearningEvent.kind`). */
const LEARNING_ACTIONS = {
  skill_pass_nothing: "nothing",
  skill_candidate_held: "held",
  skill_draft_refused: "refused",
  skill_draft_created: "drafted",
  skill_draft_approved: "written",
  skill_draft_updated: "improved",
} as const satisfies Record<string, LearningEvent["kind"]>;

/** How many of them the page is given: what happened lately, not a history. */
const LEARNING_RECENT = 12;
/** How many of its rows are read to find them: the same thing done again is one line, so twelve lines can be many rows. */
const LEARNING_ROWS = 240;

/** The draft as a client sees it. Same fields, minus nothing — there is nothing secret in a draft. */
function toJson(draft: StoredDraft): SkillDraft {
  return {
    id: draft.id,
    createdAt: draft.createdAt,
    agentId: draft.agentId,
    gatewayId: draft.gatewayId,
    chatId: draft.chatId,
    triggerKind: draft.triggerKind,
    triggerReason: draft.triggerReason,
    name: draft.name,
    description: draft.description,
    requires: draft.requires,
    needsTools: draft.needsTools,
    body: draft.body,
    target: draft.target,
    files: draft.files,
    removeFiles: draft.removeFiles,
    // The earlier lessons this draft absorbed: the dashboard and the CLI read it, and until 0.7.27 it was never sent.
    carries: draft.carries,
    retire: draft.retire,
    model: draft.model,
    status: draft.status,
    decidedAt: draft.decidedAt,
    decidedBy: draft.decidedBy,
    publishedPath: draft.publishedPath,
  };
}

/**
 * The same thing learning did, by the same agent about the same skill, said once with how often: the newest stands
 * for the rest, wherever in the list the others were. A look that found nothing is the same only where its reason is:
 * that reason is all it says. Newest first, as given.
 */
function sameOnce(events: readonly LearningEvent[]): LearningEvent[] {
  const first = new Map<string, LearningEvent & { times: number }>();
  for (const event of events) {
    const key = JSON.stringify([event.agentId, event.kind, event.skill, event.kind === "nothing" ? event.why : ""]);
    const seen = first.get(key);
    if (seen) seen.times += 1;
    else first.set(key, { ...event, times: 1 });
  }
  return [...first.values()].map(({ times, ...event }) => (times > 1 ? { ...event, times } : event));
}

export function registerDraftRoutes(control: ControlApp, deps: ControlDeps): void {
  /**
   * The queue, and what has recently been decided beside it.
   *
   * Both in one response because they are one screen: a decision made two minutes ago is the context
   * for the drafts still waiting, and a second request for it would show an empty history on the
   * first paint of every page load.
   */
  control.get("/skills/drafts", (c) => {
    if (!deps.reflection) return c.json({ enabled: false, pending: [], recent: [] } satisfies { enabled: boolean; pending: SkillDraft[]; recent: SkillDraft[] });

    return c.json({
      enabled: true,
      // Every one that waits, however many were decided since it was written.
      pending: deps.reflection.pending().map(toJson),
      // Decided rows only — the pending ones are already above, and repeating them would double
      // every row in a table that is meant to be read at a glance.
      recent: deps.reflection.recent(50).filter((draft) => draft.status !== "pending").map(toJson),
    } satisfies { enabled: boolean; pending: SkillDraft[]; recent: SkillDraft[] });
  });

  /**
   * Skill learning's settings (`[skills.learning]`), and whether this daemon can change them at all.
   *
   * `editable` is false when there is no `SettingsService` — a daemon on built-in defaults has no
   * file to write, and a control that silently fails is worse than one visibly disabled. Same shape
   * as `/access` and `/group-context`.
   */
  control.get("/skills/learning", (c) => {
    const learning = deps.ctx.config.skills.learning;
    return c.json({
      mode: learning.mode,
      model: learning.model,
      notifyChat: learning.notifyChat,
      /** The last weekly review, and what it proposed — null before the first. */
      lastReview: deps.reflection?.library.last() ?? null,
      editable: Boolean(deps.settings),
      /** Pending right now, so the form can say what the current setting has actually produced. */
      pending: deps.reflection?.pending().length ?? 0,
    } satisfies LearningSettings);
  });

  /**
   * What learning holds and what it did lately: the answer to "why was nothing learned".
   *
   * Until this, a pass that looked and wrote nothing left one line in the log, and a kind of work held until it came
   * back was a row nobody could see. On a live box 44 of 45 new kinds of work were held over fifteen days, and what the
   * page showed for it was an empty queue.
   *
   * A draft that was approved is one event, not two: its "drafted" row is left out once the same draft was written.
   * And the same thing done again is one line with how often, the newest shown: one kind of work held seven times in
   * an afternoon was seven of the twelve lines, and pushed everything else off the page.
   */
  control.get("/skills/learning/seen", (c) => {
    const rows = deps.audit.ofActions(Object.keys(LEARNING_ACTIONS) as (keyof typeof LEARNING_ACTIONS)[], LEARNING_ROWS);
    const decided = new Set(rows.filter((row) => row.action !== "skill_draft_created").map((row) => row.details?.draft).filter(Boolean));
    const text = (value: unknown): string => (typeof value === "string" ? value : "");
    const each = rows
      .filter((row) => !(row.action === "skill_draft_created" && decided.has(row.details?.draft)))
      .map((row) => ({
        at: row.timestamp,
        agentId: row.agentId ?? null,
        kind: LEARNING_ACTIONS[row.action],
        skill: text(row.details?.skill) || null,
        why: text(row.details?.why) || text(row.details?.reason) || text(row.details?.description),
      }));
    const recent = sameOnce(each).slice(0, LEARNING_RECENT);
    const seen = (deps.reflection?.candidates() ?? []).map((held) => ({
      name: held.name,
      description: held.description,
      why: held.why,
      agentId: held.agentId,
      firstSeenAt: held.firstSeenAt,
      lastSeenAt: held.lastSeenAt,
      sightings: held.sightings,
      canWrite: held.kept,
      writtenNext: held.next,
    }));
    return c.json({ seen, recent } satisfies LearningSeen);
  });

  /**
   * Write a held kind of work as a skill now, without waiting for it to come back. Operator: it costs the agent's
   * model a call and puts a draft in the queue, as the pass itself does. Long: the writing call is a model's.
   */
  control.post("/skills/learning/seen/:name/write", async (c) => {
    if (!deps.reflection) return c.json({ error: "self-improvement is not wired" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    c.env?.keepOpen?.(LONG_REQUEST_SECONDS);
    const outcome = await deps.reflection.writeCandidate(c.req.param("name"), principal.actor);
    if (!outcome.ok) {
      // The agent's or the daemon's own reason is the error, read under Details; what happened is said here.
      const plain =
        outcome.why === "not_held"
          ? "That kind of work is not held any more."
          : outcome.why === "gone"
            ? "The conversation it was seen in is gone, so there is nothing to write it from. It is written when the work comes back."
            : "The agent looked at that conversation again and no skill was kept from it.";
      return c.json({ error: outcome.error, plain }, outcome.why === "not_held" ? 404 : 409);
    }
    return c.json({ ok: true, draft: toJson(outcome.draft) } satisfies { ok: true; draft: SkillDraft });
  });

  /** Not a skill: the held kind of work is forgotten. Seen again, it is held again. */
  control.delete("/skills/learning/seen/:name", (c) => {
    if (!deps.reflection) return c.json({ error: "self-improvement is not wired" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    if (!deps.reflection.forgetCandidate(c.req.param("name"), principal.actor)) return c.json({ error: "no such kind of work is held" }, 404);
    return c.json({ ok: true } satisfies { ok: true });
  });

  /**
   * What learning would do with a conversation, with nothing kept: for measuring a change to the pass on recorded
   * conversations (`ReflectionEngine.tryOut`). Admin: it spends the agent's model on text the caller supplies.
   */
  control.post("/skills/learning/try", async (c) => {
    if (!deps.reflection) return c.json({ error: "self-improvement is not wired" }, 501);
    if (!atLeast(c.get("principal"), "admin")) return c.json({ error: "admin only" }, 403);
    const body = (await jsonBody(c)) ?? {};
    const said = (key: string): string => (typeof body[key] === "string" ? body[key] : "");
    if (!said("agent") || !said("transcript").trim()) return c.json({ error: "agent and transcript are required" }, 400);
    c.env?.keepOpen?.(LONG_REQUEST_SECONDS);
    const out = await deps.reflection.tryOut({ agentId: said("agent"), transcript: said("transcript"), reason: said("reason"), model: said("model"), triageModel: said("triageModel"), decideOnly: body.decideOnly === true });
    return "error" in out ? c.json(out, 400) : c.json(out);
  });

  /**
   * Change them. Operator, and **live** — the next turn is judged under the new settings.
   *
   * Operator rather than admin, unlike `/access/mode`: nothing here decides what an agent may *do*.
   */
  control.post("/skills/learning", async (c) => {
    if (!deps.settings) return c.json({ error: "config editing is not available", plain: NO_SETTINGS }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const result = await deps.settings.setSkillLearning({ patch: body, actor: principal.actor });
    if (!result.ok) return c.json({ error: result.error, plain: notSaved(result.field && LEARNING_FIELDS[result.field]) }, 400);

    return c.json({ ok: true, ...deps.ctx.config.skills.learning } satisfies { ok: true });
  });

  /** The weekly review of the library, now. Operator: it only proposes — every proposal waits as a draft. */
  control.post("/skills/review", async (c) => {
    if (!deps.reflection) return c.json({ error: "skill learning is not wired" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    c.env?.keepOpen?.(LONG_REQUEST_SECONDS);
    const outcome = await deps.reflection.library.run();
    if ("refused" in outcome) {
      const plain =
        outcome.why === "running"
          ? "A review is already running. Wait for it to finish."
          : outcome.why === "spend"
            ? "Today's spending limit for AI use is reached, so the review did not run. It can run tomorrow."
            : "Reviewing skills is not running on this server.";
      return c.json({ error: outcome.refused, plain }, 409);
    }
    return c.json(outcome satisfies NonNullable<LearningSettings["lastReview"]>["report"]);
  });

  /** One draft, with the scrubbed transcript the synthesis pass actually read. */
  control.get("/skills/drafts/:id", (c) => {
    if (!deps.reflection) return c.json({ error: "self-improvement is not wired" }, 501);

    const draft = deps.reflection.get(c.req.param("id"));
    if (!draft) return c.json({ error: "no such draft" }, 404);
    return c.json({ ...toJson(draft), transcript: draft.transcript } satisfies SkillDraft & { transcript: string | null });
  });

  /**
   * Approve and deploy. Optional edits are applied first, so one click can be "fix this and keep it" — the Workshop's
   * editor: fix the description, tighten the procedure, drop the `requires` line the pass got wrong (`requires` names
   * binaries that run locally, and a transcript full of `ssh` commands leads a model to declare the remote's tooling).
   * There is no saving an edit without deciding: nothing ever called the route that did, and it was removed in 0.7.11.
   *
   * The audit record is written by the engine, not here: approving from Telegram and approving from
   * the dashboard have to leave the same row, and two call sites recording it is how they stop.
   */
  control.post("/skills/drafts/:id/approve", async (c) => {
    if (!deps.reflection) return c.json({ error: "self-improvement is not wired" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const result = await deps.reflection.approve(c.req.param("id"), principal.actor, readEdits(body));
    if (!result.ok) {
      const plain =
        result.why === "changed-since"
          ? "It was not kept: the skill was changed after this draft was made, and keeping it would take those changes out. Open the draft to see them, edit it and keep it, or delete it."
          : result.why === "being-decided"
            ? "This draft is being decided right now. Look again in a moment."
            : "The skill was not kept. Check its name and what you changed, and try again.";
      return c.json({ error: result.error, plain }, 400);
    }

    // Kept, and the agents not loaded again: said with the answer, the command line's words with the reason in them,
    // and the page's. The page's are a chat's too (`NOT_LOADED_AFTER_APPROVAL`), held to these by the route's test.
    const stale = result.notLoaded
      ? {
          warning: `kept, but the agents could not be loaded again: ${result.notLoaded}`,
          plain: "It is kept, but the agents could not be loaded again, so none of them has it yet. The log says why; once that is put right, restart Nouride.",
        }
      : {};
    return c.json({ ok: true, skill: result.draft.name, path: result.path, ...stale } satisfies { ok: true; skill: string; path: string; warning?: string; plain?: string });
  });

  /** Discard. The row and its transcript are deleted, leaving nothing of the draft behind. */
  control.post("/skills/drafts/:id/deny", (c) => {
    if (!deps.reflection) return c.json({ error: "self-improvement is not wired" }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);

    const gone = deps.reflection.deny(c.req.param("id"), principal.actor);
    // Words of its own: it is being approved right now, and is there to look at again.
    if (!gone.ok && gone.why) return c.json({ error: `the draft ${gone.error}`, plain: "This draft is being decided right now. Look again in a moment." }, 409);
    if (!gone.ok) return c.json({ error: "no such draft, or it has already been decided" }, 404);
    return c.json({ ok: true } satisfies { ok: true });
  });
}

/**
 * Only the four fields a human may change, and only when they are strings.
 *
 * An absent field keeps what the model wrote — which is why this cannot be a spread of the body: a
 * client sending `{"name": null}` would otherwise erase a name, and the failure would surface as an
 * invalid skill name at write time rather than as a rejected request.
 */
function readEdits(body: Record<string, unknown>): {
  name?: string;
  description?: string;
  requires?: string;
  needsTools?: string;
  body?: string;
} {
  const pick = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
  const name = pick(body.name);
  const description = pick(body.description);
  const requires = pick(body.requires);
  const needsTools = pick(body.needsTools);
  const text = pick(body.body);

  return {
    ...(name === undefined ? {} : { name }),
    ...(description === undefined ? {} : { description }),
    ...(requires === undefined ? {} : { requires }),
    ...(needsTools === undefined ? {} : { needsTools }),
    ...(text === undefined ? {} : { body: text }),
  };
}
