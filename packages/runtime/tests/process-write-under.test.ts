/**
 * An upload written through the helper (`process-write-under.ts`): what it answers where the helper ends before it has
 * read the whole of the file.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { runAgentCommandsThrough } from "../src/process-agents.ts";
import { writeUnder } from "../src/process-write-under.ts";

afterEach(() => runAgentCommandsThrough(null));

/** A stand-in `put`, and a file larger than a pipe holds: where it ends without reading, the write to it cannot go through. */
const through = (script: string) => {
  runAgentCommandsThrough({ prefix: () => [], put: () => [], putUnder: () => ["/bin/sh", "-c", script], getUnder: () => [] });
  return writeUnder(null, { under: "/x", at: "", name: "large.bin", mode: 0o664, replace: false, maxBytes: 8_000_000 }, new Blob([new Uint8Array(4_000_000)]).stream());
};

describe("a helper that ends before it has read the file", () => {
  test("answers with what it decided, never with the pipe it closed: a name that is taken is asked about", async () => {
    expect(await through("exit 17")).toEqual({ exists: true });
    expect(await through("exit 18")).toEqual({ changed: true });
    expect(await through("exit 19")).toEqual({ blocked: true });
    expect(await through("echo nouride-run: put --under: no space left on device >&2; exit 1")).toEqual({ refused: "no space left on device" });
  });

  test("is never said to have written a file it did not read; one that reads it all, slower than it comes, is", async () => {
    expect(await through("exit 0")).toEqual({ refused: "the write ended before the file did" });
    expect(await through("sleep 0.1; cat >/dev/null")).toEqual({ written: true, bytes: 4_000_000 });
  });
});
