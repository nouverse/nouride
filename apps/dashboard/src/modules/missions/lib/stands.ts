/** How a mission stands when it is not at work, in the words of its page's one box and of its checklist. */

import type { MissionView, NotesPlan } from "@nouride/wire";
import { ago } from "@/commons/lib/format";
import { needsYouSaid } from "./mission";

/** The step it goes on from, by its number: the one at work, else the first not begun; null with none left or no checklist. */
function nextStep(plan: Pick<NotesPlan, "steps"> | null): number | null {
  const steps = plan?.steps ?? [];
  const active = steps.findIndex((step) => step.state === "active");
  const at = active >= 0 ? active : steps.findIndex((step) => step.state === "pending");
  return at < 0 ? null : at + 1;
}

/**
 * Why it waits, under a word of its own. A pause asks nothing of the reader until they want it to go on, and one held up
 * for its model tries again by itself: neither is "Needs you". Who paused it and since when are the label: since the last
 * change of its record, as its card on the board has it (`whenLines`).
 */
export function waitSaid(mission: MissionView, plan: Pick<NotesPlan, "steps"> | null, now: number = Date.now()): { label: string; said: string } {
  if (mission.waitKind === "approval") return { label: "Answered", said: "What it waited for is answered. It goes on in a moment." };
  if (mission.waitKind === "paused") {
    const step = nextStep(plan);
    return {
      label: `Paused by ${mission.pausedBy ?? "someone"} · ${ago(mission.updatedAt, now)}`,
      said: `Its work is kept, the clock is stopped. Resume goes on from ${step === null ? "where it was" : `step\u00a0${step}`}.`,
    };
  }
  // Its page has the way to a number of one's own, which its card on the board has not.
  if (mission.waitKind === "limit") return { label: "Needs you", said: `${needsYouSaid(mission, now)} Change limits gives it a number of your own.` };
  return { label: mission.waitKind === "retry" ? "Held up" : "Needs you", said: needsYouSaid(mission, now) };
}

/** What became of the step a mission was on, where it no longer works on it: held there, or left there for good. */
export function haltedAt(mission: Pick<MissionView, "seen" | "waitKind">): "paused" | "ended" | undefined {
  if (mission.seen === "ended") return "ended";
  return mission.seen === "needs_you" && mission.waitKind === "paused" ? "paused" : undefined;
}
