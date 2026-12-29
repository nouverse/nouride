/**
 * A built-in skill given a new name keeps the switches set on its old one (`boot/skill-names.ts`): an agent that had
 * it off has it off after the update, and so does an install that had it off for everyone. Each case is a folder of
 * packs as a real install has them, loaded by the real loader with the skills this build ships after the step ran.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentRegistry, RENAMED_SKILLS, underNewNames } from "@nouride/persona";
import { carryRenamedSkills } from "@/boot/skill-names.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { tempDir } from "../temp-dirs.ts";

const SHIPPED = join(import.meta.dir, "../../../../content/skills");
const [OLD, NOW] = Object.entries(RENAMED_SKILLS)[0] as [string, string];
const CONFIG = '# my box\n[daemon]\nlog_level = "info"   # as it was\n';

/** An install: its agents, each with the `skills.toml` given (none where null), and its own `config.toml`. */
function install(packs: Record<string, string | null>, config = CONFIG) {
  const root = tempDir("skill-names");
  const agentsDir = join(root, "agents");
  for (const [id, states] of Object.entries(packs)) {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "config.toml"), '[llm]\nprovider = "p"\nmodel = "m"\n');
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# IDENTITY\n- Name: ${id}\n`);
    if (states !== null) writeFileSync(join(agentsDir, id, "skills.toml"), states);
  }
  const configPath = join(root, "config.toml");
  writeFileSync(configPath, config);
  return { agentsDir, configPath, config: readConfigText(config, configPath) };
}
const states = (agentsDir: string, id: string) => readFileSync(join(agentsDir, id, "skills.toml"), "utf8");
/** The skills the real loader gives the agent after the step, with the ones this build ships. */
const carried = async (box: ReturnType<typeof install>, id: string) =>
  (await AgentRegistry.create({ agentsDir: box.agentsDir, builtinSkillsDir: SHIPPED, llmDefaults: { provider: "p", model: "m", maxTokens: 1000, temperature: 0.5 }, knownProviders: ["p"], skillsOffGlobally: () => box.config.skills.off }))
    .get(id)
    ?.skills.map((skill) => skill.name) ?? [];

describe("the skill that was renamed", () => {
  test("is one this build ships under its new name, and not under its old one", () => {
    expect(existsSync(join(SHIPPED, NOW, "SKILL.md"))).toBe(true);
    expect(existsSync(join(SHIPPED, OLD))).toBe(false);
  });

  test("an agent that had it off has it off after the update; one that never chose carries it", async () => {
    const box = install({ off: `[skills]\n${OLD} = false\nnouclip = false\n`, plain: null });
    // Without the step the old name matches nothing, and the agent carries the skill again.
    expect(await carried(box, "off")).toContain(NOW);

    expect(await carryRenamedSkills(box)).toEqual({ agents: ["off"], everyone: false });
    expect(states(box.agentsDir, "off")).toContain(`${NOW} = false`);
    expect(states(box.agentsDir, "off")).toContain("nouclip = false");
    expect(states(box.agentsDir, "off")).not.toContain(OLD);
    expect(await carried(box, "off")).not.toContain(NOW);
    expect(await carried(box, "plain")).toContain(NOW);
    // An agent with no switch of its own still has no file: a missing one is every skill on.
    expect(existsSync(join(box.agentsDir, "plain", "skills.toml"))).toBe(false);
  });

  test("a switch already set on the new name stays, and one set on is carried as on", async () => {
    const box = install({ both: `[skills]\n${OLD} = false\n${NOW} = true\n`, on: `[skills]\n${OLD} = true\n` });
    expect((await carryRenamedSkills(box)).agents.sort()).toEqual(["both", "on"]);
    expect(states(box.agentsDir, "both")).toContain(`${NOW} = true`);
    expect(states(box.agentsDir, "both")).not.toContain(OLD);
    expect(states(box.agentsDir, "on")).toContain(`${NOW} = true`);
    expect(await carried(box, "both")).toContain(NOW);
  });

  test("an install that had it off for every agent has it off for every agent, and the rest of its config is as it was", async () => {
    const box = install({ nouva: null }, `${CONFIG}\n[skills]\noff = ["${OLD}", "nouclip"]   # not here\n`);
    expect(await carried(box, "nouva")).toContain(NOW);

    expect(await carryRenamedSkills(box)).toEqual({ agents: [], everyone: true });
    const written = readFileSync(box.configPath, "utf8");
    expect(written).toContain('# my box\n[daemon]\nlog_level = "info"   # as it was');
    expect(readConfigText(written, box.configPath).skills.off).toEqual([NOW, "nouclip"]);
    expect(written).not.toContain(OLD);
    // The running daemon's own list follows the file: the packs load from it next.
    expect(box.config.skills.off).toEqual([NOW, "nouclip"]);
    expect(await carried(box, "nouva")).not.toContain(NOW);
    expect(await carried(box, "nouva")).not.toContain("nouclip");
  });

  test("a second start writes nothing, and a skill a person switched back on stays on", async () => {
    const box = install({ off: `[skills]\n${OLD} = false\n` }, `${CONFIG}\n[skills]\noff = ["${OLD}"]\n`);
    await carryRenamedSkills(box);
    const once = { states: states(box.agentsDir, "off"), config: readFileSync(box.configPath, "utf8"), at: statSync(join(box.agentsDir, "off", "skills.toml")).mtimeMs };
    expect(await carryRenamedSkills(box)).toEqual({ agents: [], everyone: false });
    expect(states(box.agentsDir, "off")).toBe(once.states);
    expect(statSync(join(box.agentsDir, "off", "skills.toml")).mtimeMs).toBe(once.at);
    expect(readFileSync(box.configPath, "utf8")).toBe(once.config);

    // The person switches it on again on the Skills tab, which writes the new name.
    writeFileSync(join(box.agentsDir, "off", "skills.toml"), once.states.replace(`${NOW} = false`, `${NOW} = true`));
    expect((await carryRenamedSkills(box)).agents).toEqual([]);
    expect(states(box.agentsDir, "off")).toContain(`${NOW} = true`);
  });

  test("a skill of the install's own pool that still has the old name keeps its switch, and the built-in gets the same", async () => {
    const box = install({ off: `[skills]\n${OLD} = false\n` }, `${CONFIG}\n[skills]\noff = ["${OLD}"]\n`);
    mkdirSync(join(box.agentsDir, "skills", OLD), { recursive: true });
    writeFileSync(join(box.agentsDir, "skills", OLD, "SKILL.md"), `---\nname: ${OLD}\ndescription: our own way with documents\n---\nbody\n`);
    await carryRenamedSkills(box);
    expect(states(box.agentsDir, "off")).toContain(`${OLD} = false`);
    expect(states(box.agentsDir, "off")).toContain(`${NOW} = false`);
    expect(box.config.skills.off).toEqual([OLD, NOW].sort());
    // And once more changes nothing: the old name is theirs to keep.
    expect(await carryRenamedSkills(box)).toEqual({ agents: [], everyone: false });
  });

  test("a pack that cannot be written does not stop the start, and is written at the next one", async () => {
    const box = install({ locked: `[skills]\n${OLD} = false\n`, fine: `[skills]\n${OLD} = false\n` });
    // A folder nothing can be written in: the edit's own lock file and the new text both fail there.
    chmodSync(join(box.agentsDir, "locked"), 0o555);
    try {
      expect((await carryRenamedSkills(box)).agents).toEqual(["fine"]);
      expect(states(box.agentsDir, "locked")).toContain(OLD);
    } finally {
      chmodSync(join(box.agentsDir, "locked"), 0o755);
    }
    expect((await carryRenamedSkills(box)).agents).toEqual(["locked"]);
    expect(await carried(box, "locked")).not.toContain(NOW);
  });

  test("a switch on a name that was never renamed is left alone", () => {
    expect(underNewNames({ nouclip: false, "k8s-debug": true })).toEqual({ nouclip: false, "k8s-debug": true });
    expect(underNewNames({ [OLD]: false })).toEqual({ [NOW]: false });
  });

  test("a file nobody can read stops neither the start nor the switch of the next agent: a pipe, or one of somebody else's", async () => {
    for (const how of ["pipe", ...(process.getuid?.() === 0 ? [] : ["closed"])]) {
      const box = install({ broken: `[skills]\n${OLD} = false\n`, off: `[skills]\n${OLD} = false\n` });
      const file = join(box.agentsDir, "broken", "skills.toml");
      if (how === "closed") chmodSync(file, 0);
      else {
        rmSync(file);
        spawnSync("mkfifo", [file]);
      }
      expect([how, await carryRenamedSkills(box)]).toEqual([how, { agents: ["off"], everyone: false }]);
      expect(states(box.agentsDir, "off")).toContain(`${NOW} = false`);
    }
  });
});
