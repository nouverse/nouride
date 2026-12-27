/**
 * A draft's page under its header. Nothing of it has run, so it has no tabs and no meters: it is what a person reads
 * before they start it, open and in the order they need it. The brief, what decides it is done, and where it stops to
 * ask. "Change the draft" puts the form in the place of all three, which are its fields. It is in the box over them: at
 * the foot of the brief, a long one left it a scroll away and unseen.
 */

import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { MissionDetail } from "@nouride/wire";
import { Card } from "@/commons/components/ui/ui";
import { briefShown, limitsHeld } from "../lib/mission";
import { BriefCard } from "./BriefCard";
import { DoneWhenCard } from "./DoneWhenCard";
import { DraftForm } from "./DraftForm";
import { StandsBox } from "./StandsBox";

export function DraftParts({ detail, writable }: { detail: MissionDetail; writable: boolean }) {
  const { mission } = detail;
  const [changing, setChanging] = useState(false);
  // The button goes as it is pressed, and the form as it is closed: the focus goes on to what took their place, so
  // whoever works by keyboard or by ear is not put back at the top of the page. To the form, not to its first field,
  // which would bring a phone's keyboard up before the form is read.
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (changing) form.current?.focus({ preventScroll: true });
    else if (opened.current) button.current?.focus();
    opened.current = changing;
  }, [changing]);
  return (
    <>
      <StandsBox tone="draft" label="Draft">
        <p>Nothing has run yet. Read it, change what you want, then start it.</p>
        {/* Told before the press, not after it: Start it then puts it in the queue, and it says "queued" as if nothing came of it. */}
        {detail.behind && <p className="mt-1 text-base-content/80" data-behind>{`Started now, it waits its turn: ${detail.behind}. It then starts by itself.`}</p>}
        {!changing && (
          <button ref={button} type="button" className="btn btn-sm mt-2.5 mb-0.5 h-9 min-h-11 gap-1.5 rounded-xl border-secondary/40 bg-base-100 px-3.5 text-sm enabled:text-secondary sm:min-h-9" disabled={!writable} onClick={() => setChanging(true)}>
            <Pencil size={13} aria-hidden="true" /> Change the draft
          </button>
        )}
      </StandsBox>
      {changing ? (
        <div ref={form} role="group" aria-label="Change the draft" tabIndex={-1} className="outline-none">
          <Card title="Change the draft" description="Only what you change is saved.">
            <DraftForm key={mission.updatedAt} mission={mission} brief={detail.brief ?? null} ownFolder={mission.workdir.endsWith(`/missions/${mission.id}`)} writable={writable} inputs={detail.inputs ?? []} onClose={() => setChanging(false)} />
          </Card>
        </div>
      ) : (
        <>
          {detail.brief ? (
            <BriefCard brief={detail.brief} shown={briefShown(detail.briefPath, mission.id)} unfolded />
          ) : (
            <Card title="Brief" description="It has none: its goal is all it starts from." />
          )}
          {/* Who signs it off is read before the start, not only in the form: the notice that leads here leaves it to the page. */}
          <DoneWhenCard mission={mission} unfolded />
          <Card title="Limits" description="At the first one it reaches, it stops and asks you whether to go on.">
            <dl className="flex flex-wrap gap-x-10 gap-y-3" data-limits>
              {limitsHeld(mission).map(({ most, of }) => (
                <div key={of} className="flex flex-col-reverse">
                  <dt className="text-[13px] text-base-content/65">{of}</dt>
                  <dd className="text-[15px] font-semibold tabular-nums">{most}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </>
      )}
    </>
  );
}
