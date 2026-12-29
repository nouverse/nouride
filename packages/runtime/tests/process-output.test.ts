/**
 * What happens to a command's output once there is more of it than the daemon will keep.
 *
 * Two bugs lived here. Past the cap the reader was cancelled, which closes the pipe — and a child that
 * writes to a closed pipe is killed by SIGPIPE, so a build whose log outgrew the cap died partway and
 * reported a failure it never had. And the cut was on a byte, so a cap landing inside a multi-byte
 * character turned it into U+FFFD.
 */

import { describe, expect, test } from "bun:test";
import { forward } from "../src/process-output.ts";
import { runCommand } from "../src/process.ts";
import { eventually } from "./wait.ts";

const sandbox = { cwd: process.cwd(), timeoutMs: 10_000, maxOutputBytes: 1000, env: { PATH: process.env.PATH ?? "" } };

/** Prints far past the cap on stdout, then proves it survived by writing to stderr. */
const LOUD_THEN_DONE = ["sh", "-c", 'i=0; while [ $i -lt 3000 ]; do echo "line $i"; i=$((i+1)); done; echo finished >&2'];

describe("past the cap", () => {
  test("the command keeps running to the end instead of dying on a closed pipe", async () => {
    const result = await runCommand(LOUD_THEN_DONE, sandbox);

    expect(result.exitCode).toBe(0);
    expect(result.stderr.trim()).toBe("finished");
    expect(result.truncated).toBe(true);
    expect(new TextEncoder().encode(result.stdout).byteLength).toBeLessThanOrEqual(1000);
    expect(result.stdout).toStartWith("line 0\n");
  });

  test("a cap inside a multi-byte character drops it rather than corrupting it", async () => {
    // "é" is two bytes, so a 3-byte cap lands in the middle of the second one.
    const result = await runCommand(["printf", "ééé"], { ...sandbox, maxOutputBytes: 3 });

    expect(result.stdout).toBe("é");
    expect(result.stdout).not.toContain("�");
    expect(result.truncated).toBe(true);
  });

  test("output under the cap is whole and not marked truncated", async () => {
    const result = await runCommand(["printf", "ééé"], sandbox);

    expect(result.stdout).toBe("ééé");
    expect(result.truncated).toBe(false);
  });
});

describe("onOutput", () => {
  test("every chunk arrives, in order, and nothing is held in the result", async () => {
    const seen: string[] = [];
    const result = await runCommand(LOUD_THEN_DONE, {
      ...sandbox,
      onOutput: (stream, text) => seen.push(stream === "stdout" ? text : `<err:${text}>`),
    });

    const stdout = seen.filter((chunk) => !chunk.startsWith("<err:")).join("");
    expect(stdout.split("\n").filter(Boolean)).toHaveLength(3000);
    expect(seen.join("")).toContain("<err:finished\n>");
    expect(result.stdout).toBe("");
    expect(result.exitCode).toBe(0);
  });
});

/** A pipe with `pieces` of a megabyte ready in it, that stays open after them unless `closes`. */
function pipe(pieces: number, o: { closes?: boolean; made?: (piece: Uint8Array) => void; size?: number } = {}): ReadableStream<Uint8Array> {
  let left = pieces;
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (left === 0) return o.closes ? controller.close() : new Promise(() => {});
        left -= 1;
        const piece = new Uint8Array(o.size ?? 1024 * 1024).fill(97);
        o.made?.(piece);
        controller.enqueue(piece);
      },
    },
    { highWaterMark: 0 },
  );
}
const never = new Promise<void>(() => {});

describe("a command that prints without end", () => {
  test("what was handed on is let go of while the command still runs", async () => {
    // It was held until the command ended: ten seconds of `yes` took five gigabytes, and the daemon with them.
    const made: WeakRef<Uint8Array>[] = [];
    let taken = 0;
    void forward(pipe(48, { made: (piece) => made.push(new WeakRef(piece)) }), (text) => (taken += text.length), never);
    await eventually(() => taken === 48 * 1024 * 1024);
    await eventually(() => {
      Bun.gc(true);
      return made.filter((piece) => piece.deref() !== undefined).length <= 4;
    });
  });

  test("everything else gets its turn while its output is worked on", async () => {
    let beats = 0;
    const beat = setInterval(() => (beats += 1), 1);
    const pieces: number[] = [];
    await forward(
      pipe(1, { closes: true }),
      (text) => {
        pieces.push(text.length);
        // What a search for credentials costs in short lines: a megabyte is a hundred milliseconds and more.
        for (const until = performance.now() + text.length / 8_000; performance.now() < until; );
      },
      never,
    );
    clearInterval(beat);
    expect(pieces.reduce((sum, length) => sum + length, 0)).toBe(1024 * 1024);
    expect(beats).toBeGreaterThanOrEqual(3);
  });

  test("a character of two halves is never cut in the middle", async () => {
    const pieces: string[] = [];
    const text = `a${"😀".repeat(20_000)}`;
    const bytes = new TextEncoder().encode(text);
    const one = new ReadableStream<Uint8Array>({ start: (controller) => (controller.enqueue(bytes), controller.close()) });
    await forward(one, (piece) => pieces.push(piece), never);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join("")).toBe(text);
    expect(pieces.filter((piece) => /[\uD800-\uDBFF]$/.test(piece))).toEqual([]);
  });

  test("what was in the pipe when it ended is all read, though taking it in takes longer than that", async () => {
    let taken = 0;
    await forward(
      pipe(12, { size: 100_000 }),
      (text) => {
        taken += text.length;
        for (const until = performance.now() + 2; performance.now() < until; );
      },
      Promise.resolve(),
    );
    expect(taken).toBe(1_200_000);
  });

  test("and what the pipe hands over a moment after it", async () => {
    // Five goes at it: on a busy machine the five milliseconds may be thirty.
    const said: string[] = [];
    for (let go = 0; go < 5; go += 1) {
      let pieces = 0;
      let text = "";
      const late = new ReadableStream<Uint8Array>(
        { pull: (controller) => ((pieces += 1) > 1 ? controller.close() : new Promise((resolve) => setTimeout(() => resolve(controller.enqueue(new TextEncoder().encode("late"))), 5))) },
        { highWaterMark: 0 },
      );
      await forward(late, (piece) => (text += piece), Promise.resolve());
      said.push(text);
    }
    expect(said).toContain("late");
  });

  test("a program it left running that says a word now and then does not hold the call either", async () => {
    let said = 0;
    const server = new ReadableStream<Uint8Array>(
      { pull: (controller) => new Promise((resolve) => setTimeout(() => resolve(controller.enqueue(new TextEncoder().encode(`${(said += 1)}\n`))), 4)) },
      { highWaterMark: 0 },
    );
    await forward(server, () => {}, Promise.resolve());
    expect(said).toBeLessThan(40);
  });

  test("a program it left running that prints for ever does not hold the call, and is read slowly from then on", async () => {
    let made = 0;
    let taken = 0;
    await forward(pipe(100_000, { made: () => (made += 1) }), (text) => (taken += text.length), Promise.resolve());
    expect(taken).toBeLessThan(8 * 1024 * 1024);
    const then = made;
    for (let turn = 0; turn < 200; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(made - then).toBeLessThan(20);
  });
});
