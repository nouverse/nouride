/**
 * Where a proposed automation stands: the chat its card is put in, where its runs report, and what its agent is told of
 * both. For most it is the chat it was asked in. A connected app's is its person's own chat, since nobody but the app
 * reads the one it was asked in; and a change to a proposal still waiting stays where that one's card is.
 */

import type { Job, JobDelivery, JobPayload, ToolContext } from "@nouride/shared";
import { deliveryTarget } from "@/modules/cron/addressing.ts";
import type { JobInput } from "@/modules/cron/cron.store.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { AppPlace } from "@/modules/tools/app-place.ts";
import { resolveSendTarget, type SendTargets } from "./send-message.ts";

/** Why this chat cannot take a proposal: its card would go where nobody reads — a mission's conversation, a job's own. */
export function notAChat(ctx: ToolContext): string | null {
  if (ctx.gatewayId === MISSION_GATEWAY_ID || ctx.chatId.startsWith("cron:")) return "Propose scheduled work from a chat with a person in it: nobody reads this conversation.";
  return null;
}

/** An app's person with no chat has nowhere for the card, nor for what a run says: a proposal nobody would be told of. */
export const NO_CHAT = "The person this app acts for has no chat connected, so there is nowhere to put its card or to send what a run says. They can make it themselves, on the Automations page of their dashboard.";

/** Where a person turns a proposal on, as its agent tells them. */
function cardAt(posted: boolean, here: boolean): string {
  if (!posted) return "from the Automations page (its card could not be posted here)";
  return here ? "from its card here" : "from its card, in the chat it was proposed in and not this one";
}

/**
 * What the agent is told of a proposal made for an app: where its card and its runs' results went, which is not here,
 * and that the app's "go" turns nothing on.
 */
function toldOfApp(app: AppPlace, posted: boolean, goesTo: string | null): string {
  const from = posted ? "the card in their own chat" : "the Automations page of their dashboard (its card could not be posted in their chat)";
  return ` Each run's result goes to ${goesTo ?? "their own chat"}, not to this conversation. It stays off until its person turns it on from ${from}: what ${app.app} writes is not their yes.`;
}

/**
 * The chat a proposal's card stands in and its runs report to, as the context a `to` is read from: this one, or the
 * own chat of the person an app acts for. A change to one still waiting keeps that one's: asked for from another chat,
 * its card stood where it was and said "Results: here", and the results went to the chat the change was asked in.
 */
export function standsIn(ctx: ToolContext, app: AppPlace | null, changed: Job | null): ToolContext {
  const at = changed?.proposal ? changed.target : app?.chat;
  return at ? { ...ctx, ...at, gateway: at.gatewayId.split(":")[0] as ToolContext["gateway"] } : ctx;
}

/**
 * Where each run's result goes when that is not the chat it was proposed in, or null for here; a string is why `to`
 * names no chat. Resolved as `send` resolves its `to`, against the chats of the agent that will run the job: it
 * is that agent's connection the result goes out on.
 *
 * Without it a job could only report to the chat it was made in. Asked from the dashboard for a digest on a person's
 * WhatsApp every morning, an agent wrote "send it with a message to that chat" into the job's prompt instead: each run then
 * looked the chat up again, sent the digest as a message of its own, and reported a second time where it was made.
 * The field's own words name a run's files for the same reason: a run's file goes where its result does (`fileGoesTo`),
 * and an agent not told so wrote "send it to that chat, `path` set to that file" into a job for a picture.
 *
 * A change that says no `to` keeps where the job it replaces sends, its own chat too: a change of its hour does not move
 * its results. Asked for in a one-to-one, a digest a group read every morning came to that one-to-one from then on.
 */
export function resultsGoTo(args: Record<string, unknown>, ctx: ToolContext, targets: SendTargets, replaced: Job | null): { gatewayId: string; chatId: string } | null | string {
  const to = typeof args.to === "string" ? args.to.trim() : "";
  if (!to) return replaced ? notHere(deliveryTarget(replaced), ctx) : null;
  // No chat is "here" to the resolver, so this one resolves as any other: naming it is the same as leaving `to` out.
  const found = resolveSendTarget(to, targets, { gatewayId: ctx.gatewayId, chatId: "", gateway: ctx.gateway });
  if (!found.ok) return `\`to\` names no chat its results could go to. ${found.reason}`;
  return notHere(found.chat, ctx);
}

/** A chat as an address, or null when it is this one. */
function notHere(chat: { gatewayId: string; chatId: string }, ctx: ToolContext): { gatewayId: string; chatId: string } | null {
  return chat.gatewayId === ctx.gatewayId && chat.chatId === ctx.chatId ? null : { gatewayId: chat.gatewayId, chatId: chat.chatId };
}

/** What the agent is told of where its card is, and where each run's result goes: `goesTo` when that is not the card's chat. */
export function toldWhere(ctx: ToolContext, at: { there: ToolContext; app: AppPlace | null; posted: boolean; goesTo: string | null }): string {
  if (at.app) return toldOfApp(at.app, at.posted, at.goesTo);
  const here = at.there.gatewayId === ctx.gatewayId && at.there.chatId === ctx.chatId;
  return `${at.goesTo ? ` Each run's result goes to ${at.goesTo}, not here.` : ""} It stays off until a person turns it on ${cardAt(at.posted, here)}.`;
}

/**
 * A proposal's delivery and what it remembers between runs. Accept writes both over the job a change replaces, so a
 * change starts from that job's and alters only what the call names: made new, a quiet automation began to post to its
 * chat and lost its notes.
 */
export function deliveryAndMemory(
  args: Record<string, unknown>,
  replaced: Pick<Job, "delivery" | "session"> | null,
  says: { payload: JobPayload; elsewhere: { gatewayId: string; chatId: string } | null; lasts: number | undefined },
): { delivery: JobDelivery; session?: JobInput["session"] } {
  const was = replaced?.delivery;
  // A chat named to report to is told, and a mission always tells its chat.
  const { payload } = says;
  const mission = payload.kind === "mission" || (payload.kind === "steps" && payload.steps.some((step) => step.kind === "mission"));
  const tells = mission || (typeof args.to === "string" && args.to.trim() !== "");
  const mode = tells ? "announce" : (was?.mode ?? "announce");
  return {
    delivery: {
      mode,
      ...(mode === "webhook" && was?.webhookUrl ? { webhookUrl: was.webhookUrl } : {}),
      ...(was?.atOnce ? { atOnce: true as const } : {}),
      ...((args.once ?? was?.once) === true ? { once: true as const } : {}),
      ...(says.lasts !== undefined ? { lasts: says.lasts } : {}),
      ...says.elsewhere,
    },
    // A job of steps cannot read its chat's history.
    ...(replaced ? { session: replaced.session === "chat" && payload.kind === "steps" ? "fresh" : replaced.session } : {}),
  };
}
