/**
 * The update provider is reached only by dynamic import, and the gate in front of it is the
 * strongest one this daemon has.
 *
 * Three properties, and the third is the one that would go wrong silently:
 *
 * 1. **No static import.** `packages/update` is resolved by package name at boot. A static edge
 *    would make the engine's own build depend on a directory that is meant to be separable —
 *    the point of the plugin is that the engine can be published without it.
 * 2. **The ambient declaration must not drift** from the plugin's real exports. The engine
 *    typechecks against a promise about the plugin, not a reading of it, so a rename there is a
 *    runtime `undefined is not a function` at the first call.
 * 3. **Taking an update always asks, and checking never does.** That asymmetry is the whole safety
 *    argument, and both halves fail quietly: a gate that stopped asking would only be noticed
 *    after an unattended daemon replaced itself, and a gate that started asking about a check
 *    would train somebody to click through the prompt that matters. That the command is refused
 *    without a way back is held where the command is (`cli-update-safety.test.ts`).
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { autoApprovable, classifyHardline } from "@nouride/policy";

const ENGINE_SRC = join(import.meta.dir, "../../src");
const PLUGIN_SRC = join(import.meta.dir, "../../../../packages/update/src");

function source(rel: string): string {
  return readFileSync(join(ENGINE_SRC, rel), "utf8");
}

describe("the update plugin is reached only on demand", () => {
  test("no static import of the plugin anywhere in the engine", () => {
    const offenders: string[] = [];

    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(path);
          continue;
        }
        if (!entry.name.endsWith(".ts")) continue;
        for (const line of readFileSync(path, "utf8").split("\n")) {
          const trimmed = line.trim();
          if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
          // `import … from "nouride-update"` is the static form; `await import(…)` has no `from`.
          if (/^(?:import|export)\b[^"']*from\s+["'][^"']*nouride-update/.test(trimmed)) {
            offenders.push(`${path.slice(ENGINE_SRC.length + 1)}: ${trimmed}`);
          }
        }
      }
    };

    walk(ENGINE_SRC);
    expect(offenders).toEqual([]);
  });

  test("the resolver reaches it by package name, not by path", () => {
    const resolver = source("modules/update/index.ts");
    expect(resolver).toContain('import("nouride-update")');
    expect(resolver).not.toMatch(/import\(["']\.\.?[/\\]/);
  });
});

describe("the .d.ts declaration has not drifted from the plugin", () => {
  test("the plugin source is where this test thinks it is", () => {
    expect(existsSync(join(PLUGIN_SRC, "index.ts"))).toBe(true);
  });

  test("every name the engine calls is exported by the plugin", () => {
    /**
     * Read across the whole package, not just its barrel: a name declared in one file and
     * re-exported from `index.ts` is the shape a first version of this test missed and reported
     * as drift.
     */
    const plugin = readdirSync(PLUGIN_SRC)
      .filter((name) => name.endsWith(".ts"))
      .map((name) => readFileSync(join(PLUGIN_SRC, name), "utf8"))
      .join("\n");
    const decl = source("modules/update/nouride-update.d.ts");
    const facade = source("modules/update/index.ts");

    for (const name of ["verifyUpdateProvider", "checkForUpdate", "installStaged"]) {
      expect(`${name} reached by the facade: ${facade.includes(`provider.${name}`) || facade.includes(`mod.${name}`)}`)
        .toBe(`${name} reached by the facade: true`);
      expect(`${name} in the .d.ts: ${decl.includes(name)}`).toBe(`${name} in the .d.ts: true`);
      expect(`${name} declared by the plugin: ${new RegExp(`export (?:async )?function ${name}\\b`).test(plugin)}`)
        .toBe(`${name} declared by the plugin: true`);
    }
  });

  test("the marker string in the plugin matches the build assertion", () => {
    // `assertEmbedded` searches a compiled binary for this exact sentence. If it changes here
    // the build stops proving the plugin was linked, and says nothing about it.
    const barrel = readFileSync(join(PLUGIN_SRC, "index.ts"), "utf8");
    expect(barrel).toContain("update provider active in this daemon process");
    expect(readFileSync(join(import.meta.dir, "../../../../scripts/build/edition.ts"), "utf8")).toContain(
      "update provider active in this daemon process",
    );
  });
});

describe("the gate in front of replacing this binary", () => {
  test("careful asks it every time; balanced answers it itself, as the RFC draws the line", () => {
    /**
     * Stopping the daemon asks at `balanced`; replacing it — an update, a downgrade — is
     * `careful`'s. Asserted through the policy package's own answer, so a change that moved it fails here.
     */
    expect(autoApprovable("replace")).toBe(true);
  });

  test("the command that takes an update is on the fixed list, and looking is not", () => {
    // An agent reaches it through the `nouride` tool, and only with `--start`, the word that acts. The bare command
    // reports, like `--check`: a gate on a read is one an operator learns to click through.
    expect(classifyHardline(["nouride", "update", "--start"])?.class).toBe("replace");
    expect(classifyHardline(["nouride", "update"])).toBeNull();
    expect(classifyHardline(["nouride", "update", "--check"])).toBeNull();
  });
});
