/**
 * `GET /chat/open`: everything a page of Chats reads as it opens, in one answer. Asked with `session` or `room` for a
 * conversation, with neither for the page alone, and with `since`: the parts the page wants, each by its name, with the
 * mark of what it holds of it after a dot where it holds any (`status.1f0c…,transcript.9ab3…,live`).
 */

/** One part, as its own route answers it. */
export interface ChatOpenPart {
  /** That route's status: a part it refuses is refused here the same way, its reason in `data`. */
  status: number;
  /** The mark of this answer, to ask with next time. Absent where the part was refused. */
  mark?: string;
  data: unknown;
}

export interface ChatOpenPayload {
  /**
   * Which life of the daemon's database this was read from (`EVENT_CONTRACT`'s `epoch`): another one, and it went back to
   * an older state, so what a device keeps may be of what is not there any more. Absent where nothing keeps events.
   */
  epoch?: string;
  /** The parts that are as the page holds them: each is named, and nothing of it is sent. */
  same: string[];
  /**
   * Every other part that was asked for. One left out of both, because it is large or waits for something else, is asked
   * for at its own route.
   */
  parts: Record<string, ChatOpenPart>;
}
