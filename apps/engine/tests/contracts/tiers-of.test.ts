/**
 * A tier is resolved for an agent from `tiersOf(config)`, never from its `[llm]` handed over whole.
 *
 * An agent whose coding CLI is its only model has its helpers, its summaries, its memory pass and its reviews run
 * through that CLI, and names a lighter and a stronger model of it in `[external]`. Every place that turns `small` or
 * `high` into a model for an agent has to read those: one that read `[llm]` handed the CLI the name of a provider's
 * model, or kept a side job set to `small` on the model picked for the hard work. A new helper key written the old way
 * would do it again, and no test of that helper would say so.
 *
 * A turn of the agent's own on a tier (its answer to another agent's ask, a mission's work) is not such side work: it
 * runs on what answers the agent's turns, its CLI where it has one, a provider named or not. That rule is one function,
 * `turnTierModel(config, …)`, which is handed the config whole and is held by its own tests beside `tiersOf`'s.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../../../..");

/** A line that resolves a tier for an agent, or hands an agent's tiers to what does. */
const RESOLVES = /\b(?:tierModel|helperModel)\(|\btiers:/;
/** An agent's `[llm]` passed whole: `agent.config.llm` with nothing read off it (`.model`, `?.defaults`). */
const WHOLE_LLM = /\.config\.llm(?![.\w?])|\b(?:agent|parent|peer|blank)\.llm(?![.\w?])/;

/** Where `[llm]` whole is the rule, and why. A file listed here that no longer does it is taken out. */
const OWN_RULE: Record<string, string> = {
  "apps/engine/src/modules/llm/executor/prepare.ts": "the lines an agent on Nouride's own loop reads of its tiers: a turn only a provider's model has",
};

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const offending = (text: string): string[] => text.split("\n").filter((line) => RESOLVES.test(line) && WHOLE_LLM.test(line) && !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*"));

describe("a tier resolved for an agent", () => {
  const found = sources(join(ROOT, "apps/engine/src")).map((path) => ({ file: relative(ROOT, path), lines: offending(readFileSync(path, "utf8")) })).filter((entry) => entry.lines.length > 0);

  test("reads `tiersOf(config)`: no helper is handed an agent's `[llm]` whole", () => {
    expect(found.filter((entry) => !(entry.file in OWN_RULE)).map((entry) => `${entry.file}: ${entry.lines[0]!.trim()}`)).toEqual([]);
  });

  test("the places with a rule of their own still have it: one that no longer does is taken off the list", () => {
    expect(found.map((entry) => entry.file).sort()).toEqual(Object.keys(OWN_RULE).sort());
  });

  test("the check sees the ways it was written before", () => {
    expect(offending("const model = helperModel(config.summaryModel, agent.config.llm, defaults);")).toHaveLength(1);
    expect(offending("  return tierModel(parent.config.llm, ctx.deps.config.llm.defaults, tier);")).toHaveLength(1);
    expect(offending("summarizerFor(deps, { agentId, tiers: agent.config.llm, held })")).toHaveLength(1);
    expect(offending("secondLookModel({ tiers: o.agent.llm, modelGuard }, install)")).toHaveLength(1);
    // What is right, and what only reads a field of `[llm]`.
    expect(offending("const model = helperModel(config.summaryModel, tiersOf(agent.config), config.llm.defaults) || agent.config.llm.model;")).toEqual([]);
    expect(offending("summarizerFor(deps, { profile: agent.config.llm.provider, tiers: tiersOf(agent.config) })")).toEqual([]);
    expect(offending("helperModel(deps.config.media.imageModel, tiersOf(agent.config), deps.config.llm?.defaults ?? { provider: \"\" })")).toEqual([]);
    expect(offending(" * `tierModel(agent.config.llm, …)` was how it read before")).toEqual([]);
    // A turn of the agent's own on a tier: the config whole, to the one function that knows what answers its turns.
    expect(offending("  const { model, asked } = turnTierModel(peer.config, ctx.deps.config.llm.defaults, request.tier ?? \"default\");")).toEqual([]);
  });
});
