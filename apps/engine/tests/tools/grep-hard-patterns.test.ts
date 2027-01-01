/**
 * `grep` with a pattern of a model's making that has too many ways to match. The daemon has one thread, and a regular
 * expression runs in it to its end: `(\\w+\\s*)+=` over a file of ordinary sentences stopped every chat and page.
 */

import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { removePath } from "@nouride/runtime";
import type { ToolContext } from "@nouride/shared";
import { grepTool } from "@/modules/tools/builtins/search.ts";
import { tempDir } from "../helpers.ts";

const PATTERN = String.raw`(\w+\s*)+=`;
const LINES = 120_000;
let root: string;

beforeAll(() => {
  root = tempDir("grep-hard");
  const line = "the quick brown fox jumps over the lazy dog and comes back again to have a second look\n";
  writeFileSync(join(root, "long.txt"), `${line.repeat(LINES)}and here it is = 1\n`);
});
afterAll(() => removePath(root));

const search = (args: Record<string, unknown>, signal = new AbortController().signal) =>
  grepTool.execute({ path: "long.txt", ...args }, { agentId: "nova", workspaceDir: root, agentDir: root, workspaceRoots: [root], signal } as unknown as ToolContext);

/** A search, and the longest that everything else waited in one go, as a part of all it took: a quick machine is done in few turns. */
async function searchBeside(args: Record<string, unknown>) {
  const turns = [performance.now()];
  const timer = setInterval(() => turns.push(performance.now()), 1);
  const result = await search(args);
  clearInterval(timer);
  turns.push(performance.now());
  const waited = Math.max(...turns.slice(1).map((at, i) => at - turns[i]!));
  return { result, longest: waited / (turns.at(-1)! - turns[0]!) };
}

test("finds what is there, and everything else gets its turn meanwhile", async () => {
  const { result, longest } = await searchBeside({ pattern: PATTERN });

  expect(result.isError).toBe(false);
  expect(result.content).toContain(`long.txt:${LINES + 1}: and here it is = 1`);
  expect(longest).toBeLessThan(0.8);
});

test("a search with nothing hard in it gives others their turn too", async () => {
  const { result, longest } = await searchBeside({ patterns: ["fox.*zz1", "dog.*zz2", "brown.*zz3", "back.*zz4", "here it is"] });

  expect(result.content).toContain(`long.txt:${LINES + 1}: and here it is = 1`);
  expect(longest).toBeLessThan(0.95);
});

test("ends with the turn it belongs to", async () => {
  const turn = new AbortController();
  setTimeout(() => turn.abort(), 1);
  const result = await search({ pattern: PATTERN }, turn.signal);

  expect([result.isError, result.content]).toEqual([true, "Stopped before the search was over."]);
});

test("one that refers back to a group is turned down in words that say what to do", async () => {
  const result = await search({ patterns: ["fox", String.raw`(\w+) \1`] });

  expect(result.isError).toBe(true);
  expect(result.content).toBe("`(\\w+) \\1` cannot be searched for: `\\1` refers back to what a group found, which `grep` does not do: write out what to look for.");
});
