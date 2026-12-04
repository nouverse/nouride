/**
 * What the agents a turn asked answered, for the chat to draw beside it (`ChatTurn.answers`).
 *
 * An asked agent's answer went back to the agent that asked as a tool's result, and from there only into that agent's
 * own words: a person reading the chat saw "asked Nox" and then a retelling, never what Nox said. Each answer is kept as
 * the asked agent's own turn record, a delegate's (`ask_agent`), whose reply is its words: one waited for is written as
 * it ends (`pipeline/delegated-turn.ts` `keepAnswer`), one that moved to the background had its record already.
 *
 * Where it is drawn follows where it reached the agent that asked: one waited for, inside the asking turn (`parent`);
 * one from the background, on the turn its job's end woke (`job`). Not one the room already read as that agent's own
 * message (`SHOWN_ANSWER`): drawn twice, it read as said twice. Several asked in one call whose answers came together are
 * drawn on the one turn that passed them on (`cause.jobs`): the wake-up with all of them, or a person's turn that took the
 * ones in while the rest were at work. A later word an asked agent sent (`tell_asker`) is drawn on the turn it woke, by
 * the name both carry (`cause.update`).
 */

import type { SqliteDb } from "@nouride/runtime";
import { SHOWN_ANSWER } from "@nouride/shared";
import type { AskAnswer, TurnCause } from "@nouride/wire";

/** The turns answers are looked up for: where each is, and why it started. */
interface Asking {
  id: string;
  gatewayId: string;
  chatId: string;
  startedAt: number;
  cause?: TurnCause;
}

interface AnswerRow {
  id: string;
  agent_id: string;
  prompt: string;
  reply: string;
  status: string;
  error: string | null;
  ended_at: number | null;
  cause: string | null;
}

/** A row's cause, or nothing where it holds none a reader can use: one that does not parse leaves the row out, not the chat. */
function causeOf(raw: string | null): Partial<TurnCause> | undefined {
  try {
    const value = raw ? (JSON.parse(raw) as unknown) : undefined;
    return value && typeof value === "object" ? (value as Partial<TurnCause>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Each turn's answers, by its id, oldest first. A turn that asked nobody is not in it. The turns are one chat's, as every
 * reader hands them — a transcript, a room's live view, one turn at work — and read in one statement, on the chat's index.
 */
export function askAnswers(db: SqliteDb, turns: readonly Asking[]): Map<string, AskAnswer[]> {
  const out = new Map<string, AskAnswer[]>();
  const chat = turns[0];
  if (!chat) return out;
  const mine = turns.filter((turn) => turn.gatewayId === chat.gatewayId && turn.chatId === chat.chatId);
  // From its oldest turn on. A turn an answer from the background woke reads the chat from its start: that answer's
  // record began when its ask moved there, and a job has no clock unless the install set one (`job_max_ms`).
  const since = Math.min(...mine.map((turn) => ((turn.cause?.job && turn.cause.asked) || turn.cause?.jobs?.length || turn.cause?.update ? 0 : turn.startedAt)));
  const own = new Set(mine.map((turn) => turn.id));
  // The turn a job's end woke, by that job: where an answer from the background reached the agent that asked.
  const woke = new Map<string, string>();
  for (const turn of mine) {
    if (turn.cause?.job && turn.cause.asked) woke.set(turn.cause.job, turn.id);
    for (const job of turn.cause?.jobs ?? []) woke.set(job, turn.id);
    if (turn.cause?.update) woke.set(turn.cause.update, turn.id);
  }

  const rows = db
    .prepare<AnswerRow>(
      `SELECT id, agent_id, prompt, reply, status, error, ended_at, cause FROM turn_records
       WHERE gateway_id = ? AND chat_id = ? AND started_at >= ? AND status != 'running'
         AND json_extract(cause, '$.via') IN ('ask_agent', ?)
       ORDER BY started_at, seq`,
    )
    .all(chat.gatewayId, chat.chatId, since, SHOWN_ANSWER);
  const shown = new Set(rows.flatMap((row) => {
    const cause = causeOf(row.cause);
    return cause?.via === SHOWN_ANSWER && cause.parent ? [`${cause.parent}\n${row.agent_id}`] : [];
  }));
  for (const row of rows) {
    const cause = causeOf(row.cause);
    if (cause?.via !== "ask_agent" || row.ended_at === null) continue;
    if (cause.parent && shown.has(`${cause.parent}\n${row.agent_id}`)) continue;
    const at = cause.update ? woke.get(cause.update) : cause.job ? woke.get(cause.job) : cause.parent && own.has(cause.parent) ? cause.parent : undefined;
    if (!at) continue;
    const answer: AskAnswer = {
      turnId: row.id,
      agentId: row.agent_id,
      task: row.prompt,
      text: row.reply,
      status: row.status as AskAnswer["status"],
      ...(row.error ? { error: row.error } : {}),
      endedAt: row.ended_at,
      ...(cause.update ? { update: true as const } : {}),
    };
    out.set(at, [...(out.get(at) ?? []), answer]);
  }
  return out;
}
