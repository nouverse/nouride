/**
 * What waits for an admin's yes is listed oldest first, and two saved in one millisecond by name. They were in the
 * folder's own order then, which Linux does not keep: the suite saw the list change order between two machines.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pendingOf } from "@/modules/memory/knowledge/files.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function waiting(root: string, name: string, savedAt: number): void {
  writeFileSync(join(root, "house", ".pending", name), "a line\n");
  writeFileSync(join(root, "house", ".pending", `${name}.why.json`), JSON.stringify({ title: name, savedAt, agent: "nouva", from: "a test" }));
}

test("oldest first, and one millisecond's by name, whatever order they were written in", () => {
  const root = mkdtempSync(join(tmpdir(), "pending-order-"));
  dirs.push(root);
  mkdirSync(join(root, "house", ".pending"), { recursive: true });
  // Written in the order a listing might hand back: the newest first, the two of one millisecond the wrong way round.
  waiting(root, "late.txt", 3);
  waiting(root, "gate.jpg.line.txt", 2);
  waiting(root, "door.jpg.line.txt", 2);
  waiting(root, "first.txt", 1);
  expect(pendingOf(root, "house").map((one) => one.path)).toEqual(["first.txt", "door.jpg.line.txt", "gate.jpg.line.txt", "late.txt"]);
});
