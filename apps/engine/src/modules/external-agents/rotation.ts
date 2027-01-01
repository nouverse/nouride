/**
 * An agent moved to its next account when the one it is on reaches a limit.
 *
 * A turn failed on "You've reached your Fable limit" and the person moved the chat back by hand, with a second account
 * signed in beside the first. An agent with several accounts (`[external] profile` as a list) is now started on the
 * next one and the message sent again, once. Three things it stands on, each seen on a real CLI before this was built:
 *
 * - A session opened under one account's token is loaded under another's in the same folder, and the model still has
 *   what was said: the account is the token the CLI starts with, and the folder stays the first account's.
 * - A limit is known from the refusal's data (`CliRow.limit`), never from its sentence. Where a CLI's refusal marks
 *   none, from what its maker says of the account's use at that moment: a window used up (`refusedAt`).
 * - It may be one model's alone: the same account went on answering on another model. So a mark is an account's for a
 *   model, and an agent moves only for a turn on that model.
 *
 * The limit is the account's and the move is the agent's: every agent on an account reads its marks, and each moves by
 * its own list, in its own folder. Nothing is switched for every agent at once.
 *
 * And a limit is the account's of the process that refused. An agent at work in two of them (`processes.ts`) is on its
 * next account while a message sent before the move is refused on the one it left: read as the account it is on, that
 * refusal marked the new one. So what a refusal and a use are read of is always named (`refused`, `used`).
 */

import { AcpError, timeOf, type CliRow, type CliUse } from "@nouride/acp";
import { NourideError, type ExternalAgentConfig } from "@nouride/shared";
import { failedInPrompt } from "./connection.ts";
import type { AccountUse } from "./use.ts";

/** An account at a limit for a model, or near one: until when, and whether the CLI said so. */
export interface LimitMark {
  until: number;
  /** The CLI named the end. Where it did not, `until` is when the account is tried again. */
  known: boolean;
  /**
   * Near a limit, not at it: the share of that limit used when its CLI last said, from 0 to 1. Absent: a message was
   * refused. Kept under `ANY_MODEL`, and read only by an agent that asked to move on early (`move_at`).
   */
  near?: number;
  /** Marked from the account's use as its maker said it, not a refusal: a later word that it has room lifts it. */
  read?: true;
}

/** The model a mark of nearness is kept under: the limit it is near is the account's, whatever model runs. */
const ANY_MODEL = "*";

/**
 * The model a mark of a window used up is kept under, read as every model's: a limit of the account's own, its use
 * read before any message was refused (`seen`).
 */
const EVERY_MODEL = "**";

/**
 * How long a limit that named no end is held: an hour. Trying again costs one refused message and the CLI started
 * again, a few seconds; holding longer leaves the first account unused after its limit has turned. A choice of this
 * code, not something the CLI said, and the words about such a mark say it is tried again, not that it ends then.
 */
export const UNSAID_END_MS = 60 * 60_000;

/**
 * The model a turn runs on where nothing names one: the CLI's own. A turn always has a model, this one at least; a call
 * with none is not a turn (a check of the CLI), and is never moved.
 */
export const OWN_MODEL = "default";

/**
 * The code of a turn not started because every account of the agent is at its limit for the turn's model, or the one it
 * is on and it cannot leave that now (`ExternalAgents.forTurn`). Its own, so it is told from a CLI that cannot answer: the
 * agent answers on another model, and is not marked as unable to.
 */
export const ACCOUNTS_SPENT = "external_accounts_spent";

/**
 * Whether a model as an account's maker names it in a limit ("Gemini 4 Hydrogen", "Claude Opus 4.6") is the model a turn
 * runs on, by the id its CLI takes ("gemini-4-hydrogen", "claude-opus-4-6-thinking"): the same letters and digits, or the
 * id going on past them. A maker names a model, a turn runs on an id: read as written, a limit of named models was
 * never the limit of a message refused on one of them (`refusedAt`).
 */
export function namesModel(named: string, id: string): boolean {
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  const name = plain(named);
  return name.length >= 3 && plain(id).startsWith(name);
}

type Kept = Record<string, LimitMark>;
export interface LimitsFile {
  load(): Kept;
  save(marks: Kept): void;
}

/** The accounts an agent has, in the order it moves through them: its list, else its one profile. */
export function accountsOf(external: ExternalAgentConfig): string[] {
  return external.accounts ?? [external.profile ?? "default"];
}

/** A value at a dotted path of a refusal's data, where every step is there. */
function at(data: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined), data);
}

/** How much of an account's fullest window for `model` is used, in percent, among those not started again; 0 where none is said. */
export function fullestFor(use: CliUse | null, model: string, now: number): number {
  let most = 0;
  for (const limit of use?.limits ?? []) {
    if (limit.models?.length && !limit.models.some((named) => named === model || namesModel(named, model))) continue;
    for (const window of limit.windows) if (window.resetsAt === null || window.resetsAt > now) most = Math.max(most, window.usedPercent);
  }
  return most;
}

/**
 * A refusal that is a limit of the account, as the row says its connector marks one, with when it ends: as the refusal
 * names it, else as its CLI `said` it (`CliUse.refusedUntil`). Null for any other failure, and for a CLI whose row says
 * nothing of limits. Only of a message the CLI had taken: a start that fails is not a limit, whatever its data.
 */
export function limitOf(row: CliRow, error: unknown, now: number, said = 0): LimitMark | null {
  if (!row.limit || !failedInPrompt(error) || !(error instanceof AcpError)) return null;
  const { code, key, value, resets } = row.limit;
  if (error.code !== code && at(error.data, key) !== value) return null;
  const until = (resets ? timeOf(at(error.data, resets)) : null) ?? said;
  return until > now ? { until, known: true } : { until: now + UNSAID_END_MS, known: false };
}

/** About how long from now, in the largest unit that fits: an estimate, said as one. */
function about(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 90) return `about ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `about ${hours} hours`;
  return `about ${Math.round(hours / 24)} days`;
}

const forModel = (model: string) => (model === OWN_MODEL || model === EVERY_MODEL ? "" : ` for \`${model}\``);
const percent = (mark: LimitMark) => `${Math.round((mark.near ?? 1) * 100)}%`;
const ends = (mark: LimitMark, now: number) => (mark.known ? `for ${about(mark.until - now)} more` : "it did not say until when");

export interface RotationDeps {
  /** Where marks are kept across a restart. Absent: in this process alone. */
  file?: LimitsFile;
  /** Whether an account can be started on: its token is kept. */
  usable: (row: CliRow, account: string) => boolean;
  /** Whether the last look at an agent's sign-in on an account found it signed out. Absent: none is known to be. */
  signedOut?: (agentId: string, account: string) => boolean;
  now?: () => number;
  /** Each mark and each move, for the audit log. */
  record?: (action: "cli_account_limited" | "cli_account_moved" | "cli_account_near" | "cli_account_room", details: Record<string, unknown>) => void;
}

export class AccountRotation {
  private kept: Kept;
  /** The account each agent's turns go to. */
  private readonly on = new Map<string, string>();

  constructor(private readonly deps: RotationDeps) {
    this.kept = deps.file?.load() ?? {};
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /**
   * The mark on an account for a model, where it still holds: its own, else a window of the account's used up, which
   * holds for every model. One whose time has come is dropped.
   */
  limited(cli: string, account: string, model: string): LimitMark | null {
    return this.held(`${cli}|${account}|${model}`) ?? (model === ANY_MODEL ? null : this.held(`${cli}|${account}|${EVERY_MODEL}`));
  }

  private held(key: string): LimitMark | null {
    const mark = this.kept[key];
    if (!mark) return null;
    if (mark.until > this.now()) return mark;
    const { [key]: _over, ...rest } = this.kept;
    this.kept = rest;
    this.deps.file?.save(rest);
    return null;
  }

  /** Every mark an account holds now, by model, for where accounts are listed. */
  limitsOf(cli: string, account: string): ({ model: string } & LimitMark)[] {
    const prefix = `${cli}|${account}|`;
    return Object.keys(this.kept).flatMap((key) => {
      const model = key.startsWith(prefix) ? key.slice(prefix.length) : null;
      const mark = model === null ? null : this.held(key);
      return mark && model !== null ? [{ model, ...mark }] : [];
    });
  }

  /** An account's marks in words, a sentence a model, for where accounts are listed to a person. */
  says(cli: string, account: string): string[] {
    const now = this.now();
    return this.limitsOf(cli, account).map((mark) =>
      mark.near !== undefined
        ? `Near a limit, ${percent(mark)} of it used: it starts again in ${about(mark.until - now)}.`
        : `At its limit${forModel(mark.model)}: ${mark.known ? `for ${about(mark.until - now)} more` : "it did not say until when, and it is tried again within the hour"}.`,
    );
  }

  /**
   * When a turn on `model` refused for its accounts' limits can go on: the first of their ends, where every account is
   * at a limit that said its end. Null where one is not at a limit, or its limit did not say: nothing to wait for.
   */
  freeAt(cli: string, accounts: readonly string[], model: string): number | null {
    const marks = accounts.map((account) => this.limited(cli, account, model));
    return marks.length > 0 && marks.every((mark) => mark?.known) ? Math.min(...marks.map((mark) => mark!.until)) : null;
  }

  /** The account the agent's turns go to; none before its CLI's first start. */
  accountOf(agentId: string): string | undefined {
    return this.on.get(agentId);
  }

  started(agentId: string, account: string): void {
    this.on.set(agentId, account);
  }

  /**
   * The agent's turns go to its CLI on `account` from here. Where they leave one at its limit for the turn's model, or
   * near one for an agent that moves early, that is the agent's move, recorded as it is made: a refusal knows only
   * where its message is to go next, and the CLI there may never start.
   */
  goesTo(row: CliRow, agent: { id: string; external: ExternalAgentConfig }, account: string, model: string | undefined): void {
    const from = this.on.get(agent.id);
    this.started(agent.id, account);
    if (from === undefined || from === account || model === undefined) return;
    const early = !this.limited(row.id, from, model);
    if (early && !this.near(row.id, from, agent.external.moveAt)) return;
    this.deps.record?.("cli_account_moved", { cli: row.id, agent: agent.id, from, to: account, model, ...(early ? { early } : {}) });
  }

  /**
   * The account an agent's CLI starts on, or goes on with, for a turn on `model`: the one it is on while that is not at
   * a limit for the model, else the first of its list that is not and can be started. With no model named (a check, not
   * a turn) it stays where it is. Every account at a limit is said as that, before a message is sent to be refused.
   */
  accountFor(row: CliRow, agent: { id: string; name: string; external: ExternalAgentConfig }, model: string | undefined): string {
    const accounts = accountsOf(agent.external);
    const current = this.on.get(agent.id);
    const here = current && accounts.includes(current) ? current : undefined;
    if (accounts.length < 2 || model === undefined) return here ?? accounts[0]!;
    const next = this.pick(row, agent, model);
    if (next) return next.account;
    throw this.spent(row, agent.name, accounts, model, " Nothing was sent.");
  }

  /** The mark that an account is near a limit, where it holds and is at or past the agent's own (`move_at`). */
  private near(cli: string, account: string, moveAt: number | undefined): LimitMark | null {
    const mark = moveAt === undefined ? null : this.limited(cli, account, ANY_MODEL);
    return mark && (mark.near ?? 1) * 100 >= moveAt! ? mark : null;
  }

  /**
   * The account a turn on `model` goes on with: the one it is on while that is neither at a limit for the model nor,
   * for an agent that asked to move early, near one; else the first of its list that is neither. With none such, it
   * stays where it is until the limit itself, and only then takes one that is merely near. `left`: the account it
   * leaves for being near a limit, with that mark. Null: every account is at its limit.
   */
  private pick(row: CliRow, agent: { id: string; external: ExternalAgentConfig }, model: string): { account: string; left?: { account: string; mark: LimitMark } } | null {
    const accounts = accountsOf(agent.external);
    const current = this.on.get(agent.id);
    const here = current && accounts.includes(current) && !this.limited(row.id, current, model) ? current : undefined;
    const nearHere = here ? this.near(row.id, here, agent.external.moveAt) : null;
    if (here && !nearHere) return { account: here };
    // The first is the agent's own profile, which may be signed in on its Brain tab with nothing kept here to show for it:
    // passed over, a restart put the agent on its second account and left it there.
    const signedIn = (account: string) => this.deps.usable(row, account) || (account === accounts[0] && !this.deps.signedOut?.(agent.id, account));
    const open = accounts.filter((account) => signedIn(account) && !this.limited(row.id, account, model));
    const free = open.find((account) => !this.near(row.id, account, agent.external.moveAt));
    if (free) return { account: free, ...(here && nearHere ? { left: { account: here, mark: nearHere } } : {}) };
    const stay = here ?? open[0];
    return stay ? { account: stay } : null;
  }

  /**
   * The account the agent's turn on `model` leaves for being near a limit (`accountFor`), and what the chat is told of
   * it, once the turn has its CLI on another. Null where it stays.
   */
  early(row: CliRow, agent: { id: string; external: ExternalAgentConfig }, model: string): { account: string; words: string } | null {
    const left = accountsOf(agent.external).length < 2 ? undefined : this.pick(row, agent, model)?.left;
    return left ? { account: left.account, words: `Account ${left.account} has used ${percent(left.mark)} of a limit that starts again in ${about(left.mark.until - this.now())}.` } : null;
  }

  /**
   * A turn ended, with the use of the `account` it ran on as its CLI last said it. At or past the agent's own mark
   * (`move_at`), the account is marked as near that limit until it starts again, and the agent's next turn starts on
   * its next account. Only for an agent with another account that asked for it: nothing moves early that was not told to.
   */
  used(row: CliRow, agent: { id: string; external: ExternalAgentConfig }, account: string, use: AccountUse | null): void {
    const moveAt = agent.external.moveAt;
    if (moveAt === undefined || accountsOf(agent.external).length < 2 || !use || use.until <= this.now() || use.used * 100 < moveAt) return;
    const key = `${row.id}|${account}|${ANY_MODEL}`;
    const seen = this.kept[key]?.until === use.until;
    this.kept = { ...this.kept, [key]: { until: use.until, known: true, near: use.used } };
    this.deps.file?.save(this.kept);
    if (!seen) this.deps.record?.("cli_account_near", { cli: row.id, account, used: use.used, until: use.until, agent: agent.id });
  }

  /**
   * A shared account's use as last read or said. Only where its maker says no credits are left beyond its limits: a
   * window used up marks the account at its limit until it starts again, for every agent on it; a model's own window,
   * that model alone (by the name the maker gives it, which a turn on another id never meets). With credits left, or
   * none said, nothing is marked: such an account answered before, and still does. And a mark made so is lifted by a
   * later word that its window has room: credits left, a share below the end, an end already past.
   */
  seen(row: CliRow, account: string, use: CliUse | null): void {
    if (!use) return;
    const now = this.now();
    const full = new Map<string, number>();
    const said = new Set<string>();
    for (const limit of use.limits) {
      const models = limit.models?.length ? limit.models : [EVERY_MODEL];
      for (const window of limit.windows) {
        for (const model of models) {
          said.add(model);
          if (window.usedPercent >= 100 && window.resetsAt !== null && window.resetsAt > now) full.set(model, Math.max(full.get(model) ?? 0, window.resetsAt));
        }
      }
    }
    const prefix = `${row.id}|${account}|`;
    let kept = this.kept;
    for (const [key, mark] of Object.entries(kept)) {
      const model = key.startsWith(prefix) ? key.slice(prefix.length) : null;
      if (model === null || !mark.read) continue;
      if (use.creditsLeft === true || (said.has(model) && !full.has(model))) {
        const { [key]: _lifted, ...rest } = kept;
        kept = rest;
        this.deps.record?.("cli_account_room", { cli: row.id, account, model });
      }
    }
    if (use.creditsLeft === false) {
      for (const [model, until] of full) {
        if (kept[`${prefix}${model}`]?.until === until) continue;
        kept = { ...kept, [`${prefix}${model}`]: { until, known: true, read: true } };
        this.deps.record?.("cli_account_limited", { cli: row.id, account, model, until, known: true, read: true });
      }
    }
    if (kept !== this.kept) {
      this.kept = kept;
      this.deps.file?.save(kept);
    }
  }

  /**
   * A message the agent's CLI refused on `account`. Where the refusal is a limit, that account is marked for the model,
   * for every agent on it; and where the agent has another account to go on with, what the chat is told of the limit.
   * Null for any other failure, and for an agent with the one account, whose failure says what it said. Every account
   * spent is thrown as that. `said`: when that limit ends as its CLI said it, for a refusal that names no end.
   */
  refused(row: CliRow, agent: { id: string; name: string; external: ExternalAgentConfig }, account: string, error: unknown, model: string, said?: number): string | null {
    const cause = error instanceof NourideError && error.cause !== undefined ? error.cause : error;
    const limit = limitOf(row, cause, this.now(), said);
    return limit ? this.marked(row, agent, account, limit, model) : null;
  }

  /**
   * A message refused by nothing its connector marks as a limit, with the account's use as its maker said it just
   * then. Where a window of it for the turn's model is used up, that was its limit, whatever the refusal's own words:
   * no maker's error is read for it, so a CLI whose refusal was never seen moves all the same. Held until that window
   * starts again where its maker says nothing is left beyond it; for an hour where it does not say, as a plan may go on
   * past its limit on credits, and holding it to the window's end would leave it unused for weeks on a failure of
   * another kind. Null where its maker says credits are left, or no window for the model is used up: another failure.
   * A limit of named models is never the CLI's own model's, which is whichever it picks: unless `ranOn` says which it
   * picked, as its session named it. The mark stays under the turn's `model`, which is what the next turn asks by.
   */
  refusedAt(row: CliRow, agent: { id: string; name: string; external: ExternalAgentConfig }, account: string, use: CliUse | null, model: string, ranOn: string = model): string | null {
    if (!use || use.creditsLeft === true) return null;
    const now = this.now();
    const full: (number | null)[] = [];
    for (const limit of use.limits) {
      if (limit.models?.length && !limit.models.some((named) => named === ranOn || namesModel(named, ranOn))) continue;
      for (const window of limit.windows) {
        if (window.usedPercent >= 100 && (window.resetsAt === null || window.resetsAt > now)) full.push(window.resetsAt);
      }
    }
    if (full.length === 0) return null;
    const said = use.creditsLeft === false && full.every((end) => end !== null);
    return this.marked(row, agent, account, said ? { until: Math.max(...(full as number[])), known: true } : { until: now + UNSAID_END_MS, known: false }, model);
  }

  /**
   * An account marked at its limit for a model, for every agent on it; and what the chat is told of that, where the
   * agent has another account that is not. Recorded by the first message it refused: those of other conversations, sent
   * before the agent moved, are refused after it, and one that names no end takes away none that is known.
   */
  marked(row: CliRow, agent: { id: string; name: string; external: ExternalAgentConfig }, account: string, limit: LimitMark, model: string): string | null {
    const accounts = accountsOf(agent.external);
    const before = this.limited(row.id, account, model);
    const mark = limit.known || !before?.known ? limit : before;
    if (mark === limit) {
      this.kept = { ...this.kept, [`${row.id}|${account}|${model}`]: mark };
      this.deps.file?.save(this.kept);
    }
    if (!before) this.deps.record?.("cli_account_limited", { cli: row.id, account, model, until: mark.until, known: mark.known, agent: agent.id });
    if (accounts.length < 2) return null;
    if (!this.pick(row, agent, model)) throw this.spent(row, agent.name, accounts, model, "");
    return this.reached(account, mark, model);
  }

  /** That an account is at its limit for a model, and until when. */
  private reached(account: string, mark: LimitMark, model: string): string {
    return `Account ${account} reached its limit${forModel(model)}: ${ends(mark, this.now())}.`;
  }

  /** The same of an account a turn cannot go on with now, where it is at one: what it is told it waits for. */
  spentFor(row: CliRow, agent: { external: ExternalAgentConfig }, account: string, model: string): string | null {
    const mark = accountsOf(agent.external).length < 2 ? null : this.limited(row.id, account, model);
    return mark ? this.reached(account, mark, model) : null;
  }

  /**
   * Every account of the agent at its limit for the model, or not signed in: said with each, and when it ends. `after`:
   * what else is so, where the turn was not started at all.
   */
  private spent(row: CliRow, name: string, accounts: readonly string[], model: string, after: string): NourideError {
    const each = accounts.map((account) => {
      const mark = this.limited(row.id, account, model);
      return `${account} (${mark ? ends(mark, this.now()) : "not signed in"})`;
    });
    const words = `Every account of ${name} is at its limit${forModel(model)}: ${each.join(", ")}.${after}`;
    return new NourideError(ACCOUNTS_SPENT, words, words);
  }
}
