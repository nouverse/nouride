/**
 * `[external]` in a pack (0.8.1): a coding CLI answers the agent. Read at load, and a mistake refused there with the
 * file and the field rather than on the agent's first message.
 */

import { describe, expect, test } from "bun:test";
import type { LLMDefaultsSection } from "@nouride/shared";
import { parseAgentConfig } from "../src/config.ts";
import { unknownPackKeys } from "../src/pack-keys.ts";

const DEFAULTS: LLMDefaultsSection = { provider: "anthropic", model: "m", maxTokens: 4096, temperature: 0.7 } as LLMDefaultsSection;
const CLIS = ["claude-code", "codex", "antigravity", "omp"];
const parse = (external: unknown) => parseAgentConfig("coder", { external } as never, { defaults: DEFAULTS, knownClis: CLIS });

describe("[external]", () => {
  test("names the CLI, and carries what the pack set — absent stays absent", () => {
    expect(parse({ cli: "claude-code" }).external).toEqual({ cli: "claude-code" });
    expect(parse({ cli: "codex", profile: "work", model: "gpt-5.5-codex", permissions: "risky" }).external).toEqual({
      cli: "codex",
      profile: "work",
      model: "gpt-5.5-codex",
      permissions: "risky",
    });
    expect(parseAgentConfig("plain", null, { defaults: DEFAULTS, knownClis: CLIS }).external).toBeUndefined();
  });

  test("`profile` as a list is the accounts it moves through at a limit, in order, the first its profile", () => {
    // One field for one account or several: no second setting to keep in step with it.
    expect(parse({ cli: "claude-code", profile: ["rina", "work"] }).external).toEqual({ cli: "claude-code", profile: "rina", accounts: ["rina", "work"] });
    // A list of one is the one account, as its name alone is.
    expect(parse({ cli: "claude-code", profile: ["rina"] }).external).toEqual({ cli: "claude-code", profile: "rina" });
    expect(parse({ cli: "claude-code", profile: "rina" }).external).toEqual({ cli: "claude-code", profile: "rina" });
  });

  test("a list that names an account twice, none, or one no folder could carry is refused with the field", () => {
    expect(() => parse({ cli: "claude-code", profile: ["rina", "work", "rina"] })).toThrow('agents/coder/config.toml [external] profile lists "rina" twice: each account once, in the order to move through them');
    expect(() => parse({ cli: "claude-code", profile: [] })).toThrow("[external] profile is an empty list: name an account, or several in the order to move through them");
    expect(() => parse({ cli: "claude-code", profile: ["rina", "Work Laptop"] })).toThrow('[external] profile "Work Laptop" must be lowercase');
    expect(() => parse({ cli: "claude-code", profile: ["rina", 7] })).toThrow("[external] profile must be a non-empty string");
  });

  test("`move_at` is the percent of a limit used at which it moves on early: a whole number from 1 to 99, or refused with the field", () => {
    expect(parse({ cli: "claude-code", profile: ["rina", "work"], move_at: 90 }).external).toEqual({ cli: "claude-code", profile: "rina", accounts: ["rina", "work"], moveAt: 90 });
    expect(parse({ cli: "claude-code" }).external).not.toHaveProperty("moveAt");
    expect(parse({ cli: "claude-code", move_at: 1 }).external?.moveAt).toBe(1);
    expect(parse({ cli: "claude-code", move_at: 99 }).external?.moveAt).toBe(99);
    for (const bad of [0, 100, 90.5, "90", -5, true]) {
      expect(() => parse({ cli: "claude-code", move_at: bad })).toThrow(`agents/coder/config.toml [external] move_at must be a whole number from 1 to 99, the percent of a limit used at which it moves to its next account, got ${JSON.stringify(bad)}`);
    }
  });

  test("`small_model` and `high_model` are the CLI's lighter and stronger models, by the names the CLI gives them", () => {
    expect(parse({ cli: "codex", model: "gpt-5.5-codex", small_model: "gpt-5.5-mini", high_model: "gpt-5.5-pro" }).external).toEqual({ cli: "codex", model: "gpt-5.5-codex", smallModel: "gpt-5.5-mini", highModel: "gpt-5.5-pro" });
    // One alone, and with no `model`: the others stay absent, which is the CLI's own default.
    expect(parse({ cli: "codex", small_model: "gpt-5.5-mini" }).external).toEqual({ cli: "codex", smallModel: "gpt-5.5-mini" });
    // A model whose name is a tier's word is that model: Claude Code offers one called `default`. Refused, a model
    // picked from the Brain tab's own list saved nothing.
    expect(parse({ cli: "claude-code", model: "sonnet", small_model: "haiku", high_model: "default" }).external).toEqual({ cli: "claude-code", model: "sonnet", smallModel: "haiku", highModel: "default" });
    expect(parse({ cli: "claude-code", small_model: "small" }).external).toEqual({ cli: "claude-code", smallModel: "small" });
    expect(() => parse({ cli: "codex", high_model: 5 })).toThrow("[external] high_model must be a non-empty string");
    // Known keys: neither is warned about as one nothing reads.
    expect(unknownPackKeys({ external: { cli: "codex", small_model: "a", high_model: "b" } })).toEqual([]);
  });

  test("keeps the agent's model settings: Nouride's own work around the CLI runs on them", () => {
    expect(parseAgentConfig("coder", { external: { cli: "omp" }, llm: { model: "small-one" } } as never, { defaults: DEFAULTS, knownClis: CLIS }).llm.model).toBe("small-one");
  });

  test("refuses a CLI this install does not know, naming the known and where to add one", () => {
    expect(() => parse({ cli: "cursor" })).toThrow('agents/coder/config.toml [external] cli "cursor" is not a CLI this install knows (known: claude-code, codex, antigravity, omp); add another as [[external_clis]]');
  });

  test("refuses a missing CLI, a profile no folder could carry, a preset that is not one", () => {
    expect(() => parse({ model: "x" })).toThrow("[external] cli is required");
    expect(() => parse({ cli: "omp", profile: "Work Laptop" })).toThrow('[external] profile "Work Laptop" must be lowercase');
    expect(() => parse({ cli: "omp", permissions: "yolo" })).toThrow('[external] permissions must be one of folder, risky, all, got "yolo"');
    expect(() => parse("claude-code")).toThrow("[external] must be a table");
  });

  test("a key it does not read is warned about by name — `instruction` too, since the persona pack reaches the CLI (0.8.1)", () => {
    expect(unknownPackKeys({ external: { cli: "omp", modle: "x" } })).toEqual(["[external] modle"]);
    expect(unknownPackKeys({ external: { cli: "omp", profile: "a", model: "b", permissions: "all", move_at: 90 } })).toEqual([]);
    expect(unknownPackKeys({ external: { cli: "omp", instruction: "c" } })).toEqual(["[external] instruction"]);
  });
});
