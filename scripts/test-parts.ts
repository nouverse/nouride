#!/usr/bin/env bun
/**
 * The whole suite as several ordinary runs side by side on one machine, each on its share of the files:
 *
 *   bun run test:parts <parts>        # bun run test:parts 2
 *
 * For where there is one machine. On GitHub's runners each part of the suite has a machine of its own (pr.yml,
 * ci.yml); the build runner that tests the Pro code is one machine, and so is a laptop. Each part is
 * `bun run test --shard=<i>/<parts>`: the suite as it always ran, one file after another, on its share of the files.
 * Nothing here is a new way to run a test. `bun test --parallel` was tried first and is not used: on a hosted runner
 * one of its workers never answered after a test's stream failed, and the run waited on it until the job's limit.
 *
 * Fewer parts than the machine has cores: a test that measures time is measured against a machine with room, and
 * with every core taken a drawing test took five seconds and a half-second bound was missed.
 *
 * Each part's output is kept apart and printed whole as the part ends, so two parts' lines are never mixed. The exit
 * is 1 where any part failed, 2 for a number that is not one.
 */

import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Ended {
  part: number;
  code: number;
  seconds: number;
  log: string;
}

const parts = Number(process.argv[2]);
if (!Number.isInteger(parts) || parts < 2 || parts > 16) {
  console.error("usage: bun run test:parts <parts>   (2 to 16: how many runs side by side, each on its share of the files)");
  process.exit(2);
}

const folder = mkdtempSync(join(tmpdir(), "nr-test-parts-"));

function run(part: number): Promise<Ended> {
  return new Promise((resolve) => {
    const log = join(folder, `part-${part}.log`);
    const out = createWriteStream(log);
    const started = Date.now();
    const ended = (code: number) => out.end(() => resolve({ part, code, seconds: Math.round((Date.now() - started) / 1000), log }));
    const child = spawn(process.execPath, ["run", "test", `--shard=${part}/${parts}`], { stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    // A part that could not be started is a part that failed, said in its own output.
    child.on("error", (err) => {
      out.write(`could not start part ${part}: ${String(err)}\n`);
      ended(1);
    });
    child.on("close", (code) => ended(code ?? 1));
  });
}

/** A part's output, whole, under a line that says which part it is and how it ended. One at a time. */
let printing: Promise<void> = Promise.resolve();
function print(ended: Ended): Promise<void> {
  printing = printing.then(
    () =>
      new Promise<void>((resolve) => {
        process.stdout.write(`\n── part ${ended.part} of ${parts}: ${ended.code === 0 ? "passed" : "FAILED"} in ${ended.seconds} s ──\n`);
        const text = createReadStream(ended.log);
        text.on("error", () => resolve());
        text.on("end", () => resolve());
        text.pipe(process.stdout, { end: false });
      }),
  );
  return printing;
}

const all = await Promise.all(
  Array.from({ length: parts }, (_, i) => i + 1).map(async (part) => {
    const ended = await run(part);
    await print(ended);
    return ended;
  }),
);
rmSync(folder, { recursive: true, force: true });

const failed = all.filter((ended) => ended.code !== 0);
process.stdout.write(`\n${all.map((ended) => `part ${ended.part} of ${parts}: ${ended.code === 0 ? "passed" : "FAILED"} in ${ended.seconds} s`).join("\n")}\n`);
process.stdout.write(failed.length === 0 ? `the suite: every part passed\n` : `the suite: ${failed.length} of ${parts} parts FAILED (part ${failed.map((ended) => ended.part).join(", ")})\n`);
// Set, not called: what is written above is flushed before the process ends.
process.exitCode = failed.length === 0 ? 0 : 1;
