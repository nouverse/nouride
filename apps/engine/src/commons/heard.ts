/**
 * Something that happens in one part of the daemon and that others hear of. Each listener is told every time, whatever
 * became of the ones before it, and none of them fails the part that tells.
 */

import { contained, type Logger } from "@nouride/shared";

export class Heard<T> {
  private readonly listeners = new Set<(said: T) => void>();

  /** `failed`: what is logged where a listener throws. */
  constructor(
    private readonly log: Logger,
    private readonly failed: string,
  ) {}

  /** Hear of it from now on, until the function this returns is called. */
  on(listener: (said: T) => void): () => void {
    const heard = contained(this.log, this.failed, listener);
    this.listeners.add(heard);
    return () => void this.listeners.delete(heard);
  }

  tell(said: T): void {
    for (const listener of [...this.listeners]) listener(said);
  }
}
