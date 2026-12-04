/**
 * The line where a conversation crosses into a new day (`day-lines.ts`): the day's name between two hairlines, quieter
 * than anything said, as a chat app draws it.
 */

export function DayLine({ label }: { label: string }) {
  return (
    <div role="separator" aria-label={label} data-day-line={label} className="flex items-center gap-3 text-[11px] font-medium text-base-content/65">
      <span aria-hidden="true" className="h-px flex-1 bg-base-content/[0.08]" />
      <span>{label}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-base-content/[0.08]" />
    </div>
  );
}
