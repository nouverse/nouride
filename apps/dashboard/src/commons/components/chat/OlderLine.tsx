/**
 * Over the oldest message on the page while there are older ones (`use-older-turns.ts`): that they are being read, or
 * could not be. As tall whatever it says, so nothing under it moves.
 */

import type { OlderTurns } from "@/commons/hooks/use-older-turns";

export function OlderLine({ older, what = "messages" }: { older: OlderTurns; what?: "messages" | "turns" }) {
  if (!older.left) return null;
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-center gap-x-2 text-[13px] text-base-content/65" role="status" data-older={older.failed ? "failed" : older.reading ? "reading" : "more"}>
      {older.reading ? (
        <>
          <span className="loading loading-spinner loading-xs text-secondary" aria-hidden="true" />
          Reading older {what}
        </>
      ) : null}
      {older.failed ? (
        <>
          Older {what} could not be read.
          <button type="button" className="btn btn-ghost btn-sm rounded-xl by-finger:min-h-11" onClick={() => void older.read()}>
            Try again
          </button>
        </>
      ) : null}
    </div>
  );
}
