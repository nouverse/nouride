/** An `EventSource` a test speaks through: happy-dom has none. It notes each one opened, where, and whether it was closed. */
export class FakeEventSource {
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];
  /** 0 on its way, 1 open, 2 closed: by its page, or refused by the server, which a browser never asks again by itself. */
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.opened.push(this);
  }
  close(): void {
    this.readyState = FakeEventSource.CLOSED;
    this.closed = true;
  }
  /** What the daemon does: answers it, refuses it, writes a row in it. */
  opens(): void {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.();
  }
  refused(): void {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.();
  }
  says(kind: string, data: unknown = {}): void {
    this.onmessage?.({ data: JSON.stringify({ kind, data }) });
  }
}
