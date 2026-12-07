/**
 * What a mission's work runs on: its agent's stronger model.
 *
 * A mission is the long work an agent finishes alone, with nobody reading along to catch a wrong step, so every turn of
 * it takes the agent's `high` tier: the stronger model its page names for hard work, and the model it is on already
 * where none is named, since `high` unset is the agent's own (`turnTierModel`). An agent on a model is sent that
 * model's name with the turn's requests; one a coding CLI answers has the mission's own session set to the CLI's
 * stronger model, its chats' sessions left as they are. The checks, the reviewer and the helpers a mission starts keep
 * the tiers they had: the reviewer is on `high` by its own rule, a helper on the tier its brief asks for.
 */

import type { ModelTier } from "@nouride/shared";

/** The tier every turn of a mission's work runs on (`TurnShape.tier`). */
export const MISSION_TIER: ModelTier = "high";
