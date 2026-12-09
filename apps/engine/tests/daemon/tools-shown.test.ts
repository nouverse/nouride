/**
 * A tool a later release adds: on for an agent with every tool, off and marked new for an agent whose list a person
 * picked, until its Tools tab saves (`setup/tools-shown.ts`). What is new is what the daemon offers that the list
 * neither names nor was last shown with; the lists brought forward at a start are taken as shown with that build's tools.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BUILTIN_TOOLS } from "@nouride/persona";
import { nameHandedTools } from "@/boot/tools-by-name.ts";
import type { StateName, StateRows } from "@/commons/daemon-state.store.ts";
import { newToolsFor, rememberShown } from "@/modules/setup/tools-shown.ts";
import { tempDir } from "../temp-dirs.ts";

const rows = (): StateRows => {
  const kept = new Map<string, string>();
  return { get: (name: StateName) => kept.get(name) ?? null, set: (name: StateName, value: string) => void kept.set(name, value) };
};
const picked = { id: "coder", enabled: ["read", "exec"], everyTool: false };

describe("a tool this daemon offers that an agent's list was never shown with", () => {
  test("is new for a list a person picked, and only that one: not what the list names, not what it was shown and left off", () => {
    const state = rows();
    rememberShown(state, ["coder"], ["read", "exec", "write"]);
    // The registry of a later build: one more tool than was shown.
    expect(newToolsFor(state, picked, ["read", "exec", "write", "teleport"])).toEqual(["teleport"]);
    expect(newToolsFor(state, { ...picked, enabled: ["read", "exec", "teleport"] }, ["read", "exec", "write", "teleport"])).toEqual([]);
  });

  test("an agent on every tool holds it and has nothing marked; an agent nothing was recorded for has nothing marked either", () => {
    const state = rows();
    rememberShown(state, ["coder"], ["read"]);
    expect(newToolsFor(state, { ...picked, everyTool: true }, ["read", "teleport"])).toEqual([]);
    expect(newToolsFor(state, { ...picked, id: "stranger" }, ["read", "teleport"])).toEqual([]);
    expect(newToolsFor(undefined, picked, ["read", "teleport"])).toEqual([]);
  });

  test("the tab saved, the same tool is no longer new, whether it was turned on or left off", () => {
    const state = rows();
    rememberShown(state, ["coder", "other"], ["read"]);
    expect(newToolsFor(state, picked, ["read", "teleport"])).toEqual(["teleport"]);
    rememberShown(state, ["coder"], ["read", "teleport"]);
    expect(newToolsFor(state, picked, ["read", "teleport"])).toEqual([]);
    // Another agent's tab was not saved: it is still new there.
    expect(newToolsFor(state, { ...picked, id: "other" }, ["read", "teleport"])).toEqual(["teleport"]);
  });

  test("the start that brings the lists forward takes every agent's as shown with that build's tools, once", async () => {
    const agentsDir = join(tempDir("tools-shown"), "agents");
    for (const id of ["coder", "every"]) {
      mkdirSync(join(agentsDir, id), { recursive: true });
      writeFileSync(join(agentsDir, id, "config.toml"), `[tools]\nenabled = ${id === "every" ? '["*"]' : '["read"]'}\n`);
    }
    const state = rows();
    await nameHandedTools({ agentsDir, state });
    expect(newToolsFor(state, { id: "coder", enabled: ["read"], everyTool: false }, [...BUILTIN_TOOLS])).toEqual([]);
    expect(newToolsFor(state, { id: "coder", enabled: ["read"], everyTool: false }, [...BUILTIN_TOOLS, "teleport"])).toEqual(["teleport"]);
    // A second start does not take a later tab's record back.
    rememberShown(state, ["coder"], [...BUILTIN_TOOLS, "teleport"]);
    await nameHandedTools({ agentsDir, state });
    expect(newToolsFor(state, { id: "coder", enabled: ["read"], everyTool: false }, [...BUILTIN_TOOLS, "teleport"])).toEqual([]);
  });
});
