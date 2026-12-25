/**
 * Whether an agent would load with a changed `config.toml`, asked before the change is made (`problemWith`): the words a
 * reload would refuse it with, and nothing written, loaded or put in the running agent's place by asking.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LoadedAgent } from "@nouride/shared";
import { removePath, writeTextFile } from "@nouride/runtime";
import { AgentRegistry } from "../src/registry.ts";

const PACK = '[llm]\nmodel = "m-2"\n';
let agentsDir: string;
let registry: AgentRegistry;
let asked: LoadedAgent[] = [];

beforeAll(async () => {
  agentsDir = mkdtempSync(join(tmpdir(), "nouride-pack-problem-"));
  await writeTextFile(join(agentsDir, "nox", "IDENTITY.md"), "# Nox\n");
  await writeTextFile(join(agentsDir, "nox", "config.toml"), PACK);
  registry = await AgentRegistry.create({
    agentsDir,
    llmDefaults: { provider: "main", model: "m-1", maxTokens: 0, temperature: 0.7 },
    refuse: (agent) => {
      asked.push(agent);
      return agent.config.llm.provider === "gone" ? "no provider is called gone here" : null;
    },
  });
});
afterAll(() => removePath(agentsDir));

describe("a pack's settings, before they are saved", () => {
  test("one that loads has no problem", () => {
    expect(registry.problemWith("nox", '[llm]\nmodel = "m-3"\n')).toBeNull();
  });

  test("a value the pack's reader refuses, a text that is no TOML, and what this install refuses: each in its own words", () => {
    expect(registry.problemWith("nox", '[agent]\napprovals = "never"\n')).toContain("approvals");
    expect(registry.problemWith("nox", "[llm\n")).toBeTruthy();
    asked = [];
    expect(registry.problemWith("nox", '[llm]\nprovider = "gone"\n')).toBe("no provider is called gone here");
    // Asked of the agent as it would be, not as it is.
    expect(asked.map((agent) => [agent.config.id, agent.config.llm.provider])).toEqual([["nox", "gone"]]);
  });

  test("an agent that is not there", () => {
    expect(registry.problemWith("nobody", PACK)).toBe('no agent "nobody"');
  });

  test("asking changes neither the file nor the agent that is running", () => {
    registry.problemWith("nox", '[llm]\nmodel = "m-9"\n');
    expect(readFileSync(join(agentsDir, "nox", "config.toml"), "utf8")).toBe(PACK);
    expect(registry.get("nox")?.config.llm.model).toBe("m-2");
  });
});
