/**
 * A wait that is no question and no approval, where the page says what a mission does now: paused, held up, at a limit,
 * stuck, cut off by a restart, its result to accept, not started because the one before it did not end done. What to
 * press is in the page's header. A question and an approval are answered in Follow-up, under their agent's own face: one
 * that waited for an approval stands here only for the moment between the answer and its next step.
 */

import type { MissionView, NotesPlan } from "@nouride/wire";
import { waitSaid } from "../lib/stands";
import { StandsBox } from "./StandsBox";

export function OtherWait({ mission, plan }: { mission: MissionView; plan: NotesPlan | null }) {
  const { label, said } = waitSaid(mission, plan);
  return (
    <StandsBox tone="waits" label={label} status>
      {said}
    </StandsBox>
  );
}
