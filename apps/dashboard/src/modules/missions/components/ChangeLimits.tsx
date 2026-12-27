/**
 * A mission's own limits, changed while it is under way, from the end of its tabs' row: in reach whichever part is read
 * and however far down it. The fields are its draft's (`OwnLimits`), and so is what is sent, only what was retyped. A
 * coding CLI's mission has no Turns.
 *
 * What is refused is said in the panel, which stays: a number under what is spent, with the least it can be. One that
 * waits at a limit goes on by itself once the change leaves it at none, so there is no Continue to press after it.
 */

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal } from "lucide-react";
import type { MissionLimitsChange, MissionView } from "@nouride/wire";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { useToast } from "@/commons/components/ui/toast";
import { ErrorNote } from "@/commons/components/ui/ui";
import { api } from "@/commons/lib/api";
import { spentSaid } from "../lib/mission";
import { limitsAreNumbers, limitsTyped, MILLION, OwnLimits, type OwnLimitValues } from "./OwnLimits";

type Limited = Pick<MissionView, "id" | "limits" | "shown" | "waitKind" | "workedMs" | "turnsUsed" | "tokensUsed">;

/** As its fields have them, two decimals at most: Continue counts from where a mission stood, to the token. */
function valuesOf({ limits, shown }: Limited): OwnLimitValues {
  const typed = (value: number) => String(Number(value.toFixed(2)));
  return { hours: typed(limits.hours), turns: shown.turns ? String(limits.turns) : "", tokens: typed(limits.tokens / MILLION) };
}

/** The ones retyped: a field left as it was is not sent, and not judged. */
function changeOf(before: OwnLimitValues, now: OwnLimitValues): MissionLimitsChange {
  const retyped = (key: keyof OwnLimitValues) => (now[key].trim() === before[key].trim() ? "" : now[key]);
  return limitsTyped({ hours: retyped("hours"), turns: retyped("turns"), tokens: retyped("tokens") });
}

/** Its limits as they were when the panel opened: a turn that ends meanwhile reads the mission again under it. */
function Form({ mission, onClose }: { mission: Limited; onClose: () => void }) {
  const [before] = useState(() => valuesOf(mission));
  const [values, setValues] = useState(before);
  const queryClient = useQueryClient();
  const toast = useToast();
  const change = changeOf(before, values);
  const emptied = (["hours", "turns", "tokens"] as const).some((key) => before[key] !== "" && values[key].trim() === "");
  const numbers = !emptied && limitsAreNumbers(values);
  const ready = numbers && Object.keys(change).length > 0;
  const save = useMutation({
    mutationFn: () => api.changeMissionLimits(mission.id, change),
    onSuccess: (answer) => {
      toast.success("Limits changed", answer.plain);
      onClose();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["missions"] }),
  });
  return (
    <form
      className="flex flex-col gap-4 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !save.isPending) save.mutate();
      }}
    >
      <OwnLimits
        values={values}
        turns={mission.shown.turns}
        onChange={(key, value) => {
          setValues((now) => ({ ...now, [key]: value }));
          // A refusal is of what was sent: over a number typed since, it reads as that one's.
          if (save.isError) save.reset();
        }}
        note={`Used so far: ${spentSaid(mission)}. Where this mission stops to ask you whether to go on, counted from its start. ${mission.waitKind === "limit" ? "It goes on by itself once it is under all of them." : "What it is doing now is not cut off."}`}
      />
      <ErrorNote error={save.error} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn btn-primary btn-sm min-h-11 rounded-xl shadow-xs transition-all active:scale-95 sm:min-h-8" disabled={!ready || save.isPending}>
          {save.isPending ? <span className="loading loading-spinner loading-xs" /> : null}
          Save
        </button>
        <button type="button" className="btn btn-ghost btn-sm min-h-11 rounded-xl sm:min-h-8" onClick={onClose}>
          Cancel
        </button>
        {!numbers && <span className="text-[11px] text-base-content/65">A limit is a number: 12, or 0.5 for half an hour.</span>}
      </div>
    </form>
  );
}

/**
 * As tall as the tabs' bar it stands beside, with its ground, line and corners. Its words are drawn where the page has
 * room for them; on a narrow one it is the icon, named all the same. `open` is the page's to hold: the box of a mission
 * at a limit opens it too (`OtherWait`).
 */
export function ChangeLimits({ mission, open, onOpen }: { mission: Limited; open: boolean; onOpen: (open: boolean) => void }) {
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="ml-auto inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-[14px] border border-base-content/[0.08] bg-base-100 text-sm font-semibold text-base-content/75 shadow-xs transition-all hover:border-secondary/40 hover:text-secondary active:scale-95 aria-expanded:border-secondary/40 aria-expanded:text-secondary by-finger:h-11.5 by-finger:min-w-11.5 @2xl/mission:px-3.5"
        aria-label="Change limits"
        title="Change limits"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => onOpen(!open)}
        data-limits-change
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        <span className="hidden @2xl/mission:inline">Change limits</span>
      </button>
      <PopoverSheet open={open} onClose={() => onOpen(false)} anchor={anchor} label="The limits of this mission" title="Its limits" width={380}>
        <Form mission={mission} onClose={() => onOpen(false)} />
      </PopoverSheet>
    </>
  );
}
