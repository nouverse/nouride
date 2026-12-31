/**
 * What was said in the sessions here, kept beside the hook until Nouride has it: a file for each session with a line for
 * each thing said, its secrets already out of it, and one that says how much of it was sent.
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isSaid, type SaidTurn } from "../apps.ts";

/** So long with nothing said, and what follows is another conversation, though the app calls it the same session. */
const SILENCE_MS = 4 * 60 * 60 * 1000;
/** A session nobody came back to for so long is forgotten here, sent or not. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

const LINES = ".jsonl";
const SENT = ".sent.json";

/** One stretch of a session: what was said on one day, with no long silence in it. */
export interface Stretch {
  /** The minute it began, by the clock here: `202612302215`. */
  id: string;
  turns: SaidTurn[];
}

const two = (n: number): string => String(n).padStart(2, "0");
function minuteOf(at: number): string {
  const day = new Date(at);
  return `${day.getFullYear()}${two(day.getMonth() + 1)}${two(day.getDate())}${two(day.getHours())}${two(day.getMinutes())}`;
}
const sameDay = (one: number, other: number): boolean => minuteOf(one).slice(0, 8) === minuteOf(other).slice(0, 8);

/**
 * A session as the conversations it was. An app takes one up again after days, or keeps it open for as long: saved whole
 * each time, what was said last week would be filed anew every night. A reply stays with what it answers.
 */
export function stretchesOf(said: readonly SaidTurn[]): Stretch[] {
  const out: Stretch[] = [];
  for (const turn of said) {
    const now = out.at(-1);
    const before = now?.turns.at(-1);
    const goesOn = before && (turn.role === "assistant" || (turn.at - before.at < SILENCE_MS && sameDay(before.at, turn.at)));
    if (now && goesOn) now.turns.push(turn);
    else out.push({ id: minuteOf(turn.at), turns: [turn] });
  }
  return out;
}

export class Records {
  constructor(
    private readonly folder: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** An app's id for a session as the name of its file; null for one that names none. */
  private file(session: string, end: string): string | null {
    const name = session.replace(/[^\w-]/g, "-").slice(0, 48);
    return /\w/.test(name) ? join(this.folder, `${name}${end}`) : null;
  }

  add(session: string, turn: SaidTurn): void {
    const file = this.file(session, LINES);
    if (!file) return;
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    appendFileSync(file, `${JSON.stringify(turn)}\n`, { mode: 0o600 });
  }

  said(session: string): SaidTurn[] {
    const file = this.file(session, LINES);
    if (!file || !existsSync(file)) return [];
    return readFileSync(file, "utf8").split("\n").flatMap((line) => {
      try {
        const turn: unknown = JSON.parse(line);
        return isSaid(turn) ? [turn] : [];
      } catch {
        // The end of the file, or a line the computer went down in.
        return [];
      }
    });
  }

  /** How many turns of each stretch Nouride has. */
  sent(session: string): Record<string, number> {
    const file = this.file(session, SENT);
    if (!file || !existsSync(file)) return {};
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, number>;
    } catch {
      return {};
    }
  }

  markSent(session: string, { id, turns }: Stretch): void {
    const file = this.file(session, SENT);
    if (!file) return;
    writeFileSync(`${file}.new`, JSON.stringify({ ...this.sent(session), [id]: turns.length }), { mode: 0o600 });
    renameSync(`${file}.new`, file);
  }

  /** The stretches of a session Nouride has not, or not whole. One with nothing asked or nothing answered is no conversation. */
  waiting(session: string): Stretch[] {
    const sent = this.sent(session);
    return stretchesOf(this.said(session)).filter(({ id, turns }) => sent[id] !== turns.length && turns.some(({ role }) => role === "user") && turns.some(({ role }) => role === "assistant"));
  }

  /** When something was last sent of a session; null for one nothing was sent of. */
  sentAt(session: string): number | null {
    const file = this.file(session, SENT);
    return file && existsSync(file) ? statSync(file).mtimeMs : null;
  }

  /** The sessions with something to send that nothing was said in for `quietMs`, without those nobody came back to. */
  left(quietMs: number): string[] {
    if (!existsSync(this.folder)) return [];
    const names = readdirSync(this.folder);
    for (const name of names) if (this.now() - statSync(join(this.folder, name)).mtimeMs > KEPT_MS) rmSync(join(this.folder, name));
    return names
      .filter((name) => name.endsWith(LINES) && existsSync(join(this.folder, name)) && this.now() - statSync(join(this.folder, name)).mtimeMs >= quietMs)
      .map((name) => name.slice(0, -LINES.length))
      .filter((session) => this.waiting(session).length > 0);
  }
}
