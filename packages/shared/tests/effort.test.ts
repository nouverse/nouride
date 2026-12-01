/**
 * An effort level, as a chat or a pack may name one (`types/llm.ts`): Nouride's own five, which a model is sent, and
 * what an agent's coding CLI offers by a name of its own, which is the CLI's alone. Codex offered `ultra` for one of
 * its models: it was listed in the picker and refused as no level at all.
 */

import { describe, expect, test } from "bun:test";
import { effortOnCli, effortRefusal, isCliEffortName, pickableEfforts } from "../src/index.ts";

describe("whether a level asked for is kept", () => {
  test("a level of Nouride's: kept where no CLI answers or it has listed none, refused where its CLI does not offer it", () => {
    expect(effortRefusal("high", [])).toBeNull();
    expect(effortRefusal("high", ["low", "high"])).toBeNull();
    expect(effortRefusal("max", ["low", "high"])).toBe("not-offered");
  });

  test("a word that is no level of Nouride's is one where the CLI offers it, and nowhere else", () => {
    expect(effortRefusal("ultra", ["low", "ultra"])).toBeNull();
    expect(effortRefusal("ultra", ["low", "high"])).toBe("no-level");
    expect(effortRefusal("ultra", [])).toBe("no-level");
  });
});

describe("a level by a coding CLI's own name", () => {
  test("is one short word", () => {
    expect(["ultra", "x-high", "think_harder", "Deep", "o3.5"].every(isCliEffortName)).toBe(true);
    expect(["", "very high", "-ultra", "ultra!", "a".repeat(41), 3, null, undefined].some(isCliEffortName)).toBe(false);
  });

  test("a word Nouride reads as no level, or as a verb of /effort, is never one: Claude Code offers an effort named default", () => {
    expect(["default", "Default", "reset", "lock", "unlock"].some(isCliEffortName)).toBe(false);
    // What a person picks among, of what a CLI offers: its levels, each once, without that word.
    expect(pickableEfforts(["default", "low", "medium", "high", "ultra", "low"])).toEqual(["low", "medium", "high", "ultra"]);
    expect(pickableEfforts([])).toEqual([]);
  });

  test("the effort its CLI is set to is the pack's level of the CLI's own, else what its model is sent", () => {
    expect(effortOnCli({ llm: { effort: "high" }, external: { effort: "ultra" } })).toBe("ultra");
    expect(effortOnCli({ llm: { effort: "high" }, external: {} })).toBe("high");
    expect(effortOnCli({ llm: {} })).toBeUndefined();
    expect(effortOnCli({})).toBeUndefined();
  });
});
