/**
 * The automation's page while it is edited: the draft a person is changing, apart from the automation as the server
 * last sent it. Nothing is saved as it is typed; the page shows the draft, and a bar offers to save it or put it back.
 *
 * The draft is kept in this browser as it changes (`lib/kept-draft.ts`), so a page left with it unsaved opens on it
 * again: "Automations" pressed with six steps drawn left an empty page behind. A kept draft of an automation that was
 * changed since is not put over it: the page shows it as it is saved, and offers the older changes beside it.
 *
 * There is a draft only once something was changed. Until then the page shows what the server sends, so an
 * automation a run is moving through, or one an agent's change was just accepted into, is followed as it is polled.
 * Once there is a draft, what was changed in it is held still against the polls until it is saved or discarded, and
 * the rest goes on following them (`carried`): a save sends only what the person changed. A part that both changed is
 * the person's too, and the bar that saves says that the other change goes with it.
 *
 * Every change goes through the list's own operations (`lib/steps.ts`), which keep each path pointing forward; the
 * paths a move or a delete put back to their default are kept here, for the card to say.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import type { StepExit } from "@nouride/wire";
import { useUnsaved } from "@/commons/lib/unsaved";
import { carried, changed, differing, settled, type Draft } from "../lib/draft";
import { baseOf, restored, type KeptDraft } from "../lib/kept-draft";
import { addOnLine, addToLane, choosePath, copyOnLine, goOnDown, moveOnLine, pathsOf, removeDrawn, setLaneEnd, type Choice, type LaneEnds, type PathExit } from "../lib/paths";
import { asKind, replaceStep, resetsBetween, setExit, type Changed, type ExitName, type ExitReset, type Step, type StepKind, type StepPick } from "../lib/steps";
import { keep, keptOf, type Keeping } from "./use-kept-drafts";

/** The step a change made, by its id: what is opened to be written. */
const madeIn = (now: readonly Step[], was: readonly Step[]): string | undefined => now.find((step) => !was.some((old) => old.id === step.id))?.id;

/** A changed list with the paths the change put back to their default, for the card to say. */
const told = (was: readonly Step[], now: Step[]): Changed => ({ steps: now, reset: resetsBetween(was, now) });

/** What is open beside the canvas when it is not a step: how it starts, where its results go, whose it is. No step's id begins so. */
export const OPEN_START = "@start";
export const OPEN_RESULTS = "@results";
export const OPEN_OWNER = "@owner";

interface State {
  draft: Draft | null;
  /** The automation as it was saved when the draft was begun, moved on as the draft is carried onto newer ones. */
  from: Draft | null;
  /** What a kept copy says it was made from: `from`, until somebody else changed what the person had. The page then opens asking about it. */
  base: Draft | null;
  /** What was changed elsewhere after the person had changed it here (`differing`). */
  twice: string[];
  /** What is open: a step by its id, or one of the canvas's own boxes. */
  open: string | null;
  resets: ExitReset[];
  /** The draft was kept from an earlier visit and nothing was changed since: when it was last changed then. */
  keptAt: number | null;
  /** Changes kept from before the automation was changed by someone else: offered, not drawn. */
  older: KeptDraft | null;
  /** What a save on its way was sent. Nothing is carried meanwhile: from before it, what was saved would read as changed elsewhere. */
  sent: Draft | null;
  /** The automation as it was at the last press. A landed save is not carried back onto it while the saved one is still being drawn. */
  before: Draft | null;
}

/** A page as it opens: on the draft kept for it, where one is and the automation is as it was when the draft was made. */
function opening(loaded: Draft, fresh: boolean, keeping: Keeping | null): State {
  const blank: State = { draft: null, from: null, base: null, twice: [], open: null, resets: [], keptAt: null, older: null, sent: null, before: null };
  const kept = keeping ? keptOf(keeping) : undefined;
  if (!kept) return blank;
  const draft = restored(kept.draft, loaded);
  // One being made has nothing it could have been changed under; what it opens with (an agent, a connection) is not it.
  if (!fresh && kept.base !== baseOf(loaded)) return { ...blank, older: kept };
  return changed(loaded, draft) ? { ...blank, draft, from: loaded, base: loaded, keptAt: kept.at } : blank;
}

/**
 * A save has landed: only what it sent is dropped. A draft changed since the press stays, as changes over what was
 * sent, to be carried onto the saved automation.
 */
function landedOn(state: State): State {
  const { draft, sent } = state;
  if (!sent) return state;
  if (!draft || differing(sent, draft).length === 0) return { ...state, draft: null, from: null, base: null, twice: [], open: null, resets: [], keptAt: null, sent: null };
  return { ...state, from: sent, base: sent, twice: [], keptAt: null, sent: null };
}

/** The state with its draft carried onto the automation as it is saved now. */
function carriedOn(state: State, draft: Draft, from: Draft, loaded: Draft): State {
  const mine = differing(from, draft);
  const twice = [...new Set([...state.twice, ...differing(from, loaded).filter((part) => mine.includes(part))])];
  return { ...state, from: loaded, base: twice.length > 0 ? state.base : loaded, twice, draft: carried(from, draft, loaded) };
}

export interface Editor {
  draft: Draft;
  /** Whether a save would send anything. A new automation is always unsaved. */
  dirty: boolean;
  open: string | null;
  resets: ExitReset[];
  setOpen: (id: string | null) => void;
  set: (patch: Partial<Draft>) => void;
  setStep: (index: number, step: Step) => void;
  setKind: (index: number, kind: StepKind) => void;
  setExit: (index: number, exit: ExitName, go: StepExit) => void;
  /** A new step on the main line, before the step at that place in the list or at the line's end, opened to be written. */
  add: (before: number | null, kind: StepPick) => void;
  duplicate: (index: number) => void;
  /** A step of the main line to another place on it, both counted as the line is drawn. What hangs on it goes along. */
  move: (from: number, to: number) => void;
  /** Takes a step out with what hangs on it, and hands back the draft as it was, for an undo. */
  remove: (index: number) => Draft;
  /** One of a step's paths given an answer (`lib/paths.ts`). Hands back the draft as it was where steps went with the old answer. */
  choose: (index: number, exit: PathExit, choice: Exclude<Choice, "jump">) => Draft | null;
  /** Where a lane ends: back into the main line at a step, or a stop. */
  laneEnd: (index: number, exit: PathExit, ends: LaneEnds) => void;
  /** A step added at a lane's end, opened to be written. */
  addToLane: (index: number, exit: PathExit, kind: StepPick) => void;
  /** Puts a draft back whole: what an undo does. */
  restore: (draft: Draft) => void;
  /** Changed here and, since, elsewhere too: a save drops the other change of each. */
  twice: readonly string[];
  /** Forgets a path's "put back to its default" note. */
  forget: (reset: ExitReset) => void;
  /** A save set out with this draft, or (null) was refused. */
  sending: (sent: Draft | null) => void;
  /** It landed (`landedOn`). */
  landed: () => void;
  /** Back to what the server holds. */
  discard: () => void;
  /** The draft was kept from an earlier visit, and is as it was left: when that was. */
  keptAt: number | null;
  /** Unsaved changes kept from before the automation was changed elsewhere: when they were last changed. Offered, not drawn. */
  olderAt: number | null;
  /** Those older changes, drawn after all: a save then puts them over what is saved now. */
  bringBack: () => void;
  /** Those older changes, thrown away. */
  dropOlder: () => void;
  /** What is kept of this page in the browser, forgotten: after a save, a Cancel, or the automation's own end. */
  forgetKept: () => void;
}

/**
 * `loaded`: the automation as the server holds it, or a blank one for a page that makes a new one (`fresh`).
 * `keeping`: where its draft is kept in this browser; none for a page that changes nothing.
 */
export function useEditor(loaded: Draft, fresh: boolean, keeping: Keeping | null = null): Editor {
  const [state, setState] = useState<State>(() => opening(loaded, fresh, keeping));
  // The automation changed under a draft: it is carried over before anything is drawn. One being made has nobody else's.
  if (!fresh && !state.sent && state.draft && state.from && state.from !== loaded && state.before !== loaded) setState(carriedOn(state, state.draft, state.from, loaded));
  const draft = state.draft ?? loaded;
  const mark = state.base ? baseOf(state.base) : null;
  const [key, id] = [keeping?.key, keeping?.id];
  useEffect(() => {
    if (!key || !id) return;
    const where = { key, id };
    if (state.draft === null || !changed(loaded, state.draft)) {
      // Older changes that wait to be asked about are not this page's to forget by showing what is saved.
      if (state.older === null && keptOf(where)) keep(where, null);
      return;
    }
    // One left as it was keeps the time it was left.
    keep(where, { draft: state.draft, at: state.keptAt ?? Date.now(), base: mark ?? baseOf(loaded) });
    // `loaded` is asked again every few seconds: a draft is kept when it changes, not when the server answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.draft, mark, state.older, state.keptAt, key, id]);
  // What the floating chat asks before it opens an agent's work in this page's place (`lib/unsaved.ts`): a new one is
  // unsaved from its first key, not from being new.
  useUnsaved(state.draft !== null && changed(loaded, state.draft));

  const change = useCallback(
    (next: (draft: Draft) => { draft: Draft; reset?: ExitReset[]; open?: string | null }) => {
      setState((was) => {
        const made = next(was.draft ?? loaded);
        // A path reset again replaces its older note; one set by hand since has none.
        const kept = was.resets.filter((old) => !made.reset?.some((now) => now.id === old.id && now.exit === old.exit) && made.draft.steps.some((step) => step.id === old.id));
        return { ...was, from: was.from ?? loaded, base: was.base ?? loaded, draft: settled(made.draft), open: made.open === undefined ? was.open : made.open, resets: [...kept, ...(made.reset ?? [])], keptAt: null };
      });
    },
    [loaded],
  );

  const steps = useCallback(
    (op: (steps: readonly Step[]) => Changed | Step[], open?: (now: Step[], was: readonly Step[]) => string | null | undefined) => {
      change((draft) => {
        const out = op(draft.steps);
        const made = Array.isArray(out) ? { steps: out, reset: [] } : out;
        return { draft: { ...draft, steps: made.steps }, reset: made.reset, open: open?.(made.steps, draft.steps) };
      });
    },
    [change],
  );

  return useMemo<Editor>(
    () => ({
      draft,
      dirty: fresh || (state.draft !== null && changed(loaded, state.draft)),
      open: state.open,
      resets: state.resets,
      setOpen: (id) => setState((was) => ({ ...was, open: id })),
      set: (patch) => change((draft) => ({ draft: { ...draft, ...patch } })),
      setStep: (index, step) => steps((list) => replaceStep(list, index, step)),
      setKind: (index, kind) => steps((list) => (list[index] ? replaceStep(list, index, asKind(list[index], kind)) : [...list])),
      setExit: (index, exit, go) => {
        // "Go on to the next step" is the step drawn below: the list's own next is the first step of a step's lane.
        steps((list) => (exit === "then" && go === "next" ? told(list, goOnDown(list, index)) : setExit(list, index, exit, go)));
        const id = draft.steps[index]?.id;
        setState((was) => ({ ...was, resets: was.resets.filter((reset) => !(reset.id === id && reset.exit === exit)) }));
      },
      add: (before, kind) => steps((list) => addOnLine(list, before, kind), madeIn),
      duplicate: (index) => steps((list) => copyOnLine(list, index)),
      move: (from, to) => steps((list) => told(list, moveOnLine(list, pathsOf(list, false).line[from] ?? from, to))),
      remove: (index) => {
        steps(
          (list) => told(list, removeDrawn(list, index)),
          (now) => (state.open && (state.open.startsWith("@") || now.some((step) => step.id === state.open)) ? state.open : null),
        );
        return draft;
      },
      choose: (index, exit, choice) => {
        const removed = choosePath(draft.steps, index, exit, choice).removed;
        change((held) => {
          const chosen = choosePath(held.steps, index, exit, choice);
          // A lane's first step is opened to be written, by the id the choice gave it: it may be the id of the wait
          // that just went with the old answer, which a look for "the step that was not there before" does not find.
          // A question is written where it was chosen, in its step's own fields.
          return { draft: { ...held, steps: chosen.steps }, ...(choice === "lane" && chosen.opened ? { open: chosen.opened } : {}) };
        });
        return removed > 0 ? draft : null;
      },
      laneEnd: (index, exit, ends) => steps((list) => setLaneEnd(list, index, exit, ends)),
      addToLane: (index, exit, kind) =>
        change((held) => {
          const added = addToLane(held.steps, index, exit, kind);
          return { draft: { ...held, steps: added.steps }, ...(added.opened ? { open: added.opened } : {}) };
        }),
      twice: state.draft ? differing(state.draft, loaded).filter((part) => state.twice.includes(part)) : [],
      restore: (kept) => setState((was) => ({ ...was, from: was.from ?? loaded, base: was.base ?? loaded, draft: kept, keptAt: null })),
      forget: (reset) => setState((was) => ({ ...was, resets: was.resets.filter((one) => one !== reset) })),
      sending: (sent) => setState((was) => ({ ...was, sent, before: sent ? loaded : null })),
      landed: () => setState(landedOn),
      discard: () => setState((was) => ({ draft: null, from: null, base: null, twice: [], open: null, resets: [], keptAt: null, older: was.older, sent: null, before: null })),
      keptAt: state.keptAt,
      olderAt: state.older?.at ?? null,
      bringBack: () => setState((was) => (was.older ? { ...was, from: loaded, base: loaded, twice: [], draft: restored(was.older.draft, loaded), older: null, keptAt: null } : was)),
      // What is kept goes by the page's own rule once they no longer wait: forgotten, or replaced by what was drawn since.
      dropOlder: () => setState((was) => ({ ...was, older: null })),
      forgetKept: () => {
        if (keeping) keep(keeping, null);
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keeping` is its key and its id
    [draft, fresh, loaded, state, change, steps, key, id],
  );
}
