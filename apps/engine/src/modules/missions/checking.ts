/**
 * Done means checked — what happens once the agent says a mission is done:
 *
 * 1. **The commands**, run by the daemon in the mission's folder (`checks.ts`). One failing is the next turn, with its
 *    output on the page.
 * 2. **The reviewer**, on every mission unless turned off, and on one with no commands always: a helper with a fresh
 *    context and no part in the work, on the agent's high tier, holding only the tools that read. The commands are
 *    written by the agent doing the work and can be as lenient as its word; a separate reader is easier to make
 *    sceptical. It never overrides a failed command, since it runs only once they pass, and its fail is a failed check
 *    like any other. A review that runs out of its clock has not judged the work, and is no fail: the next pass goes on
 *    from its notes, `REVIEW_PASSES` in all, and then a person decides.
 * 3. **A person**, where the reviewer could not judge it: it could not run, or no pass of it finished. Passed by both, it
 *    is done, and waits for nobody's accept: the person reads what came of it, and sends it back with what is missing.
 *
 * The same failure three times in a row — a command failing the same way, or the reviewer's same finding — is a loop the
 * turns would only pay for: the mission waits as stuck, and a person decides. So is the reviewer failing it three times in
 * a row, whatever each finding says: done, rejected, done is the loop, and a new finding each time never repeats one.
 *
 * A check that can never pass, however well the work is done, is not the agent's to change: it proposes another, and its
 * person agrees or refuses (`check-change.ts`).
 */

import { createLogger } from "@nouride/shared";
import type { CheckResult } from "./checks.ts";
import { limitReached } from "./decide.ts";
import { REVIEW_PASSES, REVIEW_REJECTIONS, SAME_CHECK } from "./limits.ts";
import type { Missions } from "./missions.ts";
import type { MissionsDeps } from "./deps.ts";
import { unreadTold } from "./tell.ts";
import type { Mission } from "./types.ts";

const log = createLogger("missions");

/** What the reviewer said: pass, or what is missing — and what it cost. */
export interface Review {
  pass: boolean;
  findings: string;
  tokens: number;
  /** It ran out of its clock or its rounds before it judged the work: `findings` are its notes, not a fail. */
  unfinished?: boolean;
}

/** The reviewer at work on a mission: which pass, of how many, since when. */
export interface Reviewing {
  pass: number;
  of: number;
  since: number;
}

/** How a failed command is said on the mission's page, up to what it printed: also how it is told apart from another's. */
export const failedAs = (command: string): string => `$ ${command}\n`;

/**
 * What its agent is told the next turn is for, by what refused the result it handed back. The mission's page shows a
 * person how it starts (the dashboard's `missions/lib/reasons.ts`), so each says first which of them it was.
 */
const SENT_BACK = {
  check: 'a check failed. What it said is on this page. Fix it, then call `mission` done again. Only where the check itself is wrong, and no work could ever pass it, propose another with action "replace_check".',
  // A check that never ran: no work can pass it.
  unrun: 'a check could not run, since it would have asked a person. Why is on this page. No work can pass it: propose one that only reads, with `mission` action "replace_check".',
  reviewer: "the reviewer sent it back. What it found is on this page. Do what is missing, then call `mission` done again.",
} as const;

export class Checking {
  /** The same failure in a row, by mission; and the turns it had run when it failed last. */
  private readonly same = new Map<string, { count: number; last: string; turn: number }>();
  /** The reviewer's fails in a row, by mission, whatever each said. */
  private readonly rejected = new Map<string, number>();
  /**
   * The review at work, by mission. A review takes minutes — ten a pass, three passes — and the page said only "Running
   * its checks" all along: a person took a mission under review for a stuck one (live, 0.8.10).
   */
  private readonly reviewing = new Map<string, Reviewing>();
  /**
   * The run judging a result now, by mission. Aborted, its checks and its reviewer end and what they say is dropped: one
   * left running after a stop judged the mission opened again, which ended done with its own checks still running.
   */
  private readonly judging = new Map<string, AbortController>();

  constructor(
    private readonly missions: Missions,
    private readonly deps: MissionsDeps,
  ) {}

  /** Counting starts again: a person said to go on, or it ended. */
  forget(id: string): void {
    this.same.delete(id);
    this.rejected.delete(id);
  }

  /** The mission ended, or another result is to be judged: what judges it now ends, and decides nothing. */
  stop(id: string): void {
    this.judging.get(id)?.abort();
    this.judging.delete(id);
    this.reviewing.delete(id);
  }

  /** The reviewer at work on this mission, or null — `Missions.reviewing`. */
  reviewingNow(id: string): Reviewing | null {
    return this.reviewing.get(id) ?? null;
  }

  /** Missions with a failure counted — `Missions.tables`. */
  entries(): number {
    return this.same.size + this.rejected.size;
  }

  /**
   * Whether this check is what failed the result the mission has just handed back, and its agent is in the turn right
   * after: nothing else is left then, and once the check is replaced the same result is judged again.
   */
  justFailed(mission: Mission, check: string): boolean {
    const last = this.same.get(mission.id);
    return last !== undefined && last.turn === mission.turnsUsed && last.last.startsWith(failedAs(check)) && mission.summary !== null;
  }

  async run(id: string): Promise<void> {
    const mission = this.deps.store.get(id);
    if (!mission || mission.status !== "checking") return;
    this.stop(id);
    const judging = new AbortController();
    this.judging.set(id, judging);
    try {
      await this.judge(mission, judging.signal);
    } finally {
      if (this.judging.get(id) === judging) this.judging.delete(id);
    }
  }

  private async judge(mission: Mission, signal: AbortSignal): Promise<void> {
    const id = mission.id;
    let result: CheckResult;
    try {
      result = mission.checks.length > 0 ? await this.deps.check(mission, signal) : { passed: true, failed: null };
    } catch (err) {
      result = { passed: false, failed: { command: mission.checks[0] ?? "(checks)", output: `The checks could not run: ${String(err)}` } };
    }
    const checked = this.current(id, signal);
    if (!checked) return;
    if (!result.passed && result.failed) {
      const { command, output, refused } = result.failed;
      log.info(refused ? "a mission's check would ask a person, so it was not run" : "a mission's check failed", { mission: id, command });
      // One that would ask a person was started before checks were judged at the start (`start.ts`), or is judged
      // differently since. No work passes it, so its agent is told to propose another. Handed back with nothing it could
      // do, it went round "done", refused, ask the person, until it gave up (live box, 0.8.6).
      return this.failed(checked, `${failedAs(command)}${output}`, `the check \`${command}\``, refused ? "unrun" : "check");
    }
    log.info("a mission's checks passed", { mission: id, checks: checked.checks.length });
    // An earlier round's failure is not this one's: shown through a review that then could not run, it read as the
    // reviewer's verdict on work it never judged (msn_b97876, live, 0.8.10).
    if (checked.lastCheck !== null) {
      checked.lastCheck = null;
      this.deps.store.save(checked);
    }
    if (checked.reviewOn) return await this.review(id, checked, signal);
    this.passed(checked);
  }

  /**
   * The reviewer's passes. One that runs out of its clock has not judged the work, so its words are never a failed check:
   * read as one (live, 0.8.10), the agent "fixed" what the reviewer had not finished checking and called done, and the
   * next reviewer ran out of time again — four rounds and 28M tokens, going on by itself to its limits. The next pass
   * goes on from its notes instead; when none of them finishes, or a limit is reached first, a person decides.
   */
  private async review(id: string, checked: Mission, signal: AbortSignal): Promise<void> {
    try {
      await this.passes(id, checked, signal);
    } finally {
      // Stopped, the entry is gone already, or is the next run's.
      if (!signal.aborted) this.reviewing.delete(id);
    }
  }

  private async passes(id: string, checked: Mission, signal: AbortSignal): Promise<void> {
    let mission = checked;
    let earlier: string | undefined;
    for (let pass = 1; ; pass += 1) {
      this.reviewing.set(id, { pass, of: REVIEW_PASSES, since: (this.deps.now ?? Date.now)() });
      const review = await this.reviewed(mission, signal, earlier);
      const reviewedNow = this.current(id, signal);
      if (!reviewedNow) return;
      // A reviewer that could not run is not a pass: a person accepts instead.
      if (!review) {
        // What an earlier pass checked before its time ran out goes with it: the person decides without a verdict.
        const checkedBefore = earlier ? `\nWhat an earlier pass checked before its time ran out:\n${earlier}` : "";
        return this.missions.wait(reviewedNow, "accept", `(The reviewer could not run, so this waits for you.)${checkedBefore}`);
      }
      reviewedNow.tokensUsed += review.tokens;
      // The reviewer is metered as a helper of the mission's conversation: counted here, not again at the next turn's end.
      this.missions.helpersCounted(reviewedNow);
      reviewedNow.turnsUsed += 1;
      if (review.unfinished) {
        log.info("a mission's reviewer ran out of time before it judged the work", { mission: id, pass });
        // At a limit, as a failed check is: the person raises it or not, with the reviewer's notes on its page.
        const reached = limitReached(reviewedNow, (this.deps.now ?? Date.now)(), this.missions.inForce(reviewedNow));
        if (reached) {
          reviewedNow.lastCheck = `Reviewer, out of time before it judged the work: ${review.findings}`;
          return this.missions.limitHit(reviewedNow, reached);
        }
        if (pass < REVIEW_PASSES) {
          this.deps.store.save(reviewedNow);
          mission = reviewedNow;
          earlier = review.findings;
          continue;
        }
        return this.missions.wait(reviewedNow, "accept", `The reviewer ran out of time ${REVIEW_PASSES} times before it judged the work. What it checked and found:\n${review.findings}`);
      }
      if (!review.pass) {
        log.info("a mission's reviewer found it not done", { mission: id });
        const rejected = (this.rejected.get(id) ?? 0) + 1;
        this.rejected.set(id, rejected);
        if (rejected >= REVIEW_REJECTIONS) {
          reviewedNow.lastCheck = `Reviewer: ${review.findings}`;
          return this.missions.wait(reviewedNow, "stuck", `the reviewer failed it ${REVIEW_REJECTIONS} times in a row, each time for what it found then. Its last finding is on the page`);
        }
        return this.failed(reviewedNow, `Reviewer: ${review.findings}`, "the reviewer's same finding", "reviewer");
      }
      reviewedNow.reviewed = true;
      return this.passed(reviewedNow);
    }
  }

  /** Still checking — a person may have stopped it meanwhile. */
  private current(id: string, signal: AbortSignal): Mission | null {
    const mission = this.deps.store.get(id);
    return mission && mission.status === "checking" && !signal.aborted ? mission : null;
  }

  private async reviewed(mission: Mission, signal: AbortSignal, earlier?: string): Promise<Review | null> {
    try {
      return await this.deps.review(mission, signal, earlier);
    } catch (err) {
      log.warn("a mission's reviewer could not run, so a person accepts it instead", { mission: mission.id, error: String(err) });
      return null;
    }
  }

  private passed(mission: Mission): void {
    mission.lastCheck = null;
    this.same.delete(mission.id);
    this.rejected.delete(mission.id);
    // Told something while it was being checked, and not read (0.8.10): never closed over a person's words. It goes one
    // more turn to read them, and its next `done` is checked again.
    const unread = unreadTold(mission);
    if (unread.length > 0) {
      log.info("a mission's checks passed with words told to it unread", { mission: mission.id, unread: unread.length });
      mission.status = "running";
      mission.updatedAt = (this.deps.now ?? Date.now)();
      this.deps.store.save(mission);
      this.deps.changed?.(mission);
      return this.missions.queueTurn(mission, "your checks passed, but while they ran a person told you something you have not read. It is on this page. If it changes the work, do it; if not, call `mission` done again.");
    }
    this.missions.end(mission, "done");
  }

  /** Back to its agent, with what failed on its page and what refused it as the reason of its next turn. */
  private failed(mission: Mission, text: string, what: string, by: keyof typeof SENT_BACK): void {
    mission.status = "running";
    mission.lastCheck = text;
    mission.updatedAt = (this.deps.now ?? Date.now)();
    const before = this.same.get(mission.id);
    const count = before?.last === text ? before.count + 1 : 1;
    this.same.set(mission.id, { count, last: text, turn: mission.turnsUsed });
    if (count >= SAME_CHECK) return this.missions.wait(mission, "stuck", by === "unrun" ? `${what} cannot run with nobody to ask, and nothing was put in its place` : `${what} failed the same way ${SAME_CHECK} times in a row`);
    this.deps.store.save(mission);
    this.deps.changed?.(mission);
    const reached = limitReached(mission, (this.deps.now ?? Date.now)(), this.missions.inForce(mission));
    if (reached) return this.missions.limitHit(mission, reached);
    this.missions.queueTurn(mission, SENT_BACK[by]);
  }
}
