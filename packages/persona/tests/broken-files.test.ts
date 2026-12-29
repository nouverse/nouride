/**
 * A file somebody else owns, a pipe, one as long as the disk: in an agent's pack, the skills' pool or the connectors'
 * library, each stops only what is its own. A pipe in one pack kept the daemon from starting at all, and one skill
 * nobody could read took every agent down with it.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AgentRegistry, backupAgents, readMcpLibrary } from "../src/index.ts";

let root = "";
let agentsDir = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nr-broken-files-"));
  agentsDir = join(root, "agents");
  for (const id of ["fern", "nova"]) {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# IDENTITY\n- Name: ${id}\n`);
    writeFileSync(join(agentsDir, id, "MEMORY.md"), `What ${id} keeps.\n`);
  }
  for (const skill of ["one", "two"]) {
    mkdirSync(join(agentsDir, "skills", skill), { recursive: true });
    writeFileSync(join(agentsDir, "skills", skill, "SKILL.md"), `---\nname: ${skill}\ndescription: A skill.\n---\n\nText.\n`);
  }
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** How a file is broken, and what its reader says of it. Root reads what is closed to everybody. */
const BROKEN: [string, string, (path: string) => void][] = [
  ["a pipe", "is a pipe and no file", (path) => void spawnSync("mkfifo", [path])],
  ["as long as a disk", "is 1.0GB, more than the 16.0MB read at once", (path) => (writeFileSync(path, "x = 1\n"), truncateSync(path, 1024 * 1024 * 1024))],
  ...(process.getuid?.() === 0 ? [] : [["somebody else's", "permission denied", (path) => (writeFileSync(path, "x = 1\n"), chmodSync(path, 0))] as [string, string, (path: string) => void]]),
];
const breakAt = (path: string, how: (path: string) => void) => {
  rmSync(path, { force: true });
  how(path);
};
const loaded = async () => {
  const registry = await AgentRegistry.create({ agentsDir, llmDefaults: { provider: "anthropic", model: "m", maxTokens: 8192, temperature: 0.7 } });
  return { agents: registry.all().map((agent) => `${agent.config.id}: ${agent.skills.map((skill) => skill.name).join(" ")}`).sort(), failed: registry.loadFailures() };
};

describe.each(BROKEN)("a file that is %s", (_, said, how) => {
  test.each(["MEMORY.md", "SOUL.md", "config.toml", "skills.toml", "mcp.toml"])("in a pack, its %s: that agent does not load and says why, and the other does", async (name) => {
    breakAt(join(agentsDir, "nova", name), how);
    expect(await loaded()).toEqual({ agents: ["fern: one two"], failed: [{ id: "nova", error: expect.stringContaining(said) }] });
  });

  test("a skill's: every agent loads, without that skill", async () => {
    breakAt(join(agentsDir, "skills", "one", "SKILL.md"), how);
    expect(await loaded()).toEqual({ agents: ["fern: two", "nova: two"], failed: [] });
  });

  test("the connectors' library: every agent loads, and the library says what is wrong with it until it is put right", async () => {
    const library = join(agentsDir, "mcp.toml");
    breakAt(library, how);
    expect(await loaded()).toEqual({ agents: ["fern: one two", "nova: one two"], failed: [] });
    expect(await readMcpLibrary(agentsDir)).toEqual({ servers: [], error: expect.stringContaining(said) });
    rmSync(library);
    expect(await readMcpLibrary(agentsDir)).toEqual({ servers: [] });
  });

  test("the packs' backup: the other files are copied, and that one stays as it was last copied", async () => {
    const backup = (now: number) => backupAgents({ agentsDir, dataDir: join(root, "data"), keep: 1, now: () => now });
    const copies = () => {
      const [only, ...more] = readdirSync(join(root, "data/backups/agents"));
      expect(more).toEqual([]);
      const at = (id: string, name: string) => join(root, "data/backups/agents", only!, id, name);
      return ["fern", "nova"].map((id) => [id, readFileSync(at(id, "MEMORY.md"), "utf8"), existsSync(at(id, "SOUL.md"))]);
    };
    await backup(1_000_000);
    breakAt(join(agentsDir, "nova", "MEMORY.md"), how);
    // One that was never copied has nothing to stay as.
    breakAt(join(agentsDir, "nova", "SOUL.md"), how);
    writeFileSync(join(agentsDir, "fern", "MEMORY.md"), "What fern keeps now.\n");
    // The one before it goes each time: what could not be read is in the new one, twice over.
    for (const now of [100_000_000, 200_000_000]) {
      expect(await backup(now)).toMatchObject({ agents: 2, files: 4 });
      expect(copies()).toEqual([["fern", "What fern keeps now.\n", false], ["nova", "What nova keeps.\n", false]]);
    }
  });
});
