import type { ApprovalRequest } from "@nouride/shared";

/**
 * Putting pending approvals to the operator exactly once.
 *
 * Reported from real use, and it made the CLI unusable: the same request printed over and over, and
 * typing `y` produced another copy. Two causes, both structural rather than incidental —
 *
 * - The poll runs on an interval while a turn is in flight, and the daemon keeps a request **pending
 *   until it is answered**, which includes every second spent waiting for the human. So each tick saw it
 *   again and printed it again.
 * - A pass blocks for as long as the operator takes to read. The interval kept firing, so several passes
 *   overlapped on one readline, each with its own prompt — and remembering what had been asked was not
 *   enough on its own, because an overlapping pass reads that memory before the first pass has finished
 *   asking.
 *
 * Extracted from the chat loop so both properties are testable against the code that actually runs. The
 * first version of this fix was tested against a re-implementation of the same shape, which would have
 * passed just as happily with the real loop still broken.
 */

/**
 * A pending request, as the daemon sends it.
 *
 * `ApprovalRequest` rather than the `{ id: string }` this used to be. The poller itself only needs
 * the id — that is all its dedupe compares — but the `ask` callback prints the tool, the reason and a
 * preview of the parameters, and under `Promise<any>` on the client that read as fine. Narrowing a
 * type to what one consumer touches makes every other consumer's field invisible.
 */
export type PendingApproval = ApprovalRequest;

export interface ApprovalPoller {
  /** Safe to call on an interval. While one request is being asked, a call only looks whether it still waits. */
  poll(): Promise<void>;
  /** The turn these were asked for is over: the question on screen is called off, and no other of that pass is put. */
  callOff(): Promise<void>;
}

export function createApprovalPoller(deps: {
  /** Null when the request failed — a poll that cannot reach the daemon does nothing, quietly. */
  fetchPending(): Promise<PendingApproval[] | null>;
  /**
   * Put one request to the operator. Resolves when it has been dealt with, or when `signal` calls the question off: its
   * `reason` is `"gone"` where the request is no longer listed, `"over"` where only the turn ended.
   */
  ask(request: PendingApproval, signal: AbortSignal): Promise<void>;
}): ApprovalPoller {
  /**
   * Never cleared. An id identifies one request, so a re-ask after an answer is the bug — not a case to
   * support. Bounded by the number of approvals in one CLI session, which is bounded by the operator's
   * patience.
   */
  const asked = new Set<string>();
  let inFlight = false;
  let turn = 0;
  let asking: { id: string; off: AbortController; done: Promise<void> } | null = null;

  /** Calls the question off where its request is not listed any more, or else for `otherwise`, where one is given. */
  const look = async (otherwise?: "over"): Promise<void> => {
    const now = asking;
    if (!now) return;
    const pending = await deps.fetchPending();
    const why = pending && !pending.some((request) => request.id === now.id) ? "gone" : otherwise;
    if (why) now.off.abort(why);
  };

  return {
    async poll(): Promise<void> {
      // A question left open after its request was settled elsewhere took the next line typed for its answer.
      if (inFlight) return await look();
      inFlight = true;
      const during = turn;
      try {
        const pending = await deps.fetchPending();
        for (const request of pending ?? []) {
          if (during !== turn) break;
          if (asked.has(request.id)) continue;
          // Marked before asking, not after: `ask` blocks on a human, and the next tick must already
          // consider this one taken.
          asked.add(request.id);
          const off = new AbortController();
          asking = { id: request.id, off, done: deps.ask(request, off.signal) };
          await asking.done;
          asking = null;
        }
      } finally {
        asking = null;
        inFlight = false;
      }
    },

    async callOff(): Promise<void> {
      turn += 1;
      const now = asking;
      await look("over");
      await now?.done.catch(() => {});
    },
  };
}
