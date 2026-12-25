/**
 * How far a mission is, in one line over its tabs: the steps settled of its checklist, how long it has worked, and a
 * bar. A limit it is near takes the place of the time, in its meter's own colour: the meters are in Details, and that
 * limit is the one that stops it soon.
 */

import type { Progress } from "../lib/mission";

export function ProgressLine({ progress }: { progress: Progress }) {
  // One done without ever writing one writes none now.
  const steps = progress.steps ?? (progress.share === null ? "No checklist yet" : "No checklist");
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-sm" data-progress>
      <p className="tabular-nums">
        <b className="font-bold">{steps}</b> · <span className={progress.near ? "font-semibold text-warning" : undefined}>{progress.spent}</span>
      </p>
      <progress className="progress progress-primary h-[5px] min-w-16 flex-1" value={Math.round((progress.share ?? 0) * 100)} max={100} aria-label={`Checklist: ${steps}`} />
    </div>
  );
}
