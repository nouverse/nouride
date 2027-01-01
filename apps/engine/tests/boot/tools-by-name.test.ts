/**
 * The tools that followed the daemon are written onto each agent's own list once (`boot/tools-by-name.ts`): an
 * install that updates goes on holding what it held, and a tool a person turns off afterwards stays off. Each case is
 * a folder of packs as a real install has them, loaded by the real loader after the step ran.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { nameHandedTools, ONCE_HANDED, withHandedTools } from "@/boot/tools-by-name.ts";
import type { StateName, StateRows } from "@/commons/daemon-state.store.ts";
import { tempDir } from "../temp-dirs.ts";

const rows = (): StateRows & { kept: Map<string, string> } => {
  const kept = new Map<string, string>();
  return { kept, get: (name: StateName) => kept.get(name) ?? null, set: (name: StateName, value: string) => void kept.set(name, value) };
};

/** An install's agents folder, each pack with its `config.toml` as given and the files a pack needs to load. */
function install(packs: Record<string, string>): string {
  const agentsDir = join(tempDir("tools-by-name"), "agents");
  for (const [id, toml] of Object.entries(packs)) {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "config.toml"), toml);
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# IDENTITY\n- Name: ${id}\n`);
  }
  return agentsDir;
}
const text = (agentsDir: string, id: string) => readFileSync(join(agentsDir, id, "config.toml"), "utf8");
/** What the real loader reads as the agent's list after the step. */
const loaded = async (agentsDir: string, id: string) =>
  (await AgentRegistry.create({ agentsDir, llmDefaults: { provider: "p", model: "m", maxTokens: 1000, temperature: 0.5 }, knownProviders: ["p", "anthropic"] })).get(id)?.config.tools;

const LISTED = `# my coder
[llm]
provider = "anthropic"   # the big one
model = "claude"

[tools]
enabled = ["read", "exec"]
approval_required = ["exec"]
`;

describe("the first start on this build", () => {
  test("a list with a tool gains the eight it lacks, an empty list the two, and the rest of the file is as it was", async () => {
    const agentsDir = install({
      coder: LISTED,
      partly: '[llm]\nprovider = "p"\nmodel = "m"\n\n[tools]\nenabled = ["read", "notes", "ask_agent"]\n',
      bare: '[llm]\nprovider = "p"\nmodel = "m"\n\n[tools]\nenabled = []\n',
    });
    const state = rows();
    expect((await nameHandedTools({ agentsDir, state, now: () => 7 })).sort()).toEqual(["bare", "coder", "partly"]);

    expect((await loaded(agentsDir, "coder"))?.enabled).toEqual(["read", "exec", ...ONCE_HANDED]);
    // What it had named already is not named twice, and keeps its place.
    expect((await loaded(agentsDir, "partly"))?.enabled).toEqual(["read", "notes", "ask_agent", "attachment_read", "mission", "work", "schedule", "persona", "skill_root"]);
    // An agent with no tool was handed two all the same, and holds those two.
    expect((await loaded(agentsDir, "bare"))?.enabled).toEqual(["ask_agent", "attachment_read"]);
    // The person's own lines stay: the comments, the other tables, the other keys of the table.
    expect(text(agentsDir, "coder")).toContain('# my coder\n[llm]\nprovider = "anthropic"   # the big one');
    expect((await loaded(agentsDir, "coder"))?.approvalRequired).toEqual(["exec"]);
    expect(JSON.parse(state.kept.get("tools-by-name")!)).toEqual({ at: 7, failed: [] });
  });

  test("a list that is every tool, and a pack that spells none out, hold them already and are left as they are", async () => {
    const every = '[llm]\nprovider = "p"\nmodel = "m"\n\n[tools]\nenabled = ["*"]\n';
    const defaults = '[llm]\nprovider = "p"\nmodel = "m"\n';
    const agentsDir = install({ every, defaults });
    expect(await nameHandedTools({ agentsDir, state: rows() })).toEqual([]);
    expect(text(agentsDir, "every")).toBe(every);
    expect(text(agentsDir, "defaults")).toBe(defaults);
    const held = [(await loaded(agentsDir, "every"))!.enabled, (await loaded(agentsDir, "defaults"))!.enabled];
    for (const list of held) expect(ONCE_HANDED.filter((name) => !list.includes(name))).toEqual([]);
  });
});

describe("after it", () => {
  test("a second start writes nothing, and a tool a person turned off stays off", async () => {
    const agentsDir = install({ coder: LISTED });
    const state = rows();
    await nameHandedTools({ agentsDir, state });
    const once = text(agentsDir, "coder");
    expect(await nameHandedTools({ agentsDir, state })).toEqual([]);
    expect(text(agentsDir, "coder")).toBe(once);

    // The person turns `mission` off on the Tools tab, which writes the list without it.
    writeFileSync(join(agentsDir, "coder", "config.toml"), once.replace('"mission", ', ""));
    expect(await nameHandedTools({ agentsDir, state })).toEqual([]);
    expect((await loaded(agentsDir, "coder"))?.enabled).not.toContain("mission");
    expect((await loaded(agentsDir, "coder"))?.enabled).toContain("work");
  });

  test("a pack that could not be written is tried again at the next start, alone; the others are not written twice", async () => {
    const agentsDir = install({ coder: LISTED, locked: LISTED });
    // A folder nothing can be written in: the edit's own lock file and the new text both fail there.
    chmodSync(join(agentsDir, "locked"), 0o555);
    const state = rows();
    try {
      expect(await nameHandedTools({ agentsDir, state })).toEqual(["coder"]);
      expect(JSON.parse(state.kept.get("tools-by-name")!).failed).toEqual(["locked"]);
      expect(text(agentsDir, "locked")).toBe(LISTED);
    } finally {
      chmodSync(join(agentsDir, "locked"), 0o755);
    }
    // Meanwhile the person turned one off for the agent that was written.
    writeFileSync(join(agentsDir, "coder", "config.toml"), text(agentsDir, "coder").replace('"notes", ', ""));
    expect(await nameHandedTools({ agentsDir, state })).toEqual(["locked"]);
    expect((await loaded(agentsDir, "locked"))?.enabled).toContain("mission");
    expect((await loaded(agentsDir, "coder"))?.enabled).not.toContain("notes");
    expect(JSON.parse(state.kept.get("tools-by-name")!).failed).toEqual([]);
  });

  test("a file that does not parse is left for the loader to say so", () => {
    const broken = "[tools\nenabled = [";
    expect(withHandedTools(broken)).toBe(broken);
  });

  test("a file nobody can read does not stop the start either, and its pack is tried again: a pipe, or one of somebody else's", async () => {
    for (const how of ["pipe", ...(process.getuid?.() === 0 ? [] : ["closed"])]) {
      const agentsDir = install({ broken: LISTED, coder: LISTED });
      const [state, file] = [rows(), join(agentsDir, "broken", "config.toml")];
      if (how === "closed") chmodSync(file, 0);
      else {
        rmSync(file);
        spawnSync("mkfifo", [file]);
      }
      expect([how, await nameHandedTools({ agentsDir, state })]).toEqual([how, ["coder"]]);
      expect(JSON.parse(state.kept.get("tools-by-name")!).failed).toEqual(["broken"]);
      rmSync(file);
      writeFileSync(file, LISTED);
      expect(await nameHandedTools({ agentsDir, state })).toEqual(["broken"]);
    }
  });
});
