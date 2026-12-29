/**
 * A turn's watch on the conversation it is opening a session for. Opening or reopening one takes a CLI seconds, and a
 * conversation ended meanwhile (`/new`, `/reset`, a delete) has no session yet to let go: the one that comes back is
 * that turn's alone, neither kept nor found again. Without it, the next message went on in what was just cleared.
 */

export interface KeyWatch {
  /** The conversation was let go since the turn began. */
  forgotten: boolean;
  /** Its session is being opened and set: the turn lets it go once it is, so that it is still set as it should be. */
  opening: boolean;
  done(): void;
}

export class KeyWatches {
  private readonly watching = new Map<string, Set<KeyWatch>>();

  watch(at: string): KeyWatch {
    const all = this.watching.get(at) ?? new Set<KeyWatch>();
    this.watching.set(at, all);
    const watch: KeyWatch = {
      forgotten: false,
      opening: false,
      done: () => {
        all.delete(watch);
        if (all.size === 0 && this.watching.get(at) === all) this.watching.delete(at);
      },
    };
    all.add(watch);
    return watch;
  }

  /** The conversation is let go. True where a turn is opening its session, and lets that go itself. */
  forgot(at: string): boolean {
    const all = [...(this.watching.get(at) ?? [])];
    for (const watch of all) watch.forgotten = true;
    return all.some((watch) => watch.opening);
  }
}
