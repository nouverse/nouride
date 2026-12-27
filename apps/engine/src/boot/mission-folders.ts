/**
 * A mission's own folder, as boot hands it to the missions (`boot/missions.ts`): the folder the daemon made for it under
 * its agent's own, and what is asked of it once the mission has ended or been stopped.
 */

import { closeBeneath, freeDiskBytes, join, listDir, openBeneath, readBeneath, resolveWithin, statFile, writeFileAsAgent, type SqliteDb } from "@nouride/runtime";
import type { GlobalConfig } from "@nouride/shared";
import { privateWorkspace, type AgentRegistry } from "@nouride/persona";
import { localTime } from "@/commons/clock.ts";
import { DaemonStateStore, type StateRows } from "@/commons/daemon-state.store.ts";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import { INPUTS_DIR, keptName } from "@/modules/missions/inputs.ts";
import { NOTES_DIR } from "@/modules/missions/note-keeping.ts";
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
): Pick<MissionsDeps, "remove" | "folderKept" | "unsaved" | "leftBehind" | "dayOf" | "workbenchSince" | "folders" | "removeLeft" | "diskLow" | "tidy"> {
  const privateOf = (agentId: string) => privateWorkspace(params.config().daemon.workspaceDir, agentId);
  const ownOf = (mission: Pick<Mission, "agentId" | "id">) => ownFolderOf(privateOf(mission.agentId), mission.id);
  return {
    remove: async (mission, how) => {
      // The folder the daemon made for it, wherever it worked: one that worked in a folder a person named has its own
      // too, with what the daemon wrote for it, and that stood until its record went. The named folder is never this.
      if (!params.registry.get(mission.agentId)) return null;
      return await removeOwnFolder(ownOf(mission), asTheAgent(mission.agentId), how);
    },
    folderKept: (mission) => {
      const own = ownOf(mission);
      const there = (path: string) => statFile(path)?.isDirectory === true;
      return there(own) && (!inOwnFolder(mission.workdir, own) || there(mission.workdir));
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

/**
 * A draft's given files (`missions/inputs.ts`), in `inputs/` of the folder the daemon made for it, outside its worktree:
 * written and taken away as its agent, listed by name. A name is the kept one (`keptName`), never a path.
 */
export function givenFilePorts(
  params: { config: () => GlobalConfig },
  asTheAgent: (agentId: string) => AsAgent,
): Pick<MissionsDeps, "keepInput" | "dropInput" | "inputsOf" | "ownBytes"> {
  const ownOf = (mission: Pick<Mission, "agentId" | "id">) => ownFolderOf(privateWorkspace(params.config().daemon.workspaceDir, mission.agentId), mission.id);
  const inputsOf = (mission: Pick<Mission, "agentId" | "id">) => join(ownOf(mission), INPUTS_DIR);
  return {
    keepInput: async (mission, name, bytes) => {
      const dir = inputsOf(mission);
      const made = await asTheAgent(mission.agentId)(["mkdir", "-p", dir]);
      if (!made.ok) throw new Error(made.out.trim() || `${dir} could not be made`);
      await writeFileAsAgent(mission.agentId, join(dir, name), bytes);
    },
    dropInput: async (mission, name) => {
      const kept = keptName(name);
      const path = kept ? join(inputsOf(mission), kept) : null;
      if (!path || !statFile(path)) return false;
      return (await asTheAgent(mission.agentId)(["rm", "-f", "--", path])).ok;
    },
    inputsOf: (mission) => {
      const dir = inputsOf(mission);
      if (!statFile(dir)?.isDirectory) return [];
      return listDir(dir)
        .filter((entry) => entry.isFile)
        .map((entry) => ({ name: entry.name, path: join(dir, entry.name), size: statFile(join(dir, entry.name))?.size ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    ownBytes: (mission, path, max) => {
      try {
        // Its agent writes this folder: read through what was opened, so a link put there since, or one where a folder on
        // the way was, is never followed out of it with the daemon's rights.
        const opened = openBeneath([ownOf(mission)], path);
        if (typeof opened === "string") return null;
        try {
          return opened.isDirectory || opened.size > max ? null : readBeneath(opened);
        } finally {
          closeBeneath(opened);
        }
      } catch {
        return null;
      }
    },
  };
}

/**
 * What came with a person's note (`missions/note-keeping.ts`), in a folder of the note's own under `notes/` of the
 * mission's folder, outside its worktree: written, and taken away again, as the mission's agent. `opensIn`: the folders
 * that agent may use, a mission's own command context (`commandContext`), beside the ones it may only read.
 */
export function noteFilePorts(
  params: { config: () => GlobalConfig; registry: Pick<AgentRegistry, "get"> },
  asTheAgent: (agentId: string) => AsAgent,
  opensIn: (mission: Mission) => readonly string[],
): Pick<MissionsDeps, "keepNoteFile" | "dropNote" | "opensFolder"> {
  const ownOf = (mission: Pick<Mission, "agentId" | "id">) => ownFolderOf(privateWorkspace(params.config().daemon.workspaceDir, mission.agentId), mission.id);
  return {
    keepNoteFile: async (mission, note, name, bytes) => {
      const dir = join(ownOf(mission), NOTES_DIR, note);
      const made = await asTheAgent(mission.agentId)(["mkdir", "-p", dir]);
      if (!made.ok) throw new Error(made.out.trim() || `${dir} could not be made`);
      const path = join(dir, name);
      await writeFileAsAgent(mission.agentId, path, bytes);
      return path;
    },
    dropNote: async (mission, note) => {
      const gone = await asTheAgent(mission.agentId)(["rm", "-rf", "--", join(ownOf(mission), NOTES_DIR, note)]);
      if (!gone.ok) throw new Error(gone.out.trim() || "it could not be removed");
    },
    opensFolder: async (mission, path) => {
      const agent = params.registry.get(mission.agentId);
      if (!agent) return false;
      const within = [...opensIn(mission), ...agent.config.workspaceReadOnlyRoots].some((root) => {
        try {
          resolveWithin(root, path);
          return true;
        } catch {
          return false;
        }
      });
      // Its folders by the config, and its user by the system: a folder may be named for it and closed to it all the same.
      return within && (await asTheAgent(mission.agentId)(["sh", "-c", 'test -r "$1" && test -x "$1"', "sh", path])).ok;
    },
  };
}
