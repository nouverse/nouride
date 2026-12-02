/**
 * A mission's own folder, as boot hands it to the missions (`boot/missions.ts`): the folder the daemon made for it under
 * its agent's own, and what is asked of it once the mission has ended or been stopped.
 */

import { freeDiskBytes, type SqliteDb } from "@nouride/runtime";
import type { GlobalConfig } from "@nouride/shared";
import { privateWorkspace, type AgentRegistry } from "@nouride/persona";
import { localTime } from "@/commons/clock.ts";
import { DaemonStateStore, type StateRows } from "@/commons/daemon-state.store.ts";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { inOwnFolder, ownFolderOf, ownFolders, removeExtraWorktrees, removeLeftFolder, removeOwnFolder, uncommittedFiles, uncommittedIn, type AsAgent } from "@/modules/missions/worktree.ts";
import { DISK_WARN_MB } from "./maintenance.ts";

/**
 * What the missions ask of the folder the daemon made for each: removed once it is old, read for work nobody
 * committed, swept where no record names it, tidied of the worktrees a mission made itself. Every one runs as the
 * mission's agent and touches only that folder: `newMission`'s default, or the worktree inside it.
 */
export function ownFolderPorts(
  params: { config: () => GlobalConfig; registry: Pick<AgentRegistry, "get" | "enabled">; /** Where the daemon keeps its own state; without it no folder is from before. */ db?: SqliteDb },
  asTheAgent: (agentId: string) => AsAgent,
): Pick<MissionsDeps, "remove" | "unsaved" | "leftBehind" | "dayOf" | "workbenchSince" | "folders" | "removeLeft" | "diskLow" | "tidy"> {
  const privateOf = (agentId: string) => privateWorkspace(params.config().daemon.workspaceDir, agentId);
  const ownOf = (mission: Pick<Mission, "agentId" | "id">) => ownFolderOf(privateOf(mission.agentId), mission.id);
  return {
    remove: async (mission, how) => {
      // The folder the daemon made for it, wherever it worked: one that worked in a folder a person named has its own
      // too, with what the daemon wrote for it, and that stood until its record went. The named folder is never this.
      if (!params.registry.get(mission.agentId)) return null;
      return await removeOwnFolder(ownOf(mission), asTheAgent(mission.agentId), how);
    },
    unsaved: async (mission) => {
      const own = ownOf(mission);
      if (!inOwnFolder(mission.workdir, own) || !params.registry.get(mission.agentId)) return [];
      return await uncommittedIn(own, asTheAgent(mission.agentId));
    },
    leftBehind: async (mission) => {
      const own = ownOf(mission);
      if (!inOwnFolder(mission.workdir, own) || !params.registry.get(mission.agentId)) return [];
      return await uncommittedFiles(own, asTheAgent(mission.agentId));
    },
    // The day a notice names, as the install's own clock has it.
    dayOf: (at) => localTime(at, params.config().daemon.timezone).day,
    ...(params.db ? { workbenchSince: workbenchSince(new DaemonStateStore(params.db)) } : {}),
    folders: () => params.registry.enabled().flatMap((agent) => ownFolders(privateOf(agent.config.id)).map((folder) => ({ agentId: agent.config.id, ...folder }))),
    removeLeft: (agentId, missionId, how) => removeLeftFolder(ownFolderOf(privateOf(agentId), missionId), asTheAgent(agentId), how),
    // Where missions work — the workspace's disk — against the daemon's own disk warning, a starting value.
    diskLow: () => {
      const free = freeDiskBytes(params.config().daemon.workspaceDir);
      const freeMb = free === null ? null : Math.round(free / (1024 * 1024));
      return freeMb !== null && freeMb < DISK_WARN_MB ? freeMb : null;
    },
    tidy: async (mission) => {
      if (!params.registry.get(mission.agentId)) return { removed: [], kept: [] };
      return await removeExtraWorktrees(ownOf(mission), asTheAgent(mission.agentId));
    },
  };
}

/**
 * Since when a mission's own folder is a workbench on this install, kept across restarts: set at the first start that
 * holds it to be one, and read from then on. A folder kept before that moment, for work nobody committed, was said to
 * be kept while the work was there; the sweep gives it a week from this moment and tells its chat once, in the run
 * that set it (`MissionTimers.sweep`). Read once a run: `first` stays what it was at the first asking.
 */
export function workbenchSince(state: StateRows, now: () => number = Date.now): () => { at: number; first: boolean } {
  let known: { at: number; first: boolean } | undefined;
  return () => {
    if (known) return known;
    const kept = Number((parsed(state.get("mission-folders")) as { workbenchSince?: unknown } | null)?.workbenchSince);
    if (kept > 0) return (known = { at: kept, first: false });
    known = { at: now(), first: true };
    state.set("mission-folders", JSON.stringify({ workbenchSince: known.at }));
    return known;
  };
}

/** A row's JSON, or null where there is none or it is not JSON: read as never set. */
function parsed(value: string | null): unknown {
  try {
    return value === null ? null : JSON.parse(value);
  } catch {
    return null;
  }
}
