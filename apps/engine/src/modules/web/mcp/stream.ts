/**
 * An HTTP answer that goes on: JSON-RPC messages written as they come (`text/event-stream`), until there is no more to say
 * or nobody reads it any longer.
 */

import type { Context } from "hono";
import { contained, createLogger, toJson } from "@nouride/shared";

const log = createLogger("web.mcp.stream");
const encoder = new TextEncoder();
/** This many writes that nobody took, and the reader is given up on. */
const UNREAD = 1_000;

/** Whether a client reads an answer of this kind. */
export const readsStreams = (c: Context): boolean => (c.req.header("accept") ?? "").toLowerCase().includes("text/event-stream");

export class MessageStream {
  readonly response: Response;
  private to!: ReadableStreamDefaultController<Uint8Array>;
  private over = false;

  /** `gone`: its reader's request is over. `ended`: called once, whichever side ends it, and never before there is something to write. */
  constructor(
    private readonly gone: AbortSignal,
    private readonly ended: () => void,
  ) {
    const body = new ReadableStream<Uint8Array>({ start: (to) => void (this.to = to), cancel: () => this.finish() });
    gone.addEventListener("abort", contained(log, "could not end a stream its reader left", () => this.end()), { once: true });
    this.response = new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" } });
  }

  send(message: object): void {
    this.write(`event: message\ndata: ${toJson(message)}\n\n`);
  }

  /** There is nothing to say, and it is still open: what stands in between ends an answer that is silent for long. */
  keep(): void {
    this.write(": keep-alive\n\n");
  }

  end(): void {
    if (this.over) return;
    this.finish();
    try {
      this.to.close();
    } catch {
      // Its reader is gone, and closed it.
    }
  }

  private write(text: string): void {
    if (this.over) return;
    if (this.gone.aborted || (this.to.desiredSize ?? 0) < -UNREAD) return this.end();
    try {
      this.to.enqueue(encoder.encode(text));
    } catch {
      this.finish();
    }
  }

  private finish(): void {
    if (this.over) return;
    this.over = true;
    this.ended();
  }
}
