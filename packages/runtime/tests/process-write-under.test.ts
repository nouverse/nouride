/**
 * An upload written through the helper (`process-write-under.ts`): what it answers where the helper ends before it has
 * read the whole of the file; and one the daemon writes itself, on a disk with less room left than the file takes.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeTextFileAtomic } from "../src/fs.ts";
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

test("a name near the longest a filesystem holds is written, by the daemon's own write and by the atomic one", async () => {
  const folder = mkdtempSync(join(tmpdir(), "nouride-write-under-"));
  try {
    const name = `${"漢".repeat(80)}.txt`;
    const ask = { under: folder, at: "", name, mode: 0o664, replace: false, maxBytes: 100 };
    expect(await writeUnder(null, ask, new Blob(["x"]).stream())).toEqual({ written: true, bytes: 1 });
    await writeTextFileAtomic(join(folder, name), "y");
    expect([readdirSync(folder), readFileSync(join(folder, name), "utf8")]).toEqual([[name], "y"]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("with less room left than the file takes, the daemon's own write is refused and what was there stays: never said to be written", () => {
  // `writeSync` takes what fits and throws nothing: a page cut off at its first kilobyte was put over the whole one.
  const folder = mkdtempSync(join(tmpdir(), "nouride-write-under-"));
  try {
    writeFileSync(join(folder, "page.html"), "the page as it was");
    const script = join(folder, "write.ts");
    const ask = { under: folder, at: "", name: "page.html", mode: 0o664, replace: true, maxBytes: 8_000_000 };
    writeFileSync(
      script,
      `import { writeUnder } from ${JSON.stringify(join(import.meta.dir, "../src/process-write-under.ts"))};
console.log(JSON.stringify(await writeUnder(null, ${JSON.stringify(ask)}, new Blob(["x".repeat(5000)]).stream())));
`,
    );
    const ran = spawnSync("bash", ["-c", 'trap "" XFSZ; ulimit -f 1; exec "$0" "$1"', process.execPath, script], { encoding: "utf8" });
    expect(JSON.parse(ran.stdout)).toEqual({ refused: expect.stringContaining("file too large") });
    expect(readFileSync(join(folder, "page.html"), "utf8")).toBe("the page as it was");
    expect(readdirSync(folder).sort()).toEqual(["page.html", "write.ts"]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);
