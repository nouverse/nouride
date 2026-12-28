/** A request that has come so far and no further, until it ends or its sender goes away. */

import type { Hono } from "hono";

export function unfinished(door: Hono, address: string, headers: Record<string, string>, env?: Record<string, unknown>) {
  const { readable, writable } = new TransformStream<Uint8Array>();
  const writer = writable.getWriter();
  // Let go of in the middle, it takes no more.
  writer.closed.catch(() => {});
  const answer = Promise.resolve(door.request(address, { method: "POST", headers, body: readable, duplex: "half" } as RequestInit, env));
  let answered = false;
  void answer.then(() => (answered = true));
  const writes = async (piece: Uint8Array) => void (await Promise.race([answer, writer.write(piece).catch(() => {})]));
  return {
    answer,
    /** Whether it was answered before its end. */
    letGo: () => answered,
    /** So many bytes of blanks. */
    sends: (bytes: number) => writes(new Uint8Array(bytes).fill(0x20)),
    says: (text: string) => writes(new TextEncoder().encode(text)),
    ends: async () => (await writer.close(), (await answer).status),
    leaves: async () => (await writer.abort(new DOMException("The connection was closed.", "AbortError")), (await answer).status),
  };
}
