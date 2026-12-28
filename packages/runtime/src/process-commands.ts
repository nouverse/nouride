/**
 * The commands a long-lived process started that still run: Linux reads `/proc`, macOS asks `ps`.
 *
 * Exists for two things. Whether an external agent's coding CLI with no prompt running is idle: Claude Code runs a
 * command left "in the background" in a shell that leads a session of its own, under its own process, and it goes on
 * after the prompt that started it has ended (measured on the box, 2026-10-28: `claude` → `bash` with its own sid →
 * `sleep`). The idle sweep stopped the CLI five minutes after its last prompt, and the command with it. A process the
 * CLI runs in its own session is not counted. And what such a command is, for the chat it was left running in: its
 * line and when it began, where nothing else said it ran but the agent's "Working".
 *
 * What a command starts in a session of its own is part of that command, and is not listed beside it: a build that
 * starts a worker is one thing left running, and a worker begun while another chat was answered is not that chat's.
 *
 * Nothing on another system, or where nothing can be read: the caller then goes by the time alone, as before.
 */

import { fileOwner, listDir } from "./fs.ts";
import { readTextFileSync } from "./read-at-once.ts";
import { commandGroupOf } from "./process-agents.ts";
import { systemProgram } from "./process-shell.ts";

/** How far up a command's parents are followed to the process: a shell, a wrapper, the command — never this many. */
const MAX_DEPTH = 32;
/** `/proc`'s clock ticks a second (`USER_HZ`), 100 on every architecture Linux runs on. */
const TICKS_A_SECOND = 100;

/** A command a process started that still runs: the process leading it, its line for a person, when it began. */
export interface CommandUnder {
  group: number;
  line: string;
  /** Milliseconds since the epoch; null where the system did not say. */
  startedAt: number | null;
}

/** One process as the listing reads it. `leads`: it leads a session (Linux) or a process group (macOS) of its own. */
interface Listed {
  pid: number;
  parent: number;
  leads: boolean;
  startedAt: number | null;
  line: () => string;
}

/** How many processes under `pid` lead a session of their own: the commands it started, still running. */
export function commandsRunningUnder(pid: number): number {
  return commandsListedUnder(pid).length;
}

/** The commands under `pid` that still run, each with its line and start (`CommandUnder`). */
export function commandsListedUnder(pid: number): CommandUnder[] {
  const listed = process.platform === "linux" ? fromProc() : process.platform === "darwin" ? fromPs(psListing()) : [];
  return commandsAmong(listed, commandGroupOf(pid));
}

/** The leaders among `listed` with `root` up their parents and no other leader on the way: the commands it started. */
function commandsAmong(listed: Listed[], root: number): CommandUnder[] {
  const byPid = new Map(listed.map((one) => [one.pid, one]));
  const commands: CommandUnder[] = [];
  for (const one of listed) {
    if (!one.leads || one.pid === root) continue;
    let at: number | undefined = one.parent;
    for (let depth = 0; at !== undefined && at > 1 && depth < MAX_DEPTH; depth += 1) {
      if (at === root) {
        commands.push({ group: one.pid, line: commandLine(one.line()), startedAt: one.startedAt });
        break;
      }
      const above = byPid.get(at);
      if (above?.leads) break;
      at = above?.parent;
    }
  }
  return commands;
}

/**
 * A command's line as a person would read it. Claude Code runs a command in a shell that first reads its own snapshot of
 * the person's shell, then `eval '<the command>'`: the command is that, its quotes as the agent wrote them.
 */
function commandLine(line: string): string {
  const evaled = / eval '((?:[^']|'\\'')*)'/.exec(line);
  return (evaled ? evaled[1]!.replace(/'\\''/g, "'") : line).replace(/\s+/g, " ").trim();
}

function fromProc(): Listed[] {
  const boot = bootedAt();
  const listed: Listed[] = [];
  for (const entry of listDir("/proc")) {
    if (!/^\d+$/.test(entry.name)) continue;
    const stat = readOrNull(`/proc/${entry.name}/stat`);
    if (!stat) continue;
    // `comm` sits in parentheses and may hold spaces or parentheses itself: count from the last `)`. What follows is
    // state, ppid, pgrp, session, … with the start time at 19 (the file's 22nd field), in ticks since the boot.
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    // A command that ended and was not reaped yet is not running: a zombie, `Z`.
    if (fields[0] === "Z") continue;
    const pid = Number(entry.name);
    const ticks = Number(fields[19]);
    listed.push({
      pid,
      parent: Number(fields[1]),
      leads: Number(fields[3]) === pid,
      startedAt: boot !== null && Number.isFinite(ticks) ? boot + Math.round((ticks / TICKS_A_SECOND) * 1000) : null,
      line: () => (readOrNull(`/proc/${pid}/cmdline`) ?? "").replace(/\0/g, " "),
    });
  }
  return listed;
}

/** When this machine booted, from `/proc/stat`'s `btime`, in milliseconds since the epoch; null where unread. */
function bootedAt(): number | null {
  const seconds = /^btime (\d+)$/m.exec(readOrNull("/proc/stat") ?? "")?.[1];
  return seconds ? Number(seconds) * 1000 : null;
}

/** A running process that says a flag, with the flag's value; `uid`, who runs it, where the system says so. */
export interface ProcessSaying {
  pid: number;
  value: string;
  uid?: number;
}

/**
 * Each running process whose command line says `<flag>=<value>`, with that value: a browser names the profile it has
 * open that way (`--user-data-dir`), whichever user runs it.
 */
export function processesSaying(flag: string): ProcessSaying[] {
  if (process.platform === "darwin") return sayingInPs(psListing(), flag);
  if (process.platform !== "linux") return [];
  return listDir("/proc").flatMap((entry) => {
    if (!/^\d+$/.test(entry.name)) return [];
    const said = (readOrNull(`/proc/${entry.name}/cmdline`) ?? "").split("\0").find((word) => word.startsWith(`${flag}=`));
    if (!said) return [];
    const uid = fileOwner(`/proc/${entry.name}`);
    return [{ pid: Number(entry.name), value: said.slice(flag.length + 1), ...(uid === null ? {} : { uid }) }];
  });
}

/** Whether a process may be one of the user's whose folder `folder` is: run by that user, by root or as this one is. Where that cannot be told, yes. */
export function mayBeOwners({ uid }: Pick<ProcessSaying, "uid">, folder: string): boolean {
  const owner = fileOwner(folder);
  return uid === undefined || owner === null || uid === owner || uid === 0 || uid === process.getuid?.();
}

/** The same in a `ps` listing, which says a command's words with only spaces between: a value ends at the next flag. */
export function sayingInPs(text: string, flag: string): ProcessSaying[] {
  return text.split("\n").flatMap((row) => {
    const pid = Number(/^\s*(\d+)\s/.exec(row)?.[1]);
    const at = row.indexOf(` ${flag}=`);
    return pid && at >= 0 ? [{ pid, value: row.slice(at + flag.length + 2).split(" --")[0]!.trim() }] : [];
  });
}

function psListing(): string {
  try {
    return new TextDecoder().decode(Bun.spawnSync([systemProgram("ps"), "-axo", "pid=,ppid=,pgid=,stat=,lstart=,command="]).stdout);
  } catch {
    return "";
  }
}

/**
 * `ps -axo pid=,ppid=,pgid=,stat=,lstart=,command=` read: `  123   120   123 Ss   Sat Nov 21 20:11:02 2026 bash -c …`,
 * the start five words. macOS keeps no session leader's id to read, so a command is one that leads its process group,
 * as a shell started in a session of its own does.
 */
function fromPs(text: string): Listed[] {
  return text.split("\n").flatMap((row) => {
    const cells = row.trim().split(/\s+/);
    if (cells.length < 10 || cells[3]!.startsWith("Z")) return [];
    const pid = Number(cells[0]);
    const started = Date.parse(cells.slice(4, 9).join(" "));
    const line = cells.slice(9).join(" ");
    return Number.isInteger(pid) ? [{ pid, parent: Number(cells[1]), leads: Number(cells[2]) === pid, startedAt: Number.isFinite(started) ? started : null, line: () => line }] : [];
  });
}

/** The commands under `root` in a `ps` listing (`fromPs`): what macOS answers, read the same way on any system. */
export function commandsInPs(text: string, root: number): CommandUnder[] {
  return commandsAmong(fromPs(text), root);
}

/** A process can exit between the listing and the read; that is not an error here. */
function readOrNull(path: string): string | null {
  try {
    return readTextFileSync(path);
  } catch {
    return null;
  }
}
