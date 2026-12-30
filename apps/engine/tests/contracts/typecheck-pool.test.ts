/**
 * How `lint:types` shares a machine: as many projects at once as fit into its memory, and a heap for each that the largest
 * fits into. With neither, the check of the engine ran out of memory on a machine with 8 GB on some runs and not on others.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { jobsThatFit, LONG_POLES, tscEnv } from "../../../../scripts/typecheck-pool.ts";

const PROJECTS = [...Object.keys(LONG_POLES), "apps/cli", "packages/gateways", "packages/llm"];

describe("the projects checked at once", () => {
  test("are as many as there are cores, while the largest fit beside each other", () => {
    // Four cores and what an 8 GB machine has free: the engine, the dashboard's two and one more.
    expect(jobsThatFit(PROJECTS, 4, 6_700)).toBe(4);
    expect(jobsThatFit(PROJECTS, 16, 64_000)).toBe(PROJECTS.length);
    expect(jobsThatFit(PROJECTS, 4, 5_000)).toBe(3);
    expect(jobsThatFit(PROJECTS, 4, 3_000)).toBe(1);
  });

  test("are never none: a machine too small for the engine says so by failing, and does not wait for ever", () => {
    expect(jobsThatFit(PROJECTS, 2, 900)).toBe(1);
  });
});

describe("the heap of each", () => {
  /** What Node says it may use, in MB, started with this environment. */
  const heapOf = (env: NodeJS.ProcessEnv): number =>
    Number(spawnSync("node", ["-p", "require('v8').getHeapStatistics().heap_size_limit / 1048576"], { encoding: "utf8", env: tscEnv(env) }).stdout);

  test.skipIf(spawnSync("node", ["-v"]).status !== 0)("holds the largest project on any machine, and is what somebody asked for where they did", () => {
    const { NODE_OPTIONS: _, ...env } = process.env;
    expect(heapOf(env)).toBeGreaterThan(1.2 * Math.max(...Object.values(LONG_POLES)));
    expect(heapOf(env)).toBeLessThan(3_500);
    expect(heapOf({ ...env, NODE_OPTIONS: "--max-old-space-size=5000" })).toBeGreaterThan(4_999);
  });

  test("is handed to every `tsc`", () => {
    expect(readFileSync(join(import.meta.dir, "../../../../scripts/check-types.ts"), "utf8")).toMatch(/"tsc"[^;]*env: tscEnv\(process\.env\)/);
  });
});
