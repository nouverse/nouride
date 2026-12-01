/**
 * The tidy of tags run by the daemon, once a week, after a night's pass.
 *
 * The tidy itself is `tidy.ts`, a person's to run from the Memory page; nothing ran it otherwise, and on a box where
 * nobody pressed it for seven weeks three merges by the rules waited, one of them over 192 conversations. This is the
 * run and nothing more: the same plan, the same checks on what the model proposes, one record a run, undone the same
 * way.
 *
 * What it applies is what the tidy's dialog would apply as it opens, with nobody ticking anything: the rules' changes
 * that fold what is certainly one word, and not a narrower tag folded into the broad one beside it (`UNSURE`), which
 * the dialog offers unticked because `home-assistant` is not `home`, and which a person may have declined for good.
 * Of the groups the pass's model proposes, by `[memory] tidy_tags_proposals`: `review` keeps every group for a person
 * to see first; `apply` folds them at once, but for a group of two much-used tags (`TidyChange.careful`), which is
 * more often two subjects than one and waits to be seen whatever the setting says. What waits of the model's is
 * shown on the Memory page until a person has looked.
 *
 * When. A week after the newest tidy, a person's or its own, and a week after it last looked: a vault with nothing to
 * tidy is not asked about every night, since each look is one call to the pass's model.
 */

import type { TagTidyKept } from "@/commons/daemon-state.ts";
import type { MemoryChange } from "./changes.ts";
import type { Suggestions } from "./tag-suggest.ts";
import type { TidyChange, TidyPlan, TidyRecord } from "./tidy.ts";

export const TIDY_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
/** Who a weekly run is recorded as, where a person's tidy has their name. */
export const WEEKLY_ACTOR = "the weekly tidy";
/** The subject its line in Recent changes is under, where a fact's is a person or `shared`. */
const TAGS_SUBJECT = "tags";
/** The one rule that is a judgement: a narrower tag into the broad one. Left to a person, as the dialog leaves it unticked. */
const UNSURE = "R5";
/** Tags named in that line before "and N more". */
const NAMED = 6;

type Ask = (prompt: { system: string; user: string }, maxTokens?: number) => Promise<string | null>;

export interface WeeklyDeps {
  plan(): TidyPlan;
  apply(ids: readonly string[], extra: readonly TidyChange[], actor: string, backup?: () => Promise<unknown>): Promise<TidyRecord | { refused: string }>;
  suggest(ask: Ask): Promise<Suggestions | { refused: string }>;
  last(): Promise<{ at: string } | null>;
  /** What maintenance job is running, if any: a tidy waits for the next night rather than for it. */
  busy(): string | null;
  /** The tags on any conversation now: a group that waits is kept only while a tag it would fold is still in use. */
  inUse(): ReadonlySet<string>;
  kept: { load(): TagTidyKept; save(kept: TagTidyKept): void };
  record(changes: readonly MemoryChange[]): void;
  now(): number;
}

export type WeeklyTidy =
  | { ran: false; why: "off" | "not due" | "busy" }
  | {
      ran: true;
      /** Changes applied and conversations rewritten; both 0 when there was nothing to tidy. */
      changes: number;
      episodes: number;
      /** What became of the model's groups: whether it was asked, and how many were folded and how many wait. */
      model: { asked: boolean; applied: number; waiting: number };
    };

/** A tidy change as it is kept between a weekly run and a person's look: the fields a merge needs, each checked. */
export function keptChange(raw: unknown): TidyChange | null {
  const change = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const from = Array.isArray(change.from) ? change.from.filter((tag): tag is string => typeof tag === "string") : [];
  if (typeof change.into !== "string" || from.length === 0) return null;
  return {
    id: `model:${change.into}`,
    kind: "merge",
    from,
    into: change.into,
    episodes: 0,
    why: "model",
    ...(typeof change.reason === "string" ? { reason: change.reason } : {}),
    ...(change.careful === true ? { careful: true as const } : {}),
  };
}

/** Whether a group that waits still has something to fold: one of its tags is on a conversation yet. */
export function stillToDo(change: Pick<TidyChange, "from">, inUse: ReadonlySet<string>): boolean {
  return change.from.some((tag) => inUse.has(tag));
}

/** One line of what a run did, for a person: what was folded into what, and how many conversations it touched. */
export function tidyLine(record: Pick<TidyRecord, "changes" | "episodes">): string {
  const merges = record.changes.filter((change) => change.kind === "merge" && change.into).map((change) => `${change.from.join(", ")} into ${change.into}`);
  const off = record.changes.filter((change) => change.kind !== "merge").flatMap((change) => change.from);
  const named = (list: readonly string[]) => (list.length > NAMED ? `${list.slice(0, NAMED).join("; ")}; and ${list.length - NAMED} more` : list.join("; "));
  const conversations = Object.keys(record.episodes).length;
  return [
    ...(merges.length ? [`Tags folded: ${named(merges)}.`] : []),
    ...(off.length ? [`Taken off where a conversation had too many: ${named([...new Set(off)])}.`] : []),
    `${conversations} conversation${conversations === 1 ? "" : "s"} changed.`,
  ].join(" ");
}

export async function tidyWeekly(deps: WeeklyDeps, options: { on: boolean; proposals: "apply" | "review"; ask?: Ask; backup?: () => Promise<unknown> }): Promise<WeeklyTidy> {
  if (!options.on) return { ran: false, why: "off" };
  const kept = deps.kept.load();
  const last = Date.parse((await deps.last())?.at ?? "");
  const since = Math.max(kept.lookedAt ?? 0, Number.isFinite(last) ? last : 0);
  const now = deps.now();
  if (now - since < TIDY_EVERY_MS) return { ran: false, why: "not due" };
  // Before the model is asked: a call spent on a tidy that is then refused would be spent again tomorrow.
  if (deps.busy()) return { ran: false, why: "busy" };

  const plan = deps.plan();
  const sure = plan.changes.filter((change) => change.why !== UNSURE);
  // Two tags at the least: with fewer there is nothing one could be folded into.
  const answer = options.ask && plan.tags >= 2 ? await deps.suggest(options.ask) : null;
  const proposed = answer && !("refused" in answer) ? answer.changes : null;
  const atOnce = options.proposals === "apply" ? (proposed ?? []).filter((change) => !change.careful) : [];
  const waiting = proposed ? proposed.filter((change) => !atOnce.includes(change)) : null;

  let applied: TidyRecord | null = null;
  if (sure.length + atOnce.length > 0) {
    const result = await deps.apply(sure.map((change) => change.id), atOnce, WEEKLY_ACTOR, options.backup);
    if ("refused" in result) {
      // Another job took the turn in between: not looked at yet, so the next night tries again.
      if (/is running/.test(result.refused)) return { ran: false, why: "busy" };
    } else applied = result;
  }

  // Where the model was not asked or did not answer, what waited before still waits. Read after the tidy: a group
  // whose tags the rules have just folded has nothing left to do, and would wait for a person with nothing to apply.
  const used = deps.inUse();
  const held = (waiting ?? (kept.waiting?.changes ?? []).map(keptChange).filter((change): change is TidyChange => change !== null)).filter((change) => stillToDo(change, used));
  deps.kept.save({ lookedAt: now, ...(held.length ? { waiting: { at: waiting ? now : (kept.waiting?.at ?? now), changes: held } } : {}) });
  if (applied) deps.record([{ at: now, subject: TAGS_SUBJECT, change: "merged", text: tidyLine(applied), cause: "tidy" }]);
  return {
    ran: true,
    changes: applied?.changes.length ?? 0,
    episodes: applied ? Object.keys(applied.episodes).length : 0,
    model: { asked: proposed !== null, applied: applied ? atOnce.filter((change) => applied!.changes.some((done) => done.id === change.id)).length : 0, waiting: held.length },
  };
}
