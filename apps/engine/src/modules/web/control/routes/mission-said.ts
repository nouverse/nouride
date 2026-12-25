/**
 * What was said between a mission and its people, as its page reads it: its questions with their answers, and the notes.
 *
 * Who said a thing goes out as a name, and as `mine` where the reader is that person by People, never as the id it is
 * kept under and never by a name that matches: two people of one name are two people. That an agent sent a note for its
 * person stays in the record and the log (`Told.via`): on the page it is the person's note.
 */

import type { MissionAnswered, MissionTold } from "@nouride/wire";
import { openQuestion } from "@/modules/missions/asking.ts";
import { questionAlone } from "@/modules/missions/options.ts";
import type { Answered, Mission, Told } from "@/modules/missions/types.ts";
import type { Reader } from "../whose.ts";

type ReaderIds = Pick<Reader, "ids">;

function who(said: { by?: string | undefined; from?: string | undefined }, reader: ReaderIds): { by?: string; mine?: true } {
  return { ...(said.by !== undefined ? { by: said.by } : {}), ...(said.from !== undefined && reader.ids.includes(said.from) ? { mine: true as const } : {}) };
}

function answerShown(one: Answered, reader: ReaderIds): MissionAnswered {
  return {
    question: questionAlone(one),
    ...(one.options ? { options: one.options } : {}),
    at: one.at,
    ...(one.asked ? { asked: one.asked } : {}),
    ...(one.finished ? { finished: one.finished } : {}),
    ...(one.answer !== undefined ? { answer: one.answer } : {}),
    ...who(one, reader),
    ...(one.answeredAt !== undefined ? { answeredAt: one.answeredAt } : {}),
    ...(one.read !== undefined ? { read: one.read } : {}),
  };
}

/** A note, but not one that only took an answer to the turn at work: that is on its question. */
function noteShown(one: Told, reader: ReaderIds): MissionTold {
  return { id: one.id, by: one.by, ...who(one, reader), at: one.at, text: one.text, ...(one.read !== undefined ? { read: one.read } : {}) };
}

/** All of it, for the mission's own page. */
export function saidOf(mission: Pick<Mission, "answers" | "told">, reader: ReaderIds): { answers: MissionAnswered[]; told: MissionTold[] } {
  return { answers: mission.answers.map((one) => answerShown(one, reader)), told: mission.told.filter((one) => one.answers === undefined).map((one) => noteShown(one, reader)) };
}

/** For a list: the one question that waits, which is all a list draws. Fifty of each on every row is what this leaves out. */
export function openSaid(mission: Mission, reader: ReaderIds): { answers: MissionAnswered[]; told: MissionTold[] } {
  const open = openQuestion(mission);
  return { answers: open ? [answerShown(open, reader)] : [], told: [] };
}
