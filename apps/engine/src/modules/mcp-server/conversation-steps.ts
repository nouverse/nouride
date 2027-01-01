/**
 * What an agent did in a conversation, as an app reads it from the event stream's rows (`docs/EVENTS.md`): a short line
 * a step for a model, or the rows themselves for a program that draws the work as the dashboard does.
 */

import { clip } from "@nouride/shared";
import type { EventRow } from "@/modules/events/events.store.ts";
import type { TurnRecord } from "@/modules/turns/turns.store.ts";

const STEPS = ["tool", "tool_done", "note", "waiting", "steer", "steer_reply", "retry", "compact"];
/** The rows the lines are read from: `turn` holds an earlier turn's answer, `unstep` says which steps were taken back. */
export const LINE_ROWS: readonly string[] = [...STEPS, "turn", "unstep"];
/** What a program is given: the work, and the answer as it is written. Not what it cost, nor what the audit log keeps. */
export const PROGRAM_ROWS: readonly string[] = [...STEPS, "reasoning", "turn", "reply", "unstep"];

const LINE_MAX = 300;

/** One step of the work, or (`answer`) what a turn before the newest one said. */
export interface StepLine {
  at: string;
  kind: string;
  text: string;
  failed?: true;
}

/** A row as the event contract has it, without where it was: every row of a conversation is that conversation's. */
export type ProgramRow = Pick<EventRow, "seq" | "at" | "turnId" | "kind" | "data">;

/**
 * A turn's own rows hold the beginning of a long message, answer or error, and no more, and none of a question it ended
 * on: all of it is in its record.
 */
export function whole(row: EventRow, turn: TurnRecord): EventRow {
  if (row.kind !== "turn") return row;
  const { truncated, cut, ...data } = row.data;
  const all = { prompt: turn.prompt, reply: turn.reply, error: turn.error };
  const { question } = turn;
  return { ...row, data: { ...data, ...Object.fromEntries(Object.entries(all).filter(([key]) => key in data)), ...(question && data.phase === "end" ? { question } : {}) } };
}

/**
 * Lines for a model. Left out: a helper's own steps inside a call, which the call's line stands for, and a step taken
 * back. An answer that a later turn followed is a line too, for `reply` is only ever the newest turn's.
 */
export function linesOf(rows: readonly EventRow[], newestTurn: string | undefined): StepLine[] {
  const takenBack = new Set(rows.flatMap((row) => (row.kind === "unstep" && Array.isArray(row.data.steps) ? row.data.steps.map((step) => `${row.turnId} ${step}`) : [])));
  return rows.flatMap((row): StepLine[] => {
    const at = new Date(row.at).toISOString();
    const text = String((row.kind === "turn" ? row.data.reply : row.data.text) ?? "").trim();
    if (!text || row.kind === "unstep") return [];
    if (row.kind === "turn") return row.data.phase === "start" || row.turnId === newestTurn ? [] : [{ at, kind: "answer", text }];
    if (row.data.via !== undefined || takenBack.has(`${row.turnId} ${row.data.step}`)) return [];
    return [{ at, kind: row.kind, text: clip(text, LINE_MAX), ...(row.data.error === true ? { failed: true as const } : {}) }];
  });
}

export const rowsOf = (rows: readonly EventRow[]): ProgramRow[] => rows.map(({ seq, at, turnId, kind, data }) => ({ seq, at, turnId, kind, data }));

/** The answer a row goes on with, where it is a row of one: where in it, and what is written there. */
export const written = ({ data }: Pick<EventRow, "data">): { from: number; text: string } => data as { from: number; text: string };

/** Takes the credentials out of a text that comes in pieces: an end that may begin one is kept for the next piece. */
export type PieceMasker = { push(text: string): string };

/**
 * The rows of an answer, masked as the one text they make. Each holds what was written since the one before, so a
 * credential may be cut in two between them: masked row by row it stands in neither, and is whole for whoever puts them
 * together. Each says where it goes on in the masked text. `before`: the answer as the rows before that one left it.
 */
export function maskedAnswers(rows: readonly ProgramRow[], before: (row: ProgramRow) => string, masker: () => PieceMasker): ProgramRow[] {
  let at: { turnId: string | null; raw: number; masked: number; mask: PieceMasker } | undefined;
  return rows.map((row) => {
    if (row.kind !== "reply") return row;
    const { from, text } = written(row);
    // The first of a page, one of another turn, an answer written anew: it goes on from what stands before it.
    if (at?.turnId !== row.turnId || at.raw !== from) {
      const mask = masker();
      at = { turnId: row.turnId, raw: from, masked: mask.push(from > 0 ? before(row).slice(0, from) : "").length, mask };
    }
    const next = at.mask.push(text);
    const masked = { ...row, data: { ...row.data, from: at.masked, text: next } };
    at = { ...at, raw: from + text.length, masked: at.masked + next.length };
    return masked;
  });
}
