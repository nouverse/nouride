/**
 * What is done as a session goes on: what is said is written down here, with its secrets taken out first, and sent once
 * the session is over. Sending is a process of its own, which the app neither waits for nor ends with itself.
 *
 * What did not go, because Nouride was out of reach or the app was ended from outside, goes when another session starts.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { redact } from "@nouride/secrets/redact";
import { LONGEST_SAVE, type Moment, OVER, type SaidTurn, type SessionSent } from "../apps.ts";
import type { Answer } from "./nouride.ts";
import { Records } from "./record.ts";
import { endsOf, shortened } from "./shorten.ts";

const MINUTE_MS = 60 * 1000;
/** A session nothing was said in for so long is taken to be over, or left open. */
const QUIET_MS = 10 * MINUTE_MS;
/** One that goes on is sent this often while it does: some are open for days, and some are never ended. */
const EVERY_MS = 60 * MINUTE_MS;
/** After nothing answered, a session starts for this long without asking again. */
const AWAY_MS = 5 * MINUTE_MS;
/** A session's start waits so long for what is remembered, and a save for its answer. */
const OPENING_SECONDS = 2;
const SAVE_SECONDS = 30;

/** Starts that begin with nothing said: an app that takes a session up again has what it was opened with. */
const OPENS_ANEW = ["startup", "clear", "compact"];

/** What an app tells of an event, as far as it is used here. All of it is in the app's own description of its hooks. */
interface Told {
  session_id?: unknown;
  /** Set for a helper the app runs by itself, whose talk is not its person's. */
  agent_id?: unknown;
  source?: unknown;
  prompt?: unknown;
  last_assistant_message?: unknown;
}

export interface Here {
  /** Our folder in the app's profile. */
  folder: string;
  ask: (what: "opening" | "save", seconds: number, body?: SessionSent) => Answer | null;
  /** Have `send` done for these sessions by a process of its own. */
  later: (sessions: string[]) => void;
  takeOut: () => void;
  now?: () => number;
}

const isOver = (answer: Answer): boolean => answer.status === 410 && answer.said.nouride === OVER;

export class Moments {
  private readonly records: Records;
  private readonly now: () => number;

  constructor(private readonly here: Here) {
    this.now = here.now ?? Date.now;
    this.records = new Records(join(here.folder, "sessions"), this.now);
  }

  /** One of them has come. What is given back is printed, for the app to read. */
  came(moment: Moment, told: Told): string {
    const session = typeof told.session_id === "string" ? told.session_id : "";
    if (!session || told.agent_id) return "";
    if (moment === "start") return this.starts(session, String(told.source));
    if (moment === "prompt") this.says(session, "user", told.prompt);
    if (moment === "reply") this.says(session, "assistant", told.last_assistant_message);
    if (moment === "end" || (moment === "reply" && this.isDue(session))) this.here.later([session]);
    return "";
  }

  private says(session: string, role: SaidTurn["role"], said: unknown): void {
    // Whole first: a secret cut in two is one no pattern knows.
    const text = typeof said === "string" ? endsOf(redact(said.trim()).text, LONGEST_SAVE) : "";
    if (text) this.records.add(session, { role, text, at: this.now() });
  }

  private isDue(session: string): boolean {
    const since = this.records.sentAt(session) ?? this.records.said(session)[0]?.at ?? this.now();
    return this.now() - since >= EVERY_MS;
  }

  private starts(session: string, source: string): string {
    const left = this.records.left(QUIET_MS).filter((other) => other !== session);
    if (source === "compact") left.push(session);
    if (left.length > 0) this.here.later(left);
    if (!OPENS_ANEW.includes(source) || this.isAway()) return "";
    const answer = this.here.ask("opening", OPENING_SECONDS);
    if (answer === null) writeFileSync(this.awayFile, String(this.now()), { mode: 0o600 });
    if (answer && isOver(answer)) this.here.takeOut();
    const context = answer?.status === 200 ? answer.said.context : null;
    return typeof context === "string" && context ? JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } }) : "";
  }

  /** When nothing answered last. */
  private get awayFile(): string {
    return join(this.here.folder, "away");
  }

  private isAway(): boolean {
    return existsSync(this.awayFile) && this.now() - Number(readFileSync(this.awayFile, "utf8")) < AWAY_MS;
  }

  /** Everything of these sessions Nouride has not, one after another, until it has: what is said meanwhile goes too. */
  send(sessions: readonly string[]): void {
    for (const session of sessions) {
      for (let [stretch] = this.records.waiting(session); stretch; [stretch] = this.records.waiting(session)) {
        const answer = this.here.ask("save", SAVE_SECONDS, { session, stretch: stretch.id, turns: shortened(stretch.turns) });
        if (answer && isOver(answer)) return this.here.takeOut();
        // One that will never be taken is not sent again. For anything else there is a next time.
        if (!answer || (answer.status !== 200 && answer.status !== 400 && answer.status !== 413)) return;
        this.records.markSent(session, stretch);
      }
    }
  }
}
