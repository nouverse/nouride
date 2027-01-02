/**
 * An agent's command, run as that agent's own user (0.8.0, `packages/isolation`).
 *
 * Boot finds `nouride-run` — the root helper's socket, or the daemon itself being root on a Box — and hands this module
 * the client's command line to put in front of an agent's command. Nothing else in the spawn path changes: the client
 * is the child the daemon starts, its stdin, stdout, stderr and exit are the command's, and stopping it stops the
 * command. Where boot found no helper, or a command names no agent — the daemon's own `git`, `ffmpeg` — the command
 * runs as the daemon's user, as before.
 *
 * One thing the client cannot pass on: what the command is doing. It runs in a process group of the helper's making,
 * as another user, so the daemon reads it by the command's own pid, which the client writes to a file once the helper
 * says it — `processGroupActivity` looks it up here.
 */

import { NourideError } from "@nouride/shared";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTextFileSync } from "./read-at-once.ts";
import { removePath } from "./remove.ts";

/** How an agent's command reaches its user, from boot (`@nouride/isolation`). */
export interface AgentCommands {
  /** The client's command line for `agent`, run in `cwd`, writing the command's pid to `pidFile`. */
  prefix(agent: string, cwd: string | undefined, pidFile: string): string[];
  /** The command line that writes its stdin to `path` as `agent` (`writeFileAsAgent`). */
  put(agent: string, path: string): string[];
  /** The command line that writes its stdin into a new file in a tree, as `agent` or, null, the daemon (`writeUnder`). */
  putUnder(agent: string | null, args: readonly string[]): string[];
  /** The command line that reads files in a tree as `agent`, through no link (`readUnder`). */
  getUnder(agent: string, args: readonly string[]): string[];
}

let through: AgentCommands | null = null;
/**
 * Agents whose user was removed with them (`agentUserGone`). The helper makes a user for whatever id a command names,
 * which is how a new agent gets one at its first command; for a deleted agent it made the account again. On the live
 * box the delete removed `nr-e2e-live` and, in the same second, a command still on its way as that agent brought the
 * user and its folders back.
 */
const gone = new Set<string>();
/** Each running client's pid file, by the client's pid — the pid the daemon holds. */
const pidFiles = new Map<number, string>();
let made = 0;

/**
 * Why no agent's command runs at all, where this install runs each agent as its own user and the helper did not answer
 * at boot: run as the daemon's own user instead, every agent's command would reach every other agent's folder and every
 * person's folder given to any of them, with nothing said. Null where commands run as they should.
 */
let refusing: string | null = null;

/** Run agents' commands through the helper from now on — or, with null, as the daemon's user again. */
export function runAgentCommandsThrough(commands: AgentCommands | null): void {
  through = commands;
  refusing = null;
}

/** No agent's command runs from now on, for `reason`: what the daemon's own commands do is unchanged. */
export function refuseAgentCommands(reason: string): void {
  through = null;
  refusing = reason;
}

/** `agent`'s user is being removed with it: from here on nothing is run or written as that agent. */
export function agentUserGone(agent: string): void {
  gone.add(agent);
}

/** An agent of that id is there again (made anew, or the daemon readies it): commands run as it as before. */
export function agentUserBack(agent: string): void {
  gone.delete(agent);
}

/** Refused, by name: a command for an agent that was deleted is a fault of whoever still asks for it. */
function refuseGone(agent: string): void {
  if (refusing) throw new NourideError("agent_users_missing", `no agent's command runs: ${refusing}`, `No agent's command runs on this install now: ${refusing}`);
  if (gone.has(agent)) throw new NourideError("agent_deleted", `the agent ${agent} was deleted, and nothing runs or is written as its user any more`, "That agent has been deleted.");
}

/** Whether agents' commands run as their own users. */
export function agentCommandsHaveOwnUsers(): boolean {
  return through !== null;
}

/** Whether they run as the daemon's user: neither this nor the other where none runs at all (`refuseAgentCommands`). */
export function agentCommandsRunAsDaemon(): boolean {
  return through === null && refusing === null;
}

/**
 * The mode of a file the daemon writes for an agent's commands to read — a job's log, an attachment, a tool's long
 * output. `0640` where each agent is its own user: the folder it is written in is the agent's group's (the helper
 * makes it so), and the file takes that group. `0600` otherwise, the daemon's alone, as it always was.
 */
export function agentReadableMode(): number {
  return through ? 0o640 : 0o600;
}

/** The command line that writes a file as `agent`; null where agents' commands run as the daemon's user. */
export function putAsAgent(agent: string, path: string): string[] | null {
  if (refusing) refuseGone(agent);
  if (!through) return null;
  refuseGone(agent);
  return through.put(agent, path);
}

/** The command line that writes a new file in a tree as `agent` or the daemon; null where there is no helper. */
export function putUnderAs(agent: string | null, args: readonly string[]): string[] | null {
  if (agent && refusing) refuseGone(agent);
  if (!through) return null;
  if (agent) refuseGone(agent);
  return through.putUnder(agent, args);
}

/** The command line that reads files in a tree as `agent`; null where there is no helper. */
export function getUnderAs(agent: string, args: readonly string[]): string[] | null {
  if (refusing) refuseGone(agent);
  if (!through) return null;
  refuseGone(agent);
  return through.getUnder(agent, args);
}

/**
 * `cmd` as `agent` runs it: behind the client where boot found the helper, unchanged otherwise. The pid file, when
 * there is one, is the caller's to `trackCommand` once it has the client's pid. `cwd`: where the process the daemon
 * starts starts. Behind the client that is `/`, and the helper, which makes the agent's own folder where it is not
 * yet, takes the command where it was asked: started in that folder itself, a coding CLI messaged the moment its
 * agent was made failed before the helper made it, and was said not to be installed.
 */
export function asItsAgent(cmd: string[], agent: string | undefined, cwd: string | undefined): { cmd: string[]; pidFile?: string; cwd: string | undefined } {
  if (agent && refusing) refuseGone(agent);
  if (!through || !agent) return { cmd, cwd };
  refuseGone(agent);
  made += 1;
  const pidFile = join(tmpdir(), `nouride-command-${process.pid}-${made}.pid`);
  return { cmd: [...through.prefix(agent, cwd, pidFile), ...cmd], pidFile, cwd: "/" };
}

/** The client `clientPid` writes its command's pid to `pidFile`. Forgotten, and the file removed, by `untrackCommand`. */
export function trackCommand(clientPid: number, pidFile: string | undefined): void {
  if (pidFile) pidFiles.set(clientPid, pidFile);
}

export function untrackCommand(clientPid: number): void {
  const file = pidFiles.get(clientPid);
  if (!file) return;
  pidFiles.delete(clientPid);
  removePath(file);
}

/** The process group a pid the daemon holds stands for: the command's, where it runs as its agent and has started. */
export function commandGroupOf(pid: number): number {
  const file = pidFiles.get(pid);
  if (!file) return pid;
  try {
    const own = Number(readTextFileSync(file).trim());
    return Number.isInteger(own) && own > 0 ? own : pid;
  } catch {
    return pid;
  }
}
