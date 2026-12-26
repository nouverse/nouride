/**
 * The processes of the agents' coding CLIs: one an agent, and another beside it while the agent moves to its next account
 * with something still at work in the first.
 *
 * A process runs on one account, the token it was started with, and serves every conversation of its agent. An account
 * that reached its limit while another conversation was at work, or a command was left running, could not be left: the
 * process would have been stopped under them. So every message went back to the spent account, and failed there. Now the
 * agent's turns go to a second process, on its next account, and the first ends what is at work in it: it takes no
 * new turn, and is stopped once nothing is (`stopIdle`).
 *
 * Only for a CLI whose account is a token (`CliRow.sharedLogin`). One that reads its sign-in from the agent's folder has
 * the one account there, and one process.
 *
 * Each process has its own record of what its sessions left running (`left-running.ts`): whose a command is, is told by
 * who was at work in that process as it began.
 */

import { createLogger } from "@nouride/shared";
import type { CommandUnder } from "@nouride/runtime";
import type { CliConnection } from "./connection.ts";
import { LeftRunning, REPORT_GRACE_MS, type CommandLeft, type LeftRunningFile } from "./left-running.ts";
import type { OwnChat, OwnWords } from "./own-words.ts";

const log = createLogger("external-agents");

/** A CLI with no prompt running this long, and no command of its own, is stopped; the next message starts it again. */
const IDLE_MS = 5 * 60_000;

/**
 * How long what a CLI said by itself keeps its process for the turn its chat was woken for. One that has not come by then
 * may never (its chat's connection was removed, the turn was refused), or waits behind a turn that works on for longer.
 * Nothing is lost: the words are kept without the process, and the next turn there is told them, the woken one too.
 */
const WOKEN_TURN_MS = 60 * 60_000;

/** One running CLI, and what it was started with. */
export interface CliProcess {
  readonly cli: CliConnection;
  /** The account it runs on. */
  readonly account: string;
  /** Everything it was started with, as one value: a turn that wants another is given another process. */
  stamp: string;
  /** Each secret it was started with, hashed, by its variable: which of them a turn's shell lacks (`fresh-secrets.ts`). */
  readonly secrets: Record<string, string>;
  readonly left: LeftRunning;
}

export interface ProcessesDeps {
  /** The chats whose CLI was left running a command, by session. */
  file?: LeftRunningFile;
  commandsUnder: (pid: number) => number;
  commandsListed: (pid: number) => readonly CommandUnder[];
  /** What the CLIs said by themselves that no turn has read yet. */
  words?: Pick<OwnWords, "waits" | "keeps">;
  idleMs?: number;
}

export class CliProcesses {
  /** Every agent's, one that has ended too, until the agent's next turn has another. */
  private readonly by = new Map<string, CliProcess[]>();
  /** The one each agent's turns go to. */
  private readonly turns = new Map<string, CliProcess>();
  /** Since when nothing was seen at work in one no turn goes to. */
  private readonly resting = new WeakMap<CliProcess, number>();
  /** What each process's sessions left running, by its record: the file holds them all as one. */
  private readonly written = new Map<object, Record<string, OwnChat>>();
  /** What the last daemon's CLIs left, taken at the start (`interrupted`). */
  private readonly before: LeftRunning;

  constructor(private readonly deps: ProcessesDeps) {
    this.before = this.record(() => deps.file?.load() ?? {});
  }

  /** What a new process's sessions will leave running, written down beside what the others' did. */
  record(load: LeftRunningFile["load"] = () => ({})): LeftRunning {
    const { file, commandsUnder, commandsListed } = this.deps;
    const mine = {};
    const save = (left: Record<string, OwnChat>) => {
      if (Object.keys(left).length > 0) this.written.set(mine, left);
      else this.written.delete(mine);
      file?.save(Object.assign({}, ...this.written.values()));
    };
    return new LeftRunning(file && { load, save }, commandsUnder, commandsListed);
  }

  /** The process an agent's turns go to, still running or not; none before its first. */
  current(agentId: string): CliProcess | undefined {
    return this.turns.get(agentId);
  }

  /** Those that run: an agent's, or every agent's. */
  running(agentId?: string): CliProcess[] {
    const all = agentId === undefined ? [...this.by.values()].flat() : (this.by.get(agentId) ?? []);
    return all.filter((one) => one.cli.closed === null);
  }

  of(cli: CliConnection): CliProcess | undefined {
    return this.by.get(cli.agentId)?.find((one) => one.cli === cli);
  }

  /** The one a conversation's session is open in, by the conversation's key. */
  holding(agentId: string, key: string): CliProcess | undefined {
    return this.by.get(agentId)?.find((one) => one.cli.sessionOf(key) !== undefined);
  }

  /** An agent's turns go to this one from here. What its processes that have ended left running ended with them. */
  turnsTo(process: CliProcess): void {
    const { agentId } = process.cli;
    const others = (this.by.get(agentId) ?? []).filter((one) => one !== process);
    for (const one of others) if (one.cli.closed !== null) one.left.ended(agentId);
    this.by.set(agentId, [...others.filter((one) => one.cli.closed === null), process]);
    this.turns.set(agentId, process);
  }

  /** Whether something is at work in one: a turn, or a command or a helper it left running. Stopped, it takes that with it. */
  inUse({ cli }: CliProcess): boolean {
    return cli.busy || cli.held || this.commandsOf(cli) > 0;
  }

  commandsOf(cli: CliConnection): number {
    return this.before.commandsOf(cli);
  }

  /**
   * Those with nothing at work stopped: the one an agent's turns go to once no prompt has used it for the idle time, to be
   * started again by its next turn, and one they no longer go to as soon as it rests (`rests`).
   */
  async stopIdle(now: number): Promise<number> {
    let stopped = 0;
    for (const one of this.running()) {
      const current = this.turns.get(one.cli.agentId) === one;
      if (current && now - one.cli.lastUsed < (this.deps.idleMs ?? IDLE_MS)) continue;
      if (current ? this.inUse(one) : this.awaited(one, now) || !this.rests(one, now)) continue;
      await this.end(one);
      stopped += 1;
      log.info(current ? "an external agent's CLI was stopped after a quiet spell" : "an external agent's CLI on the account it left was stopped: nothing is at work in it any more", { agent_id: one.cli.agentId, cli: one.cli.row.id, account: one.account });
    }
    return stopped;
  }

  /**
   * Whether one with nothing at work in it may have more to say: of a command that has ended, or on from what no turn has
   * read yet. Stopped for another account, it would say it to nobody. Until it has rested, whichever turn that waits for.
   */
  owes(one: CliProcess, now: number): boolean {
    return (one.left.owing || this.deps.words?.keeps(one.cli.agentId) === true) && !this.rests(one, now);
  }

  /** Whether a chat was woken for what one said, and its turn may still come to read that there (`WOKEN_TURN_MS`). */
  private awaited(one: CliProcess, now: number): boolean {
    return now - one.cli.lastUsed < WOKEN_TURN_MS && this.deps.words?.waits(one.cli.agentId) === true;
  }

  /**
   * Whether nothing was at work in a process at two looks `REPORT_GRACE_MS` apart, and it said nothing by itself between
   * them: what a CLI says of a command that has just ended comes seconds after its end, and nobody saw when that was.
   */
  private rests(one: CliProcess, now: number): boolean {
    const since = this.inUse(one) ? undefined : (this.resting.get(one) ?? now);
    if (since === undefined) this.resting.delete(one);
    else this.resting.set(one, one.cli.lastUsed > since ? now : since);
    return since !== undefined && one.cli.lastUsed <= since && now - since >= REPORT_GRACE_MS;
  }

  /** One stopped with nothing at work in it. */
  async end(one: CliProcess): Promise<void> {
    one.left.ended(one.cli.agentId);
    await one.cli.close();
  }

  /** An agent's processes stopped, whatever is at work in them: all of them, or those on `account`. */
  async stop(agentId: string, account?: string): Promise<void> {
    await Promise.all(this.running(agentId).map((one) => (account === undefined || one.account === account ? one.cli.close() : undefined)));
  }

  /** The agents a restart waits for the CLI of, as for a background job: one row an agent, from the first of its processes at work. */
  working(now: number): { id: string; command: string; startedAt: number }[] {
    return [...this.by.keys()].flatMap((agentId) =>
      this.running(agentId).flatMap((one) => one.left.working([[agentId, one.cli]], now)).sort((a, b) => a.startedAt - b.startedAt).slice(0, 1),
    );
  }

  /** What a chat's sessions left running, in whichever process of their agent's. */
  leftIn(gatewayId: string, chatId: string, now: number, chatOf: (key: string) => OwnChat | undefined): CommandLeft[] {
    return this.running().flatMap((one) => one.left.leftIn(new Map([[one.cli.agentId, one.cli]]), gatewayId, chatId, now, chatOf));
  }

  /** The same of every conversation, for one agent or all. */
  leftNow(agentId: string | undefined, now: number): CommandLeft[] {
    return this.running(agentId).flatMap((one) => one.left.leftNow(new Map([[one.cli.agentId, one.cli]]), now));
  }

  /** The chats whose CLI's command the last daemon was stopped with, taken once. */
  interrupted(): OwnChat[] {
    return this.before.interrupted();
  }
}
