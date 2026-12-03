/**
 * The line where the unread part of a conversation begins (`unread-line.ts`), drawn as the day's line is but in the
 * accent, so a reader coming back finds where they left off.
 */

import { newWords } from "@/commons/lib/unread-line";

export function UnreadLine({ count }: { count: number }) {
  return (
    <div role="separator" aria-label={newWords(count)} data-unread-line="" className="flex items-center gap-3 text-[11px] font-semibold text-primary">
      <span aria-hidden="true" className="h-px flex-1 bg-primary/40" />
      <span>{newWords(count)}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-primary/40" />
    </div>
  );
}
