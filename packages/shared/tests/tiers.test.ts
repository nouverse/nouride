/**
 * Three model tiers (0.8.0): which model `small`, `default` and `high` name for an agent, and what a helper key that
 * names one resolves to.
 */

import { describe, expect, test } from "bun:test";
import { cliTierModel, helperModel, isModelTier, MODEL_TIERS, tierModel, tiersOf, turnTierModel } from "../src/index.ts";

const install = { provider: "main", smallModel: "m-small", highModel: "m-high" };
const agent = { provider: "main", model: "m-default" };

describe("a tier's model for an agent", () => {
  test("default is always the agent's model, whatever the install says", () => {
    expect(tierModel(agent, install, "default")).toBe("m-default");
    expect(tierModel({ ...agent, smallModel: "own-small" }, install, "default")).toBe("m-default");
  });

  test("the pack's own beats the install's", () => {
    expect(tierModel({ ...agent, smallModel: "own-small", highModel: "own-high" }, install, "small")).toBe("own-small");
    expect(tierModel({ ...agent, smallModel: "own-small", highModel: "own-high" }, install, "high")).toBe("own-high");
  });

  test("unset in the pack, the install's — while the agent runs on the install's provider", () => {
    expect(tierModel(agent, install, "small")).toBe("m-small");
    expect(tierModel(agent, install, "high")).toBe("m-high");
  });

  test("on another provider the install's model means nothing, so an unset tier is the agent's model", () => {
    expect(tierModel({ provider: "other", model: "o-default" }, install, "small")).toBe("o-default");
    expect(tierModel({ provider: "other", model: "o-default" }, install, "high")).toBe("o-default");
  });

  test("unset everywhere, every tier is the agent's model — an install that never wrote one changes nothing", () => {
    for (const tier of MODEL_TIERS) expect(tierModel(agent, { provider: "main", smallModel: "", highModel: "" }, tier)).toBe("m-default");
  });
});

describe("the tiers of an agent a coding CLI answers", () => {
  const cli = { cli: "codex", model: "gpt-5.5-codex", smallModel: "gpt-5.5-mini", highModel: "gpt-5.5-pro" };

  test("a tier is the CLI's own lighter or stronger model, else the one the agent runs on, else nothing: the CLI's default", () => {
    expect(MODEL_TIERS.map((tier) => cliTierModel(cli, tier))).toEqual(["gpt-5.5-mini", "gpt-5.5-codex", "gpt-5.5-pro"]);
    expect(MODEL_TIERS.map((tier) => cliTierModel({ model: "gpt-5.5-codex" }, tier))).toEqual(["gpt-5.5-codex", "gpt-5.5-codex", "gpt-5.5-codex"]);
    expect(MODEL_TIERS.map((tier) => cliTierModel({ smallModel: "gpt-5.5-mini" }, tier))).toEqual(["gpt-5.5-mini", undefined, undefined]);
    expect(MODEL_TIERS.map((tier) => cliTierModel({}, tier))).toEqual([undefined, undefined, undefined]);
  });

  test("with no provider its tiers are its CLI's: nothing of `[llm]`, which names another endpoint's models", () => {
    const llm = { provider: "", model: "left-over", smallModel: "left-small" };
    expect(tiersOf({ llm, external: cli })).toEqual({ provider: "", model: "gpt-5.5-codex", smallModel: "gpt-5.5-mini", highModel: "gpt-5.5-pro" });
    // One that names no model of its CLI has none to name: the CLI's own default, said as empty.
    expect(tiersOf({ llm, external: { smallModel: "gpt-5.5-mini" } })).toEqual({ provider: "", model: "", smallModel: "gpt-5.5-mini" });
    expect(helperModel("small", tiersOf({ llm, external: cli }), install)).toBe("gpt-5.5-mini");
    expect(helperModel("high", tiersOf({ llm, external: { model: "gpt-5.5-codex" } }), install)).toBe("gpt-5.5-codex");
    // A coding CLI's model may be called by a tier's word (Claude Code's `default`): the tier resolves to that name, once.
    expect(helperModel("small", tiersOf({ llm, external: { model: "opus", smallModel: "default", highModel: "small" } }), install)).toBe("default");
    expect(helperModel("high", tiersOf({ llm, external: { model: "opus", smallModel: "default", highModel: "small" } }), install)).toBe("small");
    expect(cliTierModel({ model: "opus", smallModel: "default" }, "small")).toBe("default");
  });

  test("with a provider of its own, or no CLI, its tiers stay its `[llm]`'s: that work runs on Nouride's own loop", () => {
    const llm = { provider: "main", model: "m-default", smallModel: "own-small" };
    expect(tiersOf({ llm, external: cli })).toBe(llm);
    expect(tiersOf({ llm })).toBe(llm);
    expect(tiersOf({ llm: { provider: "", model: "" } })).toEqual({ provider: "", model: "" });
  });

  test("an agent with no provider takes no tier of the install's, even where the install names no provider either", () => {
    // A subscription-alone install that kept `small_model` from the provider it once had.
    const left = { provider: "", smallModel: "m-small", highModel: "m-high" };
    expect(tierModel(tiersOf({ llm: { provider: "", model: "" }, external: { model: "gpt-5.5-codex" } }), left, "small")).toBe("gpt-5.5-codex");
    expect(tierModel(tiersOf({ llm: { provider: "", model: "" }, external: {} }), left, "high")).toBe("");
  });
});

describe("the model a turn of an agent's own runs on for a tier", () => {
  test("an agent on a model: its own model of the tier, named to the turn only where it is not the one it is on", () => {
    expect(turnTierModel({ llm: { ...agent, highModel: "own-high" } }, install, "high")).toEqual({ model: "own-high", asked: "own-high" });
    // The install's, while it runs on the install's provider.
    expect(turnTierModel({ llm: agent }, install, "high")).toEqual({ model: "m-high", asked: "m-high" });
    // No stronger model anywhere: `high` is the model it is on, and nothing is named.
    expect(turnTierModel({ llm: agent }, { provider: "main" }, "high")).toEqual({ model: "m-default" });
    expect(turnTierModel({ llm: { ...agent, highModel: "own-high" } }, install, "default")).toEqual({ model: "m-default" });
  });

  test("an agent a coding CLI answers: its CLI's model of the tier, never `[llm]`'s, a provider named or not", () => {
    const cli = { model: "gpt-5.5-codex", smallModel: "gpt-5.5-mini", highModel: "gpt-5.5-pro" };
    const llm = { ...agent, highModel: "own-high" };
    expect(turnTierModel({ llm, external: cli }, install, "high")).toEqual({ model: "gpt-5.5-pro", asked: "gpt-5.5-pro" });
    expect(turnTierModel({ llm: { provider: "", model: "" }, external: cli }, install, "small")).toEqual({ model: "gpt-5.5-mini", asked: "gpt-5.5-mini" });
    // A tier it names no model for is the one its CLI is on already: nothing is named, and the install's is not taken.
    expect(turnTierModel({ llm, external: { model: "gpt-5.5-codex" } }, install, "high")).toEqual({ model: "gpt-5.5-codex" });
    expect(turnTierModel({ llm, external: {} }, install, "high")).toEqual({ model: "" });
    // A stronger model beside the CLI's own default: named, since the default is not it.
    expect(turnTierModel({ llm, external: { highModel: "gpt-5.5-pro" } }, install, "high")).toEqual({ model: "gpt-5.5-pro", asked: "gpt-5.5-pro" });
  });
});

describe("a helper key", () => {
  test("a tier's name is that tier's model for the agent", () => {
    expect(helperModel("small", agent, install)).toBe("m-small");
    expect(helperModel("high", agent, install)).toBe("m-high");
    expect(helperModel("default", agent, install)).toBe("m-default");
  });

  test("a model id is itself, and empty stays empty — the helper's own default, as before tiers", () => {
    expect(helperModel("claude-haiku-4-5", agent, install)).toBe("claude-haiku-4-5");
    expect(helperModel("", agent, install)).toBe("");
    expect(helperModel(undefined, agent, install)).toBe("");
  });

  test("only the three names are tiers", () => {
    expect(MODEL_TIERS).toEqual(["small", "default", "high"]);
    expect(isModelTier("small")).toBe(true);
    expect(isModelTier("Small")).toBe(false);
    expect(isModelTier("medium")).toBe(false);
  });
});
