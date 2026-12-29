/**
 * Each channel's messages handed on in the order they came. What a message quotes or what its thread was started from is
 * fetched first, and a later message with nothing to fetch was handed on ahead of it: the answer before the question.
 */
export class ChannelOrder {
  /** The last hand-over waiting in each channel, forgotten once it is made. */
  private readonly last = new Map<string, Promise<void>>();

  /** `hand` once `made` is ready and everything asked before it in this channel is handed on. What fails is the caller's. */
  run<T>(channelId: string, made: Promise<T>, hand: (value: T) => void): Promise<void> {
    // Held from now: waiting for its turn, a failure nobody has asked for yet would be an unhandled one.
    made.catch(() => {});
    const done = (this.last.get(channelId) ?? Promise.resolve()).then(async () => hand(await made));
    const tail = done.catch(() => {});
    this.last.set(channelId, tail);
    void tail.then(() => {
      if (this.last.get(channelId) === tail) this.last.delete(channelId);
    });
    return done;
  }
}
