/**
 * One turn taken through its agent's accounts: where its message is refused for a limit and the agent has another
 * account, the message sent again there, with its chat told which limit it was and where the turn goes on.
 *
 * Which account is at a limit, and which is next, the rotation knows (`rotation.ts`); the process it goes on in is the
 * service's (`ExternalAgents.forTurn`). The chat is told where once the turn has its CLI there, by the account that CLI
 * is on: said before that, a chat was told four times that its agent went on with an account no message ever reached.
 */

import type { CliRow } from "@nouride/acp";
import { createLogger, NourideError, type ChatMessage, type ExternalAgentConfig, type LoadedAgent } from "@nouride/shared";
import { untilAborted } from "@/commons/abort.ts";
import type { TurnRequest, TurnResult } from "@/modules/llm/executor/types.ts";
import { signedOut, type CliConnection } from "./connection.ts";
import { ACCOUNTS_SPENT, accountsOf, fullestFor, limitOf, OWN_MODEL } from "./rotation.ts";
import type { RunnerHost } from "./runner.ts";
import { merged } from "./steering.ts";
import type { TurnSoFar } from "./turn-so-far.ts";

const log = createLogger("external-agents");

/** The share of a window, in percent, from which a turn's end asks the account's use again (`spentAsAnswer`): an estimate of "one turn from the end". */
const NEAR_ITS_END = 90;

/**
 * Said to the CLI in place of the person's message when the turn is run again on another account after it had already
 * done a step: what it did is in its session, loaded under the new account, and the same message again could have it
 * do that work twice. The conversation keeps the person's: kept in its place, this read as something they had written.
 */
export const GO_ON =
  "[Nouride: the account this ran on reached its limit, and you are on another one now. Nothing else changed. What you did so far is above: go on from where you stopped, and do not do again what is already done.]";

/** What a CLI refused with, where the failure is the runner's word of it. */
const causeOf = (err: unknown): unknown => (err instanceof NourideError && err.cause !== undefined ? err.cause : err);

/** What is said of a turn's account, as the chat and the conversation read it: apart from the agent's own words. */
export const asNote = (words: string): string => `_${words}_\n\n`;

/** What one attempt at a turn ran on, written as it goes. */
export interface Attempt {
  /** Its CLI, the account that one is on and the session it works in; none where the attempt had no CLI. */
  cli?: CliConnection;
  account?: string;
  session?: string;
  /** What its CLI is sent, the newest of it with what went into its prompt: refused, that goes to the next account, or `GO_ON` in its place. */
  sends: ChatMessage;
  /** What came while its CLI worked and that one did not take: its next prompt's, or the next account's. */
  left: ChatMessage | null;
  /** `left` in the pieces the turn was handed them in, for one nothing reads at all (`TurnRequest.unsteer`). */
  untaken: ChatMessage[];
  /** Whether it did a step of that, or its CLI was going on by itself: the turn is then told to go on instead of being handed the message once more. */
  worked: boolean;
  /** Its account is spent, though nothing was refused, and the turn can go on elsewhere: what is said of that (`spent`). */
  cut?: string | null;
  /** Lets go of the session it failed in. Not for a limit: that session goes on, with what it left running. */
  letGo?: () => void;
}

/** Where a turn says what became of its account. */
export interface MovesSaid {
  /** Into the turn as it runs: its steps, and its answer as it is written. */
  note(words: string): void;
  /** As a message of its own in its chat, now; false where its chat takes none before the answer. */
  post(words: string): Promise<boolean>;
}

export class AccountMoves {
  private readonly agent: { id: string; name: string; external: ExternalAgentConfig } | null;
  private readonly row: CliRow | undefined;
  /** On how many accounts more it may be attempted, with the one it is on. */
  private moves = 0;
  /** The account the turn leaves and what is to be said of it, until it has its CLI on another. */
  private leaving: { account: string; words: string; early?: true } | null = null;

  constructor(
    agent: LoadedAgent,
    private readonly host: RunnerHost,
    private readonly model: string,
    private readonly turn: TurnSoFar,
    private readonly chat: MovesSaid,
  ) {
    const { id, displayName, external } = agent.config;
    this.agent = external ? { id, name: displayName, external } : null;
    this.row = external && host.row?.(external.cli);
  }

  /** The turn, attempted on one account after another until one answers it or none is left. `instead`: sent in place of its message. */
  async run(req: TurnRequest, attempt: (ran: Attempt) => Promise<TurnResult>, instead?: string): Promise<TurnResult> {
    // The account it is on is near a limit and it asked to move on early: the turn starts on the next. Not one that reads
    // what its CLI said by itself where that was said: it sends nothing. One that is told it instead sends that.
    const early = (!req.ownWords || instead !== undefined) && this.row && this.agent ? (this.host.rotation?.early(this.row, this.agent, this.model) ?? null) : null;
    this.leaving = early && { ...early, early: true };
    const inPlace = (content: string): ChatMessage => ({ ...req.userMessage, content });
    let sends = instead === undefined ? req.userMessage : inPlace(instead);
    let renewed = false;
    const again = (ran: Attempt) => {
      sends = ran.worked ? inPlace(GO_ON) : ran.sends;
      if (!ran.left) return;
      this.turn.messages.push(ran.left);
      sends = merged(sends, ran.left);
    };
    // Each move marks an account, so the moves end by themselves; counted all the same, so nothing can move for ever.
    for (this.moves = this.accounts.length; ; this.moves -= 1) {
      const ran: Attempt = { worked: false, sends, left: null, untaken: [] };
      let words: string | null;
      try {
        const answered = await attempt(ran);
        words = ran.cut ?? null;
        if (!words) {
          // What its CLI said of the account's use while it worked: past the agent's own mark, its next turn moves on.
          if (this.row && this.agent && ran.cli && ran.account !== undefined) this.host.rotation?.used(this.row, this.agent, ran.account, this.host.accountUse?.(ran.cli) ?? null);
          return answered;
        }
        this.turn.unsay(!ran.worked);
      } catch (err) {
        // Signed out on a sign-in its account has since renewed: another agent's CLI on the account renewed the token
        // while this one ran on the older, which its maker then refused. Its CLI is started again on the account's
        // (`connection`), and the message sent again, once: a person was asked to sign in again for it before.
        if (!renewed && !req.signal?.aborted && this.agent && this.row && this.host.signInRenewed?.(this.agent.id) && signedOut(this.row, causeOf(err))) {
          renewed = true;
          this.moves += 1;
          log.info("an agent's CLI was signed out on a sign-in its account has renewed since: started again on the newer one", { agent_id: this.agent.id, cli: this.row.id });
          ran.letGo?.();
          again(ran);
          continue;
        }
        words = req.signal?.aborted || this.moves <= 0 ? null : await this.movedBy(ran, err).catch((spent: unknown) => {
          this.ends(req, ran);
          throw spent;
        });
        if (!words) {
          if (!this.isLimit(err)) ran.letGo?.();
          this.ends(req, ran);
          throw this.held(err);
        }
      }
      this.leaving = { account: ran.account!, words };
      again(ran);
    }
  }

  /**
   * The turn fails here. What its CLI never took goes back to be the next turn's question; what went into it is written
   * where the failed turn is kept from (`saidByCli`), which knows only the question and the words.
   */
  private ends(req: TurnRequest, ran: Attempt): void {
    req.unsteer?.(ran.untaken);
    for (const message of this.turn.messages.slice(1)) req.journal?.record(message);
  }

  /**
   * What the CLI of `ran` is prompted with next, having ended what it was at: what came meanwhile that it did not take,
   * with what waits (`TurnRequest.steer`), as one. Null for nothing, and where its account turns out spent: what waits is
   * not asked of that one, and goes along to the next. Null for a turn that was `stopped` too, before this or as it asked:
   * what waits is left there.
   */
  async follows(ran: Attempt, alone: boolean, req: Pick<TurnRequest, "signal" | "steer">, stopped: () => boolean): Promise<ChatMessage | null> {
    if (!stopped()) await this.spent(ran, alone, req.signal);
    if (ran.cut || stopped()) return null;
    const waiting = req.steer?.() ?? null;
    const { left } = ran;
    ran.left = null;
    ran.untaken = [];
    return left && waiting ? merged(left, waiting) : (left ?? waiting);
  }

  /**
   * The CLI of `ran` has ended what it was at, with nothing refused. Its account may be spent all the same: a CLI that
   * goes on by itself (`alone`) says beside the account's use that it was refused, with the limit's sentence for its
   * answer; and one says a spent account as its answer to a prompt (`CliRow.spentAsAnswer`). What it was at goes on with
   * the agent's next account then. With none free, what it said stands.
   *
   * A stop ends the turn's wait for the use, not the asking: an account found spent is known for the agent's next turn.
   */
  private async spent(ran: Attempt, alone: boolean, stop: AbortSignal | undefined): Promise<void> {
    const { row, agent } = this;
    if (alone) ran.worked = true;
    if (!row || !agent || ran.account === undefined || ran.session === undefined) return;
    const refused = alone ? ran.cli?.refused.get(ran.session) : undefined;
    try {
      const asking = refused?.said ? this.host.rotation?.marked(row, agent, ran.account, { until: refused.until, known: true }, this.model) : this.spentAsAnswer(row, agent, ran.account);
      const words = await (stop ? untilAborted(Promise.resolve(asking), stop) : asking);
      ran.cut = this.moves > 1 ? words : null;
    } catch {
      ran.cut = null;
    }
  }

  /** The turn has its CLI, on `account`: a turn that left another for it says so now, and one that did not says nothing. */
  goesOn(account: string | undefined): void {
    const { leaving, agent } = this;
    this.leaving = null;
    if (!leaving || !agent) return;
    const moved = account !== undefined && account !== leaving.account;
    this.tell([moved || !leaving.early ? leaving.words : "", moved ? `${agent.name} goes on with ${account}.` : ""]);
  }

  /**
   * The turn cannot go on yet: `words` say on which account, and what it waits for. Said to its chat now: a chat app
   * shows nothing of a turn but that it works, and this may be long.
   */
  async waits(account: string, words: string): Promise<void> {
    this.leaving = { account, words: "" };
    if (!(await this.chat.post(words))) return this.tell([words]);
    this.turn.says(asNote(words).trim(), true);
    this.chat.note(words);
  }

  private tell(words: string[]): void {
    const note = words.filter(Boolean).join(" ");
    if (!note) return;
    this.turn.says(asNote(note).trim());
    this.chat.note(note);
  }

  private get accounts(): string[] {
    return accountsOf(this.agent?.external ?? { cli: "" });
  }

  /**
   * A message the CLI refused: where that was a limit of the account it ran on, that account is marked; and where the
   * agent has another, what the chat is told of the limit. Null for any other failure. Thrown, held until the first of
   * them is free, where every account is at its limit.
   */
  private async movedBy(ran: Attempt, err: unknown): Promise<string | null> {
    const { row, agent } = this;
    if (!row || !agent || !this.host.rotation || ran.account === undefined) return null;
    const said = ran.session === undefined ? undefined : ran.cli?.refused.get(ran.session)?.until;
    try {
      const named = limitOf(row, causeOf(err), Date.now(), said)?.known;
      const words = named ? null : await this.movedByUse(row, agent, ran.account);
      return words ?? this.host.rotation.refused(row, agent, ran.account, err, this.model, said);
    } catch (spent) {
      throw this.held(spent);
    }
  }

  /**
   * A message refused by nothing the CLI's connector marks as a limit, or by one that says no end, for an agent with
   * another account to go on with: its account's use is asked of its maker then, and a window of it used up was the
   * limit, until it starts again (`refusedAt`). One read a failed message, and none for an agent with the one account,
   * which has nowhere to move.
   */
  private async movedByUse(row: CliRow, agent: NonNullable<AccountMoves["agent"]>, account: string): Promise<string | null> {
    if (!this.host.useNow || this.accounts.length < 2) return null;
    const use = await this.host.useNow(row, account).catch(() => null);
    return this.host.rotation?.refusedAt(row, agent, account, use, this.model) ?? null;
  }

  /**
   * A prompt answered by a CLI that says a spent account as its answer (`CliRow.spentAsAnswer`): the account's use,
   * asked of its maker now, and where a window of it for the model is used up, the move as a refusal makes it. Asked
   * only once the use last read was near its end, or none was read: a read is a few seconds of a program started, and
   * an account with room pays none. Null where it has room, and where the turn has no other account to go on with.
   */
  private async spentAsAnswer(row: CliRow, agent: NonNullable<AccountMoves["agent"]>, account: string): Promise<string | null> {
    if (!row.spentAsAnswer || !this.host.useNow || this.moves < 2) return null;
    // An agent whose pack names no model runs on the CLI's own pick, and a maker's limits are by its models' names:
    // the one its session said it runs on is the one whose window counts (seen live: the orchestrator named none).
    const ranOn = this.model === OWN_MODEL ? (this.host.models?.runsOn(agent.id) ?? this.model) : this.model;
    const known = this.host.useKnownOf?.(row, account) ?? null;
    if (known && fullestFor(known, ranOn, Date.now()) < NEAR_ITS_END) return null;
    const use = await this.host.useNow(row, account).catch(() => null);
    return this.host.rotation?.refusedAt(row, agent, account, use, this.model, ranOn) ?? null;
  }

  private isLimit(err: unknown): boolean {
    return this.row !== undefined && limitOf(this.row, causeOf(err), Date.now()) !== null;
  }

  /**
   * The failure a turn ends with. The limit that sent it on is told first where it had no CLI to go on in. One for its
   * account's limit, where every account it has is at one that said its end, is thrown again with the first end, so the
   * turn is held until then (`pipeline/provider-resume.ts`).
   */
  private held(err: unknown): unknown {
    const spent = err instanceof NourideError && err.code === ACCOUNTS_SPENT;
    if (this.leaving && !this.leaving.early) this.tell([this.leaving.words]);
    this.leaving = null;
    const { row, agent } = this;
    if (!row || !agent || !(err instanceof NourideError) || err.retryAt !== undefined) return err;
    const at = spent || this.isLimit(err) ? this.host.rotation?.freeAt(row.id, this.accounts, this.model) : null;
    return at ? new NourideError(err.code, err.message, err.userMessage, { cause: err.cause, retryAt: at }) : err;
  }
}
