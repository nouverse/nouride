/**
 * What was said between a mission and its people, as its page reads it: its questions with their answers, the notes, and
 * what its agent asked a yes for on the way with what became of it.
 *
 * Who said a thing goes out as a name, and as `mine` where the reader is that person by People, never as the id it is
 * kept under and never by a name that matches: two people of one name are two people. That an agent sent a note for its
 * person stays in the record and the log (`Told.via`): on the page it is the person's note.
 *
 * What came with one goes out by name, a folder by its path too: its file is read by its place here (`mission-files.ts`).
 */

import { statFile } from "@nouride/runtime";
import { previewHeadline, type ApprovalRequest } from "@nouride/shared";
import type { MissionAnswered, MissionCame, MissionSettled, MissionTold } from "@nouride/wire";
import { openQuestion } from "@/modules/missions/asking.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { questionAlone } from "@/modules/missions/options.ts";
import type { Answered, Mission, NoteFile, Told } from "@/modules/missions/types.ts";
import { idFormsFor, idsOf } from "@/modules/people/match.ts";
import type { ControlDeps } from "../types.ts";
import type { Reader } from "../whose.ts";

type ReaderIds = Pick<Reader, "ids">;

function who(said: { by?: string | undefined; from?: string | undefined }, reader: ReaderIds): { by?: string; mine?: true } {
  return { ...(said.by !== undefined ? { by: said.by } : {}), ...(said.from !== undefined && reader.ids.includes(said.from) ? { mine: true as const } : {}) };
}

function cameShown(files: readonly NoteFile[] | undefined): { files?: MissionCame[] } {
  if (!files?.length) return {};
  return {
    files: files.map((file) => ({
      name: file.name,
      kind: file.kind,
      ...(file.size !== undefined ? { size: file.size } : {}),
      ...(file.kind === "folder" ? { path: file.path } : {}),
      ...(file.closed ? { closed: true as const } : {}),
      ...(statFile(file.path) ? {} : { gone: true as const }),
    })),
  };
}

function answerShown(one: Answered, reader: ReaderIds): MissionAnswered {
  return {
    question: questionAlone(one),
    ...(one.options ? { options: one.options } : {}),
    at: one.at,
    ...(one.asked ? { asked: one.asked } : {}),
    ...(one.finished ? { finished: one.finished } : {}),
    ...(one.check ? { check: one.check } : {}),
    ...(one.answer !== undefined ? { answer: one.answer } : {}),
    ...who(one, reader),
    ...(one.answeredAt !== undefined ? { answeredAt: one.answeredAt } : {}),
    ...(one.read !== undefined ? { read: one.read } : {}),
    ...cameShown(one.files),
  };
}

/** A note, but not one that only took an answer to the turn at work: that is on its question. */
function noteShown(one: Told, reader: ReaderIds): MissionTold {
  return { id: one.id, by: one.by, ...who(one, reader), at: one.at, text: one.text, ...(one.read !== undefined ? { read: one.read } : {}), ...cameShown(one.files) };
}

/** All of it, for the mission's own page. */
export function saidOf(mission: Pick<Mission, "answers" | "told">, reader: ReaderIds): { answers: MissionAnswered[]; told: MissionTold[] } {
  return { answers: mission.answers.map((one) => answerShown(one, reader)), told: mission.told.filter((one) => one.answers === undefined).map((one) => noteShown(one, reader)) };
}

/** How many of the approvals that no longer wait a mission's page is sent: as many as it keeps answers. */
const SETTLED_SHOWN = 50;

/**
 * Who answered an approval, by the id its record keeps: an account's name from the dashboard, `cli` from the command
 * line, or the id of whoever answered in the chat the mission reports to, where its questions are asked.
 */
function settledBy(deps: Pick<ControlDeps, "users" | "ctx">, mission: Pick<Mission, "gatewayId">, id: string, reader: ReaderIds): { by?: string; mine?: true } {
  const account = deps.users?.byUsername(id);
  const forms = account ? [`web:${account.id}`] : idFormsFor({ gatewayId: mission.gatewayId, senderId: id });
  const person = deps.ctx.config.people.find((one) => idsOf(one).some((known) => forms.includes(known)));
  const name = person?.name || (account ? account.displayName.trim() || account.username : id === "cli" ? id : undefined);
  return { ...(name ? { by: name } : {}), ...(forms.some((form) => reader.ids.includes(form)) ? { mine: true as const } : {}) };
}

function settledAs(request: Pick<ApprovalRequest, "status" | "decision" | "grantable">): MissionSettled["answer"] {
  if (request.status === "expired") return "nobody";
  if (request.status === "denied") return "no";
  return request.decision === "allow-always" && request.grantable ? "always" : "once";
}

/** What its agent asked a yes for that no longer waits, newest first, from the approvals' own record. */
export function settledOf(deps: Pick<ControlDeps, "approvals" | "users" | "ctx">, mission: Pick<Mission, "id" | "gatewayId">, reader: ReaderIds): MissionSettled[] {
  return deps.approvals.recentlySettledForChat(MISSION_GATEWAY_ID, mission.id, 0, SETTLED_SHOWN).map((request) => {
    const answer = settledAs(request);
    return {
      id: request.id,
      tool: request.tool,
      ...(request.preview ? { about: previewHeadline(request.preview), kind: request.preview.kind } : {}),
      ...(request.reason ? { reason: request.reason } : {}),
      ...(request.hardlineClass ? { hardlineClass: request.hardlineClass } : {}),
      askedAt: request.requestedAt,
      at: request.resolvedAt ?? request.requestedAt,
      answer,
      // One nobody answered keeps a word of the gate's own there ("timeout"), which is nobody's name.
      ...(answer !== "nobody" && request.resolvedBy ? settledBy(deps, mission, request.resolvedBy, reader) : {}),
    };
  });
}

/**
 * For a list: the one question that waits, which is all a list draws. Fifty of each on every row is what this leaves
 * out, and the disk read for each file that came with them.
 */
export function openSaid(mission: Mission, reader: ReaderIds): { answers: MissionAnswered[]; told: MissionTold[] } {
  const open = openQuestion(mission);
  return { answers: open ? [answerShown(open, reader)] : [], told: [] };
}
