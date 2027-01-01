/**
 * Whether each agent's coding CLI is signed in on each of its accounts: what was last found, and the asking.
 *
 * An ask is the CLI's own status words run as the agent, or the CLI started on the account to open a session:
 * seconds each, a few hundred MB while it runs. The pages that list accounts waited for every ask, one after another,
 * with nothing drawn: ten seconds on a box of four agents, at the first look in ten minutes and after every restart,
 * which forgot every answer.
 *
 * So what was last found is kept, however old, and shown at once (`glance`) while it is asked again behind it; and
 * kept across a restart (`file`), so the first look after an update is not the slowest. `ask` waits for the answer
 * itself, for whoever needs it and not a page.
 *
 * One ask at a time for an agent, as before: each may start a CLI of a few hundred MB. Different agents are asked
 * side by side, so one whose CLI is slow or stuck holds its own rows and nobody else's.
 */

import { contained, createLogger, type LoadedAgent } from "@nouride/shared";

const log = createLogger("external-agents.sign-ins");

/** What an ask found: signed in, signed out, or null where the CLI did not get as far as saying, with why. */
export interface SignInFound {
  signedIn: boolean | null;
  reason: string | null;
}

/** What is known of a sign-in now: the last answer, when it was found, and whether it is being asked again. */
export interface SignInGlance extends SignInFound {
  /** When the answer was found. Absent where none ever was: `signedIn` is then null, and it is being asked. */
  checkedAt?: number;
  /** Asked again now: the answer shown is the one before, until this lands. */
  checking?: true;
}

/** `turn`: found by a turn, not by a look. It is what is known, and the next look asks again. */
type Kept = SignInFound & { at: number; turn?: true };

export interface SignInChecksDeps {
  /** The ask itself: the CLI's status words, or a session opened on the account. Says why where it could not tell. */
  probe: (agent: LoadedAgent, profile: string) => Promise<SignInFound>;
  /** How long an answer stands before a glance asks again behind it. */
  standsMs: number;
  now: () => number;
  /** Where the answers are kept across a restart, by `agent|account`. Absent: in this process alone. */
  file?: { load(): Record<string, Kept>; save(kept: Record<string, Kept>): void };
}

export class SignInChecks {
  /** The last answer for each `agent|account`. */
  private readonly known = new Map<string, Kept>();
  /** The ask on its way for each `agent|account`. */
  private readonly running = new Map<string, Promise<SignInFound>>();
  /** Each agent's last ask, which its next one waits for. */
  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: SignInChecksDeps) {
    for (const [key, kept] of Object.entries(deps.file?.load() ?? {})) this.known.set(key, kept);
  }

  /**
   * The answer itself. The one kept, while it stands; else asked now and waited for. An ask already on its way is the
   * answer to a fresh one too: each started a CLI of its own.
   */
  ask(agent: LoadedAgent, profile: string, fresh = false): Promise<SignInFound> {
    const key = keyOf(agent.config.id, profile);
    const running = this.running.get(key);
    if (running) return running;
    const kept = this.known.get(key);
    if (kept && !fresh && this.stands(kept)) return Promise.resolve({ signedIn: kept.signedIn, reason: kept.reason });
    return this.start(agent, profile);
  }

  /** Whether it was last found signed out, by a look however old or by a turn: nothing is asked. */
  foundOut(agentId: string, profile: string): boolean {
    return this.known.get(keyOf(agentId, profile))?.signedIn === false;
  }

  /** A turn found it signed out: known from now on, after a restart too. None: an agent that has not moved between accounts. */
  outInTurn(agentId: string, profile: string | undefined, reason: string): void {
    if (profile === undefined) return;
    this.known.set(keyOf(agentId, profile), { signedIn: false, reason, at: this.deps.now(), turn: true });
    this.save();
  }

  private stands(kept: Kept): boolean {
    return !kept.turn && this.deps.now() - kept.at < this.deps.standsMs;
  }

  /**
   * What is known now, at once: the last answer, however old, and an ask started behind it where it no longer stands,
   * was never made, or `fresh` wants it again.
   */
  glance(agent: LoadedAgent, profile: string, fresh = false): SignInGlance {
    const key = keyOf(agent.config.id, profile);
    const kept = this.known.get(key);
    const stands = kept !== undefined && !fresh && this.stands(kept);
    if (!stands && !this.running.has(key)) void this.start(agent, profile);
    const checking = this.running.has(key) ? { checking: true as const } : {};
    return kept ? { signedIn: kept.signedIn, reason: kept.reason, checkedAt: kept.at, ...checking } : { signedIn: null, reason: null, ...checking };
  }

  /**
   * What was found is no longer true of these: a sign-in just made, a turn that found the CLI signed out, another CLI
   * under the same name. An ask of one of them on its way is not kept when it lands: it began before the change.
   */
  forget(match: (agentId: string, profile: string) => boolean): void {
    let changed = false;
    for (const key of new Set([...this.known.keys(), ...this.running.keys()])) {
      const at = key.indexOf("|");
      if (!match(key.slice(0, at), key.slice(at + 1))) continue;
      changed = this.known.delete(key) || changed;
      this.running.delete(key);
    }
    if (changed) this.save();
  }

  private start(agent: LoadedAgent, profile: string): Promise<SignInFound> {
    const agentId = agent.config.id;
    const key = keyOf(agentId, profile);
    const before = this.tails.get(agentId) ?? Promise.resolve();
    const asked: Promise<SignInFound> = before
      .then(() => this.deps.probe(agent, profile))
      .catch((err: unknown): SignInFound => ({ signedIn: null, reason: err instanceof Error ? err.message : String(err) }))
      .then((found) => {
        // Only while this is still the ask on its way: one forgotten meanwhile began before what changed.
        if (this.running.get(key) === asked) {
          this.running.delete(key);
          this.known.set(key, { signedIn: found.signedIn, reason: found.reason, at: this.deps.now() });
          this.save();
        }
        return found;
      });
    this.running.set(key, asked);
    this.tails.set(agentId, asked);
    return asked;
  }

  private save(): void {
    contained(log, "could not keep what the sign-in checks found", () => this.deps.file?.save(Object.fromEntries(this.known)))();
  }
}

const keyOf = (agentId: string, profile: string): string => `${agentId}|${profile}`;
