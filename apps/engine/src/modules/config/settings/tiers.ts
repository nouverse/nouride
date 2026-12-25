/**
 * The model tiers (0.8.0) as the dashboard sets them: the install's `model`, `small_model` and `high_model` with the
 * effort each works at, each helper key's tier — the install's settings — and one agent's own pair, in its pack.
 *
 * A helper key holds a model id, a tier's name, or nothing: nothing is the agent's own model, as every helper had before
 * tiers. `pass_model` is the one with a partner: a model id is on `pass_provider`'s profile, and a tier is each agent's
 * own model of it on its own provider — so a tier clears `pass_provider`, and so does "the agent's own".
 *
 * **Live.** Every reader resolves a tier where it is used, from the config the daemon holds by reference, and a save
 * changes that in place (`config/follow.ts`); an agent's pair is in its pack, which the write reloads.
 */

import { createLogger, isLlmEffort, isModelTier, LLM_EFFORTS, MODEL_TIERS } from "@nouride/shared";
import { removeTomlKey, upsertTomlTable } from "@/modules/config/edit.ts";
import { editPackFile } from "@/modules/config/config-file.ts";
import { editConfigFile } from "./file.ts";
import type { SaveResult, SettingsDeps } from "./types.ts";

const log = createLogger("settings");

/**
 * The effort each of the three works at, for an agent that names none of its own: `[llm.defaults] effort`, and the two
 * tiers'. Empty is unset: the provider's own for `effort`, and for a tier the agent's own effort (`tierEffort`).
 */
const EFFORTS = { effort: "effort", smallEffort: "small_effort", highEffort: "high_effort" } as const;
type Effort = keyof typeof EFFORTS;

/** Each helper key a tier may be named in: where it is written, and its name in the view. */
const HELPERS = {
  summaryModel: { table: "llm.context", key: "summary_model" },
  passModel: { table: "memory", key: "pass_model" },
  steerReplyModel: { table: "queue", key: "steer_reply_model" },
  imageModel: { table: "media", key: "image_model" },
  learningModel: { table: "skills.learning", key: "model" },
} as const;
type Helper = keyof typeof HELPERS;

export interface ModelTiersView {
  /** `[llm.defaults]`: the provider the install's tiers are on, and the three models. Empty is unset: `model`. */
  defaults: { provider: string; model: string; smallModel: string; highModel: string } & Record<Effort, string>;
  /** Each helper key as written: a model id, `small`/`default`/`high`, or empty for the agent's own. */
  helpers: Record<Helper, string>;
  /** `[memory] pass_provider`, beside `pass_model` — set only with a model id. */
  passProvider: string;
}

export type ModelTiersPatch = Partial<{ model: string; smallModel: string; highModel: string } & Record<Effort, string> & Record<Helper, string>>;

/** A field of the tiers' form, or of an agent's pair and their efforts: what a refusal names (0.8.23). */
export type TierField = keyof Required<ModelTiersPatch>;

export function modelTiers(deps: Pick<SettingsDeps, "config">): ModelTiersView {
  const { config } = deps;
  return {
    defaults: {
      provider: config.llm.defaults.provider,
      model: config.llm.defaults.model,
      smallModel: config.llm.defaults.smallModel ?? "",
      highModel: config.llm.defaults.highModel ?? "",
      effort: config.llm.defaults.effort ?? "",
      smallEffort: config.llm.defaults.smallEffort ?? "",
      highEffort: config.llm.defaults.highEffort ?? "",
    },
    helpers: {
      summaryModel: config.llm.context.summaryModel ?? "",
      passModel: config.memory.passModel,
      steerReplyModel: config.queue.steerReplyModel,
      imageModel: config.media.imageModel,
      learningModel: config.skills.learning.model,
    },
    passProvider: config.memory.passProvider,
  };
}

/** The install's tiers and each helper's, from a patch; absent fields are left alone, and nothing is written past a refusal. */
export async function setModelTiers(deps: SettingsDeps, params: { patch: ModelTiersPatch; actor?: string }): Promise<SaveResult<TierField>> {
  const patch = Object.fromEntries(Object.entries(params.patch).filter(([, value]) => value !== undefined).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value])) as ModelTiersPatch;
  const refused = tiersRefusal(patch, deps.config.memory.passProvider);
  if (refused) return { ok: false, ...refused };
  if (Object.keys(patch).length === 0) return { ok: true, restartRequired: false };

  const saved = await editConfigFile(deps, (source) => {
    let text = source;
    if (patch.model) text = upsertTomlTable(text, "llm.defaults", { model: patch.model });
    for (const [field, key] of [["smallModel", "small_model"], ["highModel", "high_model"]] as const) {
      const value = patch[field];
      if (value !== undefined) text = value ? upsertTomlTable(text, "llm.defaults", { [key]: value }) : removeTomlKey(text, "llm.defaults", key);
    }
    for (const field of Object.keys(EFFORTS) as Effort[]) {
      const value = patch[field];
      if (value !== undefined) text = value ? upsertTomlTable(text, "llm.defaults", { [EFFORTS[field]]: value }) : removeTomlKey(text, "llm.defaults", EFFORTS[field]);
    }
    for (const helper of Object.keys(HELPERS) as Helper[]) {
      const value = patch[helper];
      if (value === undefined) continue;
      const { table, key } = HELPERS[helper];
      // A tier, or the agent's own, is on each agent's provider — so `pass_provider` goes with it.
      if (helper === "passModel" && (value === "" || isModelTier(value))) text = removeTomlKey(text, "memory", "pass_provider");
      text = value ? upsertTomlTable(text, table, { [key]: value }) : removeTomlKey(text, table, key);
    }
    return text;
  });
  if (!saved.ok) return saved;

  log.info("model tiers changed", { ...patch, actor: params.actor });
  deps.audit?.record({ action: "model_tiers_changed", actor: params.actor, details: { ...patch } });
  return { ok: true, restartRequired: false };
}

/** Why a patch cannot be saved, and the field it is about where it is one the form has. */
export function tiersRefusal(patch: ModelTiersPatch, passProvider: string): { error: string; field?: TierField } | null {
  for (const [field, value] of Object.entries(patch)) {
    if (field !== "model" && field !== "smallModel" && field !== "highModel" && !(field in HELPERS) && !(field in EFFORTS)) return { error: `unknown setting "${field}"` };
    if (typeof value !== "string") return { field: field as TierField, error: `${field} must be text: a model, ${MODEL_TIERS.join(", ")}, or empty` };
  }
  // A level every provider reads, or empty for none: any other word would go out with every request and fail each one.
  for (const field of Object.keys(EFFORTS) as Effort[]) {
    const value = patch[field];
    if (value !== undefined && value !== "" && !isLlmEffort(value)) return { field, error: `${EFFORTS[field]} is one of ${LLM_EFFORTS.join(", ")}, or empty for none` };
  }
  // Every agent that names no model of its own runs on it: empty, none of them would load.
  if (patch.model === "") return { field: "model", error: "the default model cannot be empty: every agent that names no model of its own runs on it" };
  if (patch.model !== undefined && isModelTier(patch.model)) return { field: "model", error: "model names a model, not a tier" };
  for (const field of ["smallModel", "highModel"] as const) {
    if (patch[field] !== undefined && isModelTier(patch[field])) return { field, error: `${field === "smallModel" ? "small_model" : "high_model"} names a model, not a tier` };
  }
  // A model id for the pass is a model on `pass_provider`'s profile; without one, it would be sent to every agent's.
  const pass = patch.passModel;
  if (pass && !isModelTier(pass) && !passProvider) {
    return { field: "passModel", error: "a model for the nightly pass needs its provider: set both on the Memory page, or choose a tier here" };
  }
  return null;
}

/**
 * One agent's own `small_model` / `high_model`, or `null` to inherit the install's (`tierModel`). Absent and written are
 * kept apart for the reason the budgets keep them apart: a model copied from the install stops following it.
 */
export async function saveAgentTiers(deps: SettingsDeps, input: {
  agentConfigPath: string;
  reload: () => Promise<unknown>;
  /** A model per tier, and a level per tier's effort, checked by the route against what the agent's CLI offers; null inherits. */
  tiers: { small?: string | null; high?: string | null; smallEffort?: string | null; highEffort?: string | null };
  actor: string;
  agentId: string;
}): Promise<SaveResult<TierField>> {
  const models = (["small", "high"] as const).flatMap((tier) => {
    const value = input.tiers[tier];
    return value === undefined ? [] : [{ field: `${tier}Model` as const, key: `${tier}_model`, value: value === null ? null : value.trim() }];
  });
  for (const { field, key, value } of models) {
    if (value === "") return { ok: false, field, error: `${key} is a model id, or none to inherit the install's` };
    if (value !== null && isModelTier(value)) return { ok: false, field, error: `${key} names a model, not a tier` };
  }
  const efforts = (["small", "high"] as const).flatMap((tier) => {
    const value = input.tiers[`${tier}Effort`];
    return value === undefined ? [] : [{ field: `${tier}Effort` as const, key: `${tier}_effort`, value }];
  });
  const wanted = [...models, ...efforts];
  if (wanted.length === 0) return { ok: true, restartRequired: false };

  const saved = await editPackFile({
    path: input.agentConfigPath,
    reload: input.reload,
    edit: (source) =>
      wanted.reduce((text, { key, value }) => (value === null ? removeTomlKey(text, "llm", key) : upsertTomlTable(text, "llm", { [key]: value })), source),
  });
  if (!saved.ok) return saved;

  const details = Object.fromEntries(wanted.map(({ key, value }) => [key, value]));
  log.info("agent model tiers changed", { agent: input.agentId, ...details, actor: input.actor });
  deps.audit?.record({ action: "agent_model_tiers_changed", actor: input.actor, details: { agent: input.agentId, ...details } });
  return { ok: true, restartRequired: false };
}
