/**
 * A wait that is no question and no approval, where the page says what a mission does now: paused, held up, at a limit,
 * stuck, cut off by a restart, its result to accept, not started because the one before it did not end done. What to
 * press is in the page's header. A question and an approval are answered in Follow-up, under their agent's own face: one
 * that waited for an approval stands here only for the moment between the answer and its next step.
 *
 * At a limit there is a number of one's own to give it too, which its card on the board has no way to. Its words open it
 * themselves: on a phone the button beside the tabs is an icon, with no such words on it to look for.
 */

import type { MissionView, NotesPlan } from "@nouride/wire";
import { waitSaid } from "../lib/stands";
import { StandsBox } from "./StandsBox";

/** `onLimits`: opens its limits, for a reader who may change them. */
export function OtherWait({ mission, plan, onLimits }: { mission: MissionView; plan: NotesPlan | null; onLimits?: (() => void) | undefined }) {
  const { label, said } = waitSaid(mission, plan);
  return (
    <StandsBox tone="waits" label={label} status>
      {said}
      {mission.waitKind === "limit" && onLimits && (
        <>
          {" "}
          <button type="button" className="link link-primary relative after:absolute after:-inset-x-1 after:-inset-y-2.5" aria-haspopup="dialog" onClick={onLimits} data-limits-words>
            Change limits
          </button>{" "}
          gives it a number of your own.
        </>
      )}
    </StandsBox>
  );
}
