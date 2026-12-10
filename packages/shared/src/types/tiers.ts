/**
 * Three model tiers — `small`, `default`, `high` (0.8.0).
 *
 * `model` is the default for everything; `small_model` and `high_model` are optional, in `[llm.defaults]` and in a
 * pack's `[llm]`. The agent picks one per piece of work it starts — a helper, another agent's answer — with a `tier`
 * argument, and every helper key (`summary_model`, `pass_model`, `steer_reply_model`, `image_model`,
 * `[skills.learning] model`) may name one instead of a model: `summary_model = "small"`. Unsaid, a piece of work is
 * `default`, and a helper is the agent's own model, as before tiers: nothing changes until somebody writes one.
 *
 * Added beside the helper keys, never folded into them: merging would be a translation, and could quietly change what
 * a box spends.
 */

/** The tiers, cheapest first. Also what a `tier` argument and a helper key accept. */
export const MODEL_TIERS = ["small", "default", "high"] as const;
export type ModelTier = (typeof MODEL_TIERS)[number];

export function isModelTier(value: unknown): value is ModelTier {
  return typeof value === "string" && (MODEL_TIERS as readonly string[]).includes(value);
}

/** What an agent says about its own tiers: its pack's `[llm]`, resolved for `provider` and `model`. */
export interface AgentTiers {
  provider: string;
  model: string;
  /** The pack's own `small_model`; absent inherits. */
  smallModel?: string;
  /** The pack's own `high_model`; absent inherits. */
  highModel?: string;
}

/** What the install says: `[llm.defaults]`. Empty is unset. */
export interface InstallTiers {
  provider: string;
  smallModel?: string;
  highModel?: string;
}

/**
 * The model a tier names for an agent: the pack's own, else the install's — only while the agent runs on the install's
 * provider, since a model id is a name on one endpoint and the install's means nothing on another — else the agent's
 * `model`. `default` is always `model`. An agent with no provider runs on none, the install's included: its tiers are
 * its coding CLI's (`tiersOf`), and a `small_model` left in `[llm.defaults]` is not a model of that CLI.
 */
export function tierModel(agent: AgentTiers, install: InstallTiers, tier: ModelTier): string {
  if (tier === "default") return agent.model;
  const own = tier === "small" ? agent.smallModel : agent.highModel;
  if (own) return own;
  const installs = tier === "small" ? install.smallModel : install.highModel;
  if (installs && agent.provider && agent.provider === install.provider) return installs;
  return agent.model;
}

/**
 * A helper key's model for an agent: a tier name is that tier's model (`tierModel`), a model id is itself, and empty
 * is empty — the caller's own default, which every helper had before tiers and keeps.
 */
export function helperModel(setting: string | undefined, agent: AgentTiers, install: InstallTiers): string {
  const said = setting?.trim() ?? "";
  return isModelTier(said) ? tierModel(agent, install, said) : said;
}

/** What a pack's `[llm]` or `[llm.defaults]` says of the efforts its tiers work at. */
export interface TierEfforts {
  smallEffort?: string;
  highEffort?: string;
}

/**
 * The effort a piece of work on a tier thinks at: the pack's own `small_effort` / `high_effort`, else the install's,
 * else none, and the agent's own `effort` holds then, as for any turn. `default` is always the agent's own. Not held to
 * a provider as a model is: a level is a word every provider reads the same, and one that refuses it is sent none.
 */
export function tierEffort(agent: TierEfforts, install: TierEfforts, tier: ModelTier): string | undefined {
  if (tier === "default") return undefined;
  return tier === "small" ? (agent.smallEffort ?? install.smallEffort) : (agent.highEffort ?? install.highEffort);
}

/** An agent's coding CLI and the models it names of it (`[external]`): what its tiers are read from. */
export interface CliTiers {
  model?: string;
  smallModel?: string;
  highModel?: string;
}

/**
 * The model of an agent's coding CLI a tier names: its own lighter or stronger one, else the one the agent runs on;
 * undefined where nothing is named, which is the CLI's own default. A turn through a CLI takes its tier from here and
 * never from `[llm]`, whose models are another endpoint's: a peer asked on `small` was handed its provider's small
 * model's name for the CLI to switch to.
 */
export function cliTierModel(external: CliTiers, tier: ModelTier): string | undefined {
  if (tier === "small") return external.smallModel ?? external.model;
  if (tier === "high") return external.highModel ?? external.model;
  return external.model;
}

/**
 * The model a turn of an agent's own runs on for a tier (its answer to another agent's ask, a mission's work): its own
 * model of that tier, on what answers its turns. `model` is what the turn's record says it ran on; `asked` what the
 * turn names, where that is not the model the agent is on already.
 *
 * One a coding CLI answers takes the tier from its CLI's models (`[external]`), never from `[llm]`, whether or not it
 * names a provider too: those models are a provider's, and asked on `small` it was handed the install's small model's
 * name for its CLI to switch to. A tier it names no model for is the one it runs on, which its CLI is on already, so
 * nothing is named.
 */
export function turnTierModel(config: { llm: AgentTiers; external?: CliTiers | undefined }, install: InstallTiers, tier: ModelTier): { model: string; asked?: string } {
  const { llm, external } = config;
  if (!external) {
    const model = tierModel(llm, install, tier);
    return { model, ...(model !== llm.model ? { asked: model } : {}) };
  }
  const own = cliTierModel(external, tier);
  return { model: own ?? "", ...(own !== undefined && own !== external.model ? { asked: own } : {}) };
}

/**
 * An agent's tiers for the work Nouride starts around it (a helper, a summary, the memory pass, a review): its
 * `[llm]`'s. Where a coding CLI is its only model (it names no provider), the CLI's: that work runs through the CLI
 * (`external-agents/helper-provider.ts`), so a tier there is a model of the CLI. Every place that resolves a tier for
 * an agent reads this, held by `tests/contracts/tiers-of.test.ts`.
 */
export function tiersOf(config: { llm: AgentTiers; external?: CliTiers | undefined }): AgentTiers {
  const { llm, external } = config;
  if (!external || llm.provider) return llm;
  return {
    provider: "",
    model: external.model ?? "",
    ...(external.smallModel ? { smallModel: external.smallModel } : {}),
    ...(external.highModel ? { highModel: external.highModel } : {}),
  };
}
