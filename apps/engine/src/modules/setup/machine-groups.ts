/**
 * The machine's groups an agent's user is in beside Nouride's own (`[security] machine_groups` in its pack): listed,
 * given and taken away by `nouride agent machine-group add|rm|list`, with no line of its `config.toml` edited by hand.
 * A person asks an agent for it in a chat ("let it use Docker"), the agent runs the command, and an admin answers the
 * question it raises, at every level. Nobody has to know what a group is to say yes or no.
 *
 * The root helper is asked first, since it holds the rule: it gives the group, or says why not (the daemon's own
 * group, one that administers the machine, one the machine does not have). Then the pack is written as the Files tab's
 * save writes it (`files.ts`): the version before kept, the agent reloaded, audited. A pack that could not be written
 * has the helper asked for the list as it was, so no group is held that the pack does not show. A group an
 * administrator gave by hand is in no pack, and is neither listed here nor taken away.
 */

import { parseToml } from "@nouride/runtime";
import type { AgentRegistry } from "@nouride/persona";
import { machineGroupRefusal, type LoadedAgent } from "@nouride/shared";
import { removeTomlKey, removeTomlTable, upsertTomlTable } from "@/modules/config/edit.ts";
import type { FileService } from "./files.ts";

/** Why a change was not made, for the route's status and the command to read. */
export type MachineGroupRefusal = "agent" | "name" | "host" | "old" | "refused" | "already" | "unknown" | "conflict" | "unsaved";

export type MachineGroupChange = { ok: true; group: string; groups: string[]; said: string } | { ok: false; refused: MachineGroupRefusal; error: string };

/** How the agent's coding CLI comes to hold a change: stopped now, at its next turn, or there is none running. */
export type CliRenewal = "now" | "next-turn" | "none";

export interface MachineGroupsDeps {
  registry: Pick<AgentRegistry, "get">;
  files: Pick<FileService, "read" | "write">;
  /**
   * The root helper asked to bring the agent's user to its pack's groups, with `machineGroups` in place of the pack's
   * own. Absent where the agents share Nouride's own user: there is no user of the agent's to put in a group.
   */
  set?: (agent: LoadedAgent, machineGroups: readonly string[]) => Promise<{ how: "set" } | { how: "old" } | { how: "refused"; why: string }>;
  /** Whether the machine has a group of this name, where that can be read; null where it cannot. */
  exists?: (group: string) => boolean | null;
  /** The agent's coding CLI, whose processes keep the groups they started with, started again. */
  renewCli?: (agentId: string) => Promise<CliRenewal>;
}

const NO_USERS = "On this install the agents run as Nouride's own user, so there is no user of the agent's to put in a group. Give the group to the account Nouride runs as, on the machine itself.";
const OLD_HELPER = "The part of Nouride that runs as root is from an earlier release and gives no group of the machine's. Run the installer once as root, then ask again.";

/** `[security] machine_groups` as written in the pack's file. */
function writtenGroups(text: string): string[] {
  const parsed = text.trim() ? parseToml<{ security?: { machine_groups?: unknown } }>(text) : {};
  const groups = parsed.security?.machine_groups;
  return Array.isArray(groups) ? groups.filter((group): group is string => typeof group === "string") : [];
}

/** The file with `groups` as its list: the key taken away when there are none, and `[security]` with the last of it. */
function withGroups(text: string, groups: readonly string[]): string {
  if (groups.length > 0) return upsertTomlTable(text, "security", { machine_groups: [...groups] });
  const without = removeTomlKey(text, "security", "machine_groups");
  const left = parseToml<{ security?: Record<string, unknown> }>(without).security;
  return left && Object.keys(left).length === 0 ? removeTomlTable(without, "security").replace(/(?<!\n)\n+$/, "\n") : without;
}

/** A reason as a sentence. One that opens with the group's name keeps it as the machine spells it: `Sudo` is no group. */
function sentence(why: string, group: string): string {
  return `${why.startsWith(group) ? why : `${why[0]?.toUpperCase() ?? ""}${why.slice(1)}`}.`;
}

export class MachineGroups {
  constructor(private readonly deps: MachineGroupsDeps) {}

  /** The groups its pack lists, and whether this install can give one; null where there is no such agent. */
  list(agentId: string): { groups: string[]; given: boolean } | null {
    const agent = this.deps.registry.get(agentId);
    return agent ? { groups: [...(agent.config.machineGroups ?? [])], given: this.deps.set !== undefined } : null;
  }

  /**
   * Why `group` cannot be given to the agent, or taken from it, or null where the helper is to be asked. Asked by the
   * `nouride` tool's gate too, so an agent is refused before an admin is asked about a change that could not be made.
   */
  check(agentId: string, group: string, change: "add" | "rm"): { refused: MachineGroupRefusal; error: string } | null {
    const agent = this.deps.registry.get(agentId);
    if (!agent) return { refused: "agent", error: `No agent called "${agentId}".` };
    const name = machineGroupRefusal(group);
    if (name) return { refused: "name", error: sentence(name, group) };
    if (!this.deps.set) return { refused: "host", error: NO_USERS };
    const listed = (agent.config.machineGroups ?? []).includes(group);
    if (change === "add" && listed) return { refused: "already", error: `${agentId} is in this machine's ${group} group already.` };
    if (change === "rm" && !listed) {
      return { refused: "unknown", error: `${group} is not a group Nouride gave ${agentId}. One given to its user by hand on the machine is not Nouride's to take away.` };
    }
    if (change === "add" && this.deps.exists?.(group) === false) return { refused: "refused", error: `This machine has no group named ${group}.` };
    return null;
  }

  async add(input: { agentId: string; group: string; actor: string }): Promise<MachineGroupChange> {
    return this.change(input, "add");
  }

  async remove(input: { agentId: string; group: string; actor: string }): Promise<MachineGroupChange> {
    return this.change(input, "rm");
  }

  private async change(input: { agentId: string; group: string; actor: string }, change: "add" | "rm"): Promise<MachineGroupChange> {
    const group = input.group.trim();
    const refused = this.check(input.agentId, group, change);
    if (refused) return { ok: false, ...refused };
    const agent = this.deps.registry.get(input.agentId)!;
    const before = agent.config.machineGroups ?? [];
    const next = change === "add" ? [...before, group] : before.filter((one) => one !== group);
    const set = await this.deps.set!(agent, next);
    if (set.how === "old") return { ok: false, refused: "old", error: OLD_HELPER };
    if (set.how === "refused") return { ok: false, refused: "refused", error: sentence(set.why, group) };
    // A write that throws (a pack's folder that cannot be written) is a pack not written, as one refused is.
    const saved = await this.write(input.agentId, input.actor, group, change).catch((err: unknown): MachineGroupChange => ({ ok: false, refused: "unsaved", error: `Saved nothing: ${err instanceof Error ? err.message : String(err)}` }));
    if (saved) {
      // Given and not written: taken back, so the agent holds no group its pack does not show.
      await this.deps.set!(agent, before);
      return saved;
    }
    const renewed = (await this.deps.renewCli?.(input.agentId)) ?? "none";
    return { ok: true, group, groups: next, said: saidOf(agent.config.displayName || input.agentId, group, change, renewed) };
  }

  /** The pack's file with the group in its list or out of it, saved as the Files tab saves it; null once saved. */
  private async write(agentId: string, actor: string, group: string, change: "add" | "rm"): Promise<MachineGroupChange | null> {
    const read = await this.deps.files.read(agentId, "config.toml");
    if ("error" in read) return { ok: false, refused: "agent", error: read.error };
    let content: string;
    try {
      const written = writtenGroups(read.content);
      const next = change === "add" ? [...written.filter((one) => one !== group), group] : written.filter((one) => one !== group);
      content = withGroups(read.content, next);
    } catch (err) {
      return { ok: false, refused: "unsaved", error: `Saved nothing: ${err instanceof Error ? err.message : String(err)}` };
    }
    if (content === read.content) return null;
    const saved = await this.deps.files.write({ agentId, name: "config.toml", content, expected: read.content, actor, details: { via: "machine_groups", [change === "add" ? "added" : "removed"]: group } });
    if (saved.ok) return null;
    return { ok: false, refused: "conflict" in saved ? "conflict" : "unsaved", error: saved.error };
  }
}

/** What was done, and from when the agent's commands hold it: its coding CLI's own shell keeps the groups it started with. */
function saidOf(name: string, group: string, change: "add" | "rm", renewed: CliRenewal): string {
  const done = change === "add" ? `${name} is in this machine's ${group} group now.` : `${name} is out of this machine's ${group} group.`;
  const holds = change === "add" ? "hold it" : "are without it";
  if (renewed === "now") return `${done} Its coding CLI was stopped, and starts again at its next message: its commands ${holds} from then.`;
  if (renewed === "next-turn") {
    return `${done} Its coding CLI is at work and starts again at its next turn: its own shell's commands ${holds} from then, and the ones run through Nouride's terminal (\`exec\`) already.`;
  }
  return `${done} Its commands ${holds} from the next one.`;
}
