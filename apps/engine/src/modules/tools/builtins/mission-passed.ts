/**
 * What an agent hands one of its missions for the person it is talking to: a note (`tell`), the answer to the
 * question the mission asked (`answer`), and the word that starts a draft (`run`, in `mission-own.ts`).
 *
 * Each is the person's own, kept under their name with the agent that sent them on the record alone. So each is taken
 * only in the turn that person's own message started, and only from somebody who may do the same on the mission's page:
 * `mayNot` is that page's rule, handed in (`web/control/whose.ts` `mayNotAct`), never a second one written here.
 *
 * `answer` is also how an agent answers a question itself, for a mission it started. The call says whose words they are,
 * and names the question: before it did, an agent that passed on what a person had said was kept as the one who
 * answered, nobody asked who was speaking, and words meant for one question answered the next.
 */

import { clip, isAppChat, type ToolContext, type ToolResult } from "@nouride/shared";
import type { CameWith } from "@/modules/missions/note-keeping.ts";
import { openQuestion } from "@/modules/missions/asking.ts";
import { isMissionChat } from "@/modules/missions/gateway.ts";
import { shortId } from "@/modules/missions/page.ts";
import { inChat, questionId, type MayNot, type Mission, type SaidBy } from "@/modules/missions/types.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { refused, text } from "./mission-claims.ts";
import type { OwnMissionsDeps } from "./mission-own.ts";

/** Whose words an answer is: the person's the agent is talking to, or the agent's own. */
export const WHOSE = ["person", "own"] as const;

/** A question as an agent is shown it, with the id its answer names. */
export function questionShown(asked: { question: string; at: number }): string {
  return `"${clip(asked.question.trim(), 600)}" (question_id \`${questionId(asked)}\`)`;
}

/** Where a person agrees to a change of a check themselves, as an agent tells them: no agent passes that on. */
export function theirOwnWord(mission: Pick<Mission, "id">): string {
  return `They say so themselves: the buttons under its notice, the mission's page, or /mission answer ${shortId(mission.id)} agree (or refuse).`;
}

/**
 * Whether this turn is one a person's message started, whose words an agent may pass on: not a mission's own turn, whose
 * context carries its starter's id, so it could say anything as them; not an agent asking another; and not a schedule's,
 * a job's or any turn nobody watches; and not an app's, whose words are written for its person and not by them.
 */
export function startedByAPerson(ctx: ToolContext): boolean {
  return !isMissionChat(ctx) && !isAppChat(ctx) && !ctx.askedBy && !ctx.unattended && ctx.senderId !== SYSTEM_SENDER;
}

/** Which turn that is, in a refusal in any other. */
export const THEIR_TURN = "in the turn their own message started, not from a mission's turn, another agent's or a connected app's ask, or a scheduled run.";

/** What an agent does for the person it is talking to, as a refusal names it, and the command they have for it themselves. */
const FOR_THEM = {
  tell: { what: "tell it something", command: "/mission tell where the mission reports" },
  answer: { what: "answer it", command: "/mission answer where the mission reports" },
  run: { what: "start it", command: "Start it, under its notice or on its page, or /mission accept where the draft is" },
} as const;

/** The person whose words these are, as the mission's record keeps them, or why they may not be passed on to it. */
export function speaking(deps: OwnMissionsDeps, mission: Mission, ctx: ToolContext, verb: keyof typeof FOR_THEM): SaidBy | ToolResult {
  const who = { gatewayId: ctx.gatewayId, senderId: ctx.senderId };
  const known = deps.speaker?.(who);
  if (!known || !deps.mayNot) return refused(`Who is speaking cannot be told here. The person can use ${FOR_THEM[verb].command}.`);
  // As People names them, else as the chat does, as `/mission tell` writes it; and the id last.
  const name = known.name ?? ctx.senderName?.trim() ?? ctx.senderId;
  const why: MayNot | null = deps.mayNot(who, mission);
  const { what } = FOR_THEM[verb];
  if (why === "reads-only") return refused(`${name}'s account may not act on missions here, so nothing of theirs is passed on. Somebody who may act on mission ${shortId(mission.id)} can ${what} on its page.`);
  if (why) return refused(`Only the person mission ${shortId(mission.id)} is for, or an admin, can ${what}, and ${name} is neither.`);
  return { ...inChat(name, who), via: ctx.agentId };
}

const isRefusal = (said: SaidBy | ToolResult): said is ToolResult => "isError" in said;

/** Marked where this turn had read outside content by the time it wrote: what it writes may be what that said. */
export const readOutside = (ctx: ToolContext): { outside?: true } => (ctx.untrustedRead?.length ? { outside: true } : {});

/** How many files and folders went with somebody's words, for the audit; nothing where none did. */
const withFiles = (given: readonly unknown[]) => (given.length > 0 ? { files: given.length } : {});

/** `tell`: the person's note, written out by the agent, to a mission of its own, with what the call names to go with it. */
export async function passNote(deps: OwnMissionsDeps, mission: Mission, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  const who = speaking(deps, mission, ctx, "tell");
  if (isRefusal(who)) return who;
  const words = text(args.text);
  const given = await deps.given(args.attachments, ctx);
  if (!Array.isArray(given)) return given;
  const told = await deps.missions.bringing(mission.id, given, (came) => deps.missions.tell(mission.id, words, who, { ...came, ...readOutside(ctx) }));
  if ("refused" in told) return refused(told.refused);
  deps.audit?.record({ action: "mission_tell", actor: who.name, agentId: mission.agentId, details: { mission: mission.id, via: `agent ${ctx.agentId}`, chars: words.length, ...withFiles(given) } });
  return { content: `${told.said} It is on the mission as ${who.name}'s note. Say in the chat what you sent.`, isError: false };
}

/** `answer`: the person's answer passed on, or the agent's own, to the question it names, with what goes with it. */
export async function passAnswer(deps: OwnMissionsDeps, mission: Mission, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  // In a mission's own turn there is nobody to pass an answer on from: what it says is its agent's.
  const whose = text(args.whose) || (isMissionChat(ctx) ? "own" : "");
  const named = text(args.question_id).replaceAll("`", "");
  const open = openQuestion(mission);
  // Its checks are what "done" means, so a new one is agreed to by the person's own press: never by the agent that
  // proposed it, and never as words an agent says they said.
  if (open?.check) return refused(`Mission ${shortId(mission.id)} asks its person to replace a check, and only they can agree to that or refuse it. ${theirOwnWord(mission)}`);
  if (open && (!named || !WHOSE.some((one) => one === whose))) {
    return refused(
      `Mission ${shortId(mission.id)} asks: ${questionShown(open)}. Call "answer" again with that \`question_id\`` +
        (isMissionChat(ctx) ? "." : ', and `whose`: "person" where the person you are talking to gave this answer in this turn, "own" where it is yours.'),
    );
  }
  if (whose === "person" && !startedByAPerson(ctx)) return refused(`A person's answer is passed on ${THEIR_TURN}`);
  const who: SaidBy | ToolResult = whose === "person" ? speaking(deps, mission, ctx, "answer") : { name: `agent ${ctx.agentId}`, byAgent: true };
  if (isRefusal(who)) return who;
  const words = text(args.text);
  const given = await deps.given(args.attachments, ctx);
  if (!Array.isArray(given)) return given;
  const answer = (came: CameWith) => deps.missions.answer(mission.id, words, who, { question: askedAt(named), ...came, ...readOutside(ctx) });
  const acted = await deps.missions.bringing(mission.id, given, answer);
  if ("refused" in acted) {
    // Another one waits now: named with its id, since these words were for the one before it.
    const now = acted.why === "asked-since" && open ? ` It asks now: ${questionShown(open)}. These words were for the question before it, so put this one to whoever answers.` : "";
    return refused(now ? `That question of mission ${shortId(mission.id)} no longer waits.${now}` : acted.refused);
  }
  if (whose === "person") deps.audit?.record({ action: "mission_answer", actor: who.name, agentId: mission.agentId, details: { mission: mission.id, via: `agent ${ctx.agentId}`, chars: words.length, ...withFiles(given) } });
  // One that went on working says where the answer went, as a `tell` does; one that waited goes on with it.
  const kept = whose === "person" ? ` It is on the mission as ${who.name}'s answer. Say in the chat that you passed it on.` : "";
  return { content: `${acted.said ?? `Answered; mission ${shortId(mission.id)} goes on.`}${kept}`, isError: false };
}

/** The question an id names, as the record keeps it: when it was asked. One that names none is none's. */
function askedAt(id: string): number {
  return /^[0-9a-z]{1,11}$/.test(id) ? Number.parseInt(id, 36) : 0;
}
