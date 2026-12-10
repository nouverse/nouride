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

import { turnTierModel, type AgentTiers, type CliTiers, type InstallTiers, type ModelTier } from "@nouride/shared";
import type { MissionWorksOn } from "@nouride/wire";

/** The tier every turn of a mission's work runs on (`TurnShape.tier`). */
export const MISSION_TIER: ModelTier = "high";

/** What is known of the coding CLI that answers a mission's agent, for what the mission is said to work on. */
export interface WorksOnCli {
  /** The CLI by its name: "Claude Code". */
  name: string;
  /** The model its last session opened on, as the CLI named it; null before its first. */
  runsOn: string | null;
  /** The stronger model the mission's own session could not be set to; null where it took it, or has not opened yet. */
  kept: string | null;
}

/**
 * What a mission of this agent works on, as its page and its start notice say it: the model of `MISSION_TIER` on what
 * answers the agent's turns, by the same rule its turn is given it (`turnTierModel`), so the words and the work cannot
 * part. A model a person chose for this mission (`chosen`, its conversation's own, as `equip` reads it first) comes
 * before the tier, with the one it takes by itself as `own`, for its picker to offer back. Where its coding CLI stayed
 * on the agent's own model, that is the model, and the one it was asked for is named as kept.
 */
export function worksOnOf(config: { llm: AgentTiers; external?: CliTiers | undefined }, install: InstallTiers, cli: WorksOnCli | null, chosen?: string): MissionWorksOn {
  const { model, asked } = turnTierModel(config, install, MISSION_TIER);
  const named = (name: string | null | undefined) => (name ? { model: name } : {});
  const own = config.external && cli ? model || cli.runsOn : model;
  const picked = chosen ? { chosen: true, ...(own ? { own } : {}) } : {};
  if (!config.external || !cli) return chosen ? { model: chosen, stronger: false, ...picked } : { ...named(model), stronger: asked !== undefined };
  if (cli.kept !== null) return { ...named(config.external.model ?? cli.runsOn), cli: cli.name, stronger: false, kept: cli.kept, ...picked };
  return chosen ? { model: chosen, cli: cli.name, stronger: false, ...picked } : { ...named(model || cli.runsOn), cli: cli.name, stronger: asked !== undefined };
}

/**
 * The line a mission's start notice says of it, in the chat it reports to: the model by name, and that a stronger one
 * costs more than the agent's own, which is why it is said at all.
 */
export function worksOnLine(on: MissionWorksOn): string {
  const named = on.model ? `, \`${on.model}\`` : on.cli ? `, ${on.cli}'s default` : "";
  if (on.kept) return `Works on its own model${named}: ${on.cli ?? "its coding CLI"} could not switch to ${on.chosen ? `\`${on.kept}\`, chosen for this mission` : `its stronger model, \`${on.kept}\``}.`;
  // A person's pick: said as theirs, which is why it is this model and not the agent's own or its stronger one.
  if (on.chosen) return `Works on \`${on.model}\`, chosen for this mission.`;
  return on.stronger ? `Works on its stronger model${named}, which costs more than its own.` : `Works on its own model${named}: no stronger model is set.`;
}

/**
 * What the missions ask of the daemon to say it (`MissionsDeps.worksOn`): the agent as it is loaded now, the install's
 * tiers, and its coding CLI where one answers it. Null for an agent that is gone.
 */
export function worksOnPort(daemon: {
  agent: (agentId: string) => { config: { llm: AgentTiers; external?: CliTiers | undefined } } | undefined;
  install: () => InstallTiers;
  cli: (agentId: string, missionId: string) => WorksOnCli | null;
  /** The model a person chose for the mission, kept on its conversation; none for the agent's own. */
  chosen: (agentId: string, missionId: string) => string | undefined;
}): (mission: { id: string; agentId: string }) => MissionWorksOn | null {
  return (mission) => {
    const agent = daemon.agent(mission.agentId);
    return agent ? worksOnOf(agent.config, daemon.install(), agent.config.external ? daemon.cli(mission.agentId, mission.id) : null, daemon.chosen(mission.agentId, mission.id)) : null;
  };
}
