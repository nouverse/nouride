/**
 * An answer from outside held to a size while it is read (`commons/read-at-most.ts`): what the skills hub, a file sent
 * by its address and a picture of the Vault's all come through.
 */

import { describe, expect, test } from "bun:test";
import { readAtMost } from "@/commons/read-at-most.ts";

/** An answer of 1 KB chunks, and how many of them were asked for before it was let go of. */
function chunked(chunks: number, headers: Record<string, string> = {}) {
  const seen = { read: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.read === chunks) return controller.close();
      seen.read += 1;
      controller.enqueue(new Uint8Array(1024).fill(seen.read));
    },
    cancel() {
      seen.cancelled = true;
    },
  });
  return { response: new Response(body, { headers }), seen };
}

describe("an answer no larger than it may be", () => {
  test("is read whole and in order, up to the last byte there is room for", async () => {
    const bytes = await readAtMost(chunked(3).response, 3 * 1024);
    expect(bytes).toEqual(new Uint8Array([...new Uint8Array(1024).fill(1), ...new Uint8Array(1024).fill(2), ...new Uint8Array(1024).fill(3)]));
    expect(await readAtMost(new Response("nouride"), 7)).toEqual(new TextEncoder().encode("nouride"));
  });

  test("with nothing in it is empty, and not refused", async () => {
    expect(await readAtMost(new Response(null, { status: 204 }), 10)).toEqual(new Uint8Array());
  });
});

describe("a larger one", () => {
  test("that says so is let go of before any of it is read", async () => {
    const { response, seen } = chunked(100, { "content-length": "102400" });
    expect(await readAtMost(response, 2 * 1024)).toBeNull();
    expect(seen.cancelled).toBe(true);
    expect(seen.read).toBeLessThan(3);
  });

  test("that does not, or that says less than it is, is given up on where it passes the limit", async () => {
    for (const headers of [{}, { "content-length": "10" }] as Record<string, string>[]) {
      const { response, seen } = chunked(100, headers);
      expect(await readAtMost(response, 2 * 1024)).toBeNull();
      expect(seen.cancelled).toBe(true);
      expect(seen.read).toBeLessThan(6);
    }
  });
});
