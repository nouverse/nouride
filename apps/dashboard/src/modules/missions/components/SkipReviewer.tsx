/**
 * A mission without the reviewer, in the two forms that make and change one: only where it has checks, which are then
 * the whole answer. With none, nothing else would judge its result, so the box is off and says why.
 */

import { checksIn } from "@/commons/lib/mission-checks";
import { cn } from "@/commons/lib/utils";

export function SkipReviewer({ checks, skipped, onChange }: { /** The checks' box as typed. */ checks: string; skipped: boolean; onChange: (skipped: boolean) => void }) {
  const may = checksIn(checks).length > 0;
  return (
    <label className={cn("flex items-center gap-2 text-xs text-base-content/80", may && "cursor-pointer")}>
      <input type="checkbox" className="checkbox checkbox-xs" checked={skipped && may} disabled={!may} onChange={(e) => onChange(e.target.checked)} />
      {may ? "Skip the reviewer: the checks alone decide" : "With no checks, the reviewer decides"}
    </label>
  );
}
