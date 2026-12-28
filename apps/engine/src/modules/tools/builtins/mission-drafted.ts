/**
 * What an agent is told of the mission it drafted or started: how it stands, what its person has of it, and what is
 * left to say. What the person has differs from one chat to another (`missions/telling.ts`): where the mission's page
 * opens, a card with its summary, and the brief and the limits on that page; elsewhere the notice in words, and the
 * brief under it as a file. Either has Start it and Drop it under it where the chat draws buttons. An agent told of
 * buttons that are not there sends its person looking for them. And one an app asked for is told in its person's own
 * chat (`app-place.ts`), never in the app's.
 */

import { LOCAL_GATEWAY_ID, type ToolContext, type ToolResult } from "@nouride/shared";
import { BRIEF_FILE, isDraft, signedOffBy } from "@/modules/missions/drafts.ts";
import { MISSIONS_PAGE_CHAT } from "@/modules/missions/gateway.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import { doneWhen, shortId } from "@/modules/missions/page.ts";
import type { StartRequest } from "@/modules/missions/start.ts";
import type { DraftAnswered } from "@/modules/missions/telling.ts";
import type { Mission } from "@/modules/missions/types.ts";
import type { AppPlace } from "@/modules/tools/app-place.ts";
import { refused } from "./mission-claims.ts";

/** A draft with no words for its person, where its notice is made of them. */
export const NO_SUMMARY =
  "A draft needs a `summary`: its brief told to the person, two to four sentences in their language, saying what they get and what it takes. " +
  "It is what the draft's notice says, with the rest one press away. Call it again with one.";

/** A new goal or brief with the summary left as it was, said with that one so it can be given again where it still holds. */
export const summaryAgain = (mission: Pick<Mission, "gist">): string =>
  "A changed goal or brief needs its `summary` with it: the brief told to the person, two to four sentences in their language. " +
  (mission.gist ? `Its notice says now: "${mission.gist}" Give that again if it still holds.` : "Give one.");

/** Where a draft made for a connected app is told, and whose it is: its person's own chat, else the Missions page alone. */
export function toldForApp(app: AppPlace): Pick<StartRequest, "startedBy" | "gatewayId" | "chatId" | "owner" | "byApp"> {
  const { senderId, ...chat } = app.chat ?? { gatewayId: LOCAL_GATEWAY_ID, chatId: MISSIONS_PAGE_CHAT, senderId: app.owner.replace(/^web:/, "") };
  return { ...chat, startedBy: senderId, owner: app.owner, byApp: app.app };
}

/** Where a draft made in this chat is told, and whose it is: here, with the chat's own task going into it (`missions/carry.ts`), unless it is an app's. */
export function toldAt(ctx: ToolContext, app: AppPlace | null): Pick<StartRequest, "startedBy" | "gatewayId" | "chatId" | "from" | "owner" | "byApp"> {
  if (!app) {
    const here = { gatewayId: ctx.gatewayId, chatId: ctx.chatId };
    return { ...here, startedBy: ctx.senderId, from: { agentId: ctx.agentId, ...here, ...(ctx.turnId ? { turnId: ctx.turnId } : {}) } };
  }
  return toldForApp(app);
}

/** What a changed draft's notice says now, and where that is: an agent changes its draft from any chat of its own. */
export function noticeNow(mission: Pick<Mission, "gatewayId" | "chatId">, ctx: ToolContext): string {
  if (mission.gatewayId === LOCAL_GATEWAY_ID && mission.chatId === MISSIONS_PAGE_CHAT) return "Its page says so now.";
  const where = mission.chatId === ctx.chatId ? "in this chat" : "in the chat it was put in, not this one,";
  return `Its notice ${where} says so now: it was rewritten where it stands, or one line was added under it.`;
}

/** The brief of a draft, and how its person has it. */
function briefOfDraft(missions: Missions, mission: Mission, failed: string | null, onPage: boolean): string {
  if (failed) return `\nIts brief could not be written: ${failed}. Write it again with \`edit\`.`;
  // Its own, or a file its goal names, named by that file's own path.
  const brief = missions.brief(mission);
  if (!brief) return `\nIt has no brief. One given with \`edit\` is kept as ${missions.briefPath(mission)}${onPage ? ", and the person reads it on the mission's page" : " and sent to the person"}.`;
  return onPage
    ? `\nIts brief: ${brief.path}. The person reads it on the mission's page: do not paste it into the chat as well. Change it before it starts with \`edit\`.`
    : `\nIts brief: ${brief.path}. The person was sent it as ${BRIEF_FILE} under the notice: do not paste it into the chat as well. Change it before it starts with \`edit\`, and they are sent it again.`;
}

/** What a draft's card has besides its title and its summary, by how it is answered there, and how it is started. */
const ON_THE_CARD: Record<DraftAnswered, { has: string; starts: string }> = {
  page: { has: "and Open, which leads to its page", starts: 'Start it on that page, or their "go" passed on with action "run"' },
  buttons: { has: "Start it and Drop it, and Open page, which leads to its page", starts: 'a tap on Start it here in the chat, the same button on its page, or their "go" passed on with action "run"' },
  reply: {
    has: "and the address of its page. This chat draws no buttons, so the card says that a reply here starts it or drops it",
    starts: 'their "go" passed on with action "run", or Start it on that page. Where they say to drop it, that is action "stop"',
  },
};

/** The notice of a draft in the chat it was made in, and how its person starts it from there. */
function noticeHere(id: string, onPage: boolean, answered: DraftAnswered): string {
  const card = ON_THE_CARD[answered];
  const drawn = answered === "reply" ? "in words, with the commands that start it and drop it: this chat draws no buttons" : "with Start it and Drop it";
  return onPage
    ? `Its notice is in this chat as a card: its title, your summary, ${card.has}. Nothing runs until the person starts it: ${card.starts}. Change it before then with action "edit". ` +
        `Say in a line or two that it is drafted and how it will be judged done, and not what the card says already; do not do the work here as well.`
    : `Its notice is in this chat ${drawn}. Nothing runs until the person starts it: ${answered === "reply" ? "" : "a tap on Start it here in the chat, "}/mission accept ${id}, the dashboard, ` +
        `or their "go" passed on with action "run". Change it before then with action "edit". ` +
        `Tell the person what you drafted and how it will be judged done; do not do the work here as well.`;
}

/** The notice of a draft an app asked for, as it stands in its person's own chat. */
function noticeThere(onPage: boolean, answered: DraftAnswered): string {
  if (!onPage) return answered === "reply" ? "with the commands that start it and drop it" : "with Start it and Drop it";
  return { page: "as a card with Open, which leads to its page", buttons: "as a card with Start it, Drop it and Open page", reply: "as a card that they answer there with a reply" }[answered];
}

/**
 * Where the notice of a draft an app asked for went, and what the agent answers that app. Told "in this chat", it sent
 * the app to a card that is not there; and the app's "go" is not its person's.
 */
function noticeForApp({ app, chat }: AppPlace, onPage: boolean, answered: DraftAnswered): string {
  const where = chat
    ? `Its notice went to its person's own chat, ${noticeThere(onPage, answered)}, and is not in this conversation.`
    : "Its person has no chat connected, so nothing was sent: it waits in the Backlog of the Missions page on their dashboard.";
  return (
    `${where} Nothing runs until they start it themselves: what ${app} writes is not their yes, so never start it from here. Change it before then with action "edit". ` +
    `Tell ${app} what you drafted, how it will be judged done, and that it waits for its person to start it; do not do the work here as well.`
  );
}

function ofDraft(missions: Missions, mission: Mission, briefFailed: string | null, pageLine: string, app: AppPlace | null): string {
  const id = shortId(mission.id);
  const onPage = missions.opensFrom(mission);
  // What was taken of the limits it named, as the person reads them.
  const own = missions.ownLimits(mission);
  const limits = own ? `\n${own}. The person sees this ${onPage ? "on its page" : "in its notice"}.` : "";
  const answered = missions.draftAnswered(mission);
  const notice = app ? noticeForApp(app, onPage, answered) : noticeHere(id, onPage, answered);
  return `Drafted mission ${id}, "${mission.title}": ${mission.goal}\nDone when ${doneWhen(mission)}; signed off by ${signedOffBy(mission)}.${briefOfDraft(missions, mission, briefFailed, onPage)}${limits}${pageLine}\n${notice}`;
}

function ofStart(missions: Missions, mission: Mission, queued: string | undefined, briefFailed: string | null): string {
  // Why it waits is the dispatcher's own decision (`blockedBy`), not guessed again here.
  const waits = queued ? `\nIt waits because ${queued}; it starts by itself once that clears.` : "";
  const read = missions.opensFrom(mission) ? "and the person reads it on its page" : "and the person is sent it under the notice that it started";
  const brief = briefFailed ? `\nIts brief could not be written (${briefFailed}): it starts from its goal alone.` : missions.brief(mission) ? `\nIts brief is in its folder as ${BRIEF_FILE}, ${read}.` : "";
  return `Mission ${shortId(mission.id)} ${mission.status === "queued" ? "queued" : "started"}, "${mission.title}": ${mission.goal}${waits}\nDone when ${doneWhen(mission)}.${brief}\nIt runs on its own and reports to this chat. Tell the person you started it; do not do the work here as well.`;
}

/** What the agent is told it started or drafted; a draft with its page, where a link goes into its chat and none is there yet. */
export function started(missions: Missions, result: ReturnType<Missions["start"]>, pageOf?: (id: string) => string | null, briefFailed: string | null = null, app: AppPlace | null = null): ToolResult {
  if ("refused" in result) return refused(result.refused);
  const { mission } = result;
  // Another of its missions in the same repository: two missions that each merge into one branch were how a joint piece
  // of work ended with two owners. Starting it separately is still the agent's call.
  const beside = missions.sameRepository(mission);
  const reminder = beside.length > 0 ? `\n${beside.map((one) => shortId(one.id)).join(", ")} ${beside.length === 1 ? "is" : "are"} still running in this repo; make it a sub-mission, or start separately? If it belongs to that work, stop this one (action "stop") and hand it out from there.` : "";
  // A draft's card opens its page over the agent's words: handed the address as well, it wrote it out under the card. An
  // app has no card, and hands its person the page.
  const page = missions.opensFrom(mission) && !app ? null : pageOf?.(mission.id);
  const said = isDraft(mission) ? ofDraft(missions, mission, briefFailed, page ? `\nPage: ${page}` : "", app) : ofStart(missions, mission, result.queued, briefFailed);
  return { content: `${said}${reminder}`, isError: false };
}
