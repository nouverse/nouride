/**
 * An answer from outside held to a size while it is read: what the skills hub, a file sent by its address, a picture of
 * the Vault's and a remote MCP server's answers all come through.
 */

import { describe, expect, test } from "bun:test";
import { readAtMost, readStart, wholeJson, wholeText } from "../src/read-at-most.ts";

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

describe("the whole of a service's answer", () => {
  test("as text, and as the JSON it is", async () => {
    expect(await wholeText(new Response("aé€"))).toBe("aé€");
    expect(await wholeText(new Response(null, { status: 204 }))).toBe("");
    expect(await wholeJson(new Response('{"a":[1,"é"]}'))).toEqual({ a: [1, "é"] });
    await expect(wholeJson(new Response("<html>"))).rejects.toThrow(SyntaxError);
  });

  test("one that goes on past its limit is an error that says so, and is let go of there", async () => {
    for (const read of [wholeText, wholeJson]) {
      const { response, seen } = chunked(100);
      await expect(read(response, 2 * 1024)).rejects.toThrow("the answer is longer than 2KB, and was not read to its end");
      expect(seen.cancelled).toBe(true);
      expect(seen.read).toBeLessThan(6);
    }
  });

  test("where the caller names no limit, 32 MB is the most", async () => {
    const megabyte = new Uint8Array(1024 * 1024).fill(97);
    const answer = (megabytes: number) => {
      let left = megabytes;
      return new Response(new ReadableStream({ pull: (controller) => (left-- > 0 ? controller.enqueue(megabyte) : controller.close()) }));
    };
    expect((await wholeText(answer(32))).length).toBe(32 * 1024 * 1024);
    await expect(wholeText(answer(33))).rejects.toThrow("longer than 32.0MB");
    await expect(wholeJson(answer(33))).rejects.toThrow("longer than 32.0MB");
  });
});

describe("the start of an answer", () => {
  test("is all of one that is shorter, and says there is no more", async () => {
    expect(await readStart(chunked(2).response, 2 * 1024)).toEqual({ text: "\u0001".repeat(1024) + "\u0002".repeat(1024), more: false });
    expect(await readStart(new Response(null, { status: 204 }), 10)).toEqual({ text: "", more: false });
  });

  test("is as much as was asked for of one that goes on, the rest let go of unread", async () => {
    const { response, seen } = chunked(100, { "content-length": "102400" });
    expect(await readStart(response, 1500)).toEqual({ text: "\u0001".repeat(1024) + "\u0002".repeat(476), more: true });
    expect(seen.cancelled).toBe(true);
    expect(seen.read).toBeLessThan(6);
  });

  test("leaves a letter out that is cut there, and keeps one that is broken by itself", async () => {
    expect((await readStart(new Response("aé€"), 5)).text).toBe("aé");
    expect((await readStart(new Response(new Uint8Array([97, 0xe2, 0x82])), 5)).text).toBe("a\uFFFD");
  });
});
