/**
 * A skill of several files that could not all be written (`skill-writer.ts`): the pool is left as it was. A new one was
 * listed without its files and refused as already there on the next try; an improvement was left half old, half new.
 *
 * A folder standing where a file goes is what makes a write fail here, as a full disk does.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { updateExistingSkill, writeNewSkill } from "../src/skill-writer.ts";

let agentsDir: string;
beforeEach(() => {
  agentsDir = mkdtempSync(join(tmpdir(), "half-skill-"));
});
afterEach(() => rmSync(agentsDir, { recursive: true, force: true }));

const root = () => join(agentsDir, "skills", "wake-pc");
const doc = { name: "wake-pc", description: "Wake the PC", body: "Run the script." };
const files = [
  { path: "scripts/wake.py", content: "print('new')\n" },
  { path: "references/hosts.md", content: "new hosts\n" },
];
const read = (path: string) => readFileSync(join(root(), path), "utf8");

describe("a new skill whose files could not all be written", () => {
  test("leaves no folder, and the next try makes it", async () => {
    // A file and then another under it: the first is written, the second cannot be.
    const clash = [...files, { path: "scripts/wake.py/under", content: "z" }];
    await expect(writeNewSkill(agentsDir, { ...doc, installed: true, files: clash })).rejects.toThrow();
    expect(existsSync(root())).toBe(false);
    expect((await writeNewSkill(agentsDir, { ...doc, files })).ok).toBe(true);
    expect(read("references/hosts.md")).toBe("new hosts\n");
  });

  test("leaves a folder that was there before with only what it held", async () => {
    mkdirSync(join(root(), "references", "hosts.md"), { recursive: true });
    writeFileSync(join(root(), "notes.txt"), "mine");
    await expect(writeNewSkill(agentsDir, { ...doc, files })).rejects.toThrow();
    expect(read("notes.txt")).toBe("mine");
    expect(statSync(join(root(), "references", "hosts.md")).isDirectory()).toBe(true);
    expect(existsSync(join(root(), "scripts"))).toBe(false);
    expect(existsSync(join(root(), "SKILL.md"))).toBe(false);
  });
});

describe("an improvement that could not all be written", () => {
  test("leaves the skill as it was", async () => {
    await writeNewSkill(agentsDir, { ...doc, files: [{ path: "scripts/wake.py", content: "print('old')\n" }, { path: "templates/old.md", content: "old\n" }] });
    const before = read("SKILL.md");
    mkdirSync(join(root(), "references", "hosts.md"), { recursive: true });
    const improved = { ...doc, body: "Run it twice.", files: [...files.slice(0, 1), { path: "templates/new.md", content: "new\n" }, files[1]!], removeFiles: ["templates/old.md"] };
    await expect(updateExistingSkill(agentsDir, improved)).rejects.toThrow();
    expect(read("SKILL.md")).toBe(before);
    expect(read("scripts/wake.py")).toBe("print('old')\n");
    expect(statSync(join(root(), "scripts/wake.py")).mode & 0o777).toBe(0o755);
    expect(read("templates/old.md")).toBe("old\n");
    expect(existsSync(join(root(), "templates/new.md"))).toBe(false);
  });
});
