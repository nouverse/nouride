/**
 * A later word from an asked agent to the agent that asked it: `tell_asker`, lent to the asked agent's turn.
 *
 * An asked agent's answer is one, at the end of its turn. A background job it started already reports to the agent that
 * asked (`ToolContext.askedBy`), but a correction or a piece of news of its own had no road: on the box the asked agent
 * corrected itself later ("list Fokus ternyata tidak ada") with nothing to carry it. This is that road, the one a job's end
 * takes: the update goes into the asking agent's chat as a message from the daemon (`WakeUps.wakeForAskUpdate`), the
 * asking agent is woken there, and it says it on, or says nothing when there is nothing in it for the person.
 *
 * Lent only to an asked agent's turn, which is the turn that knows who asked and where. With the asks handed to it from
 * earlier in the conversation (`earlier-asks.ts`), it can correct an answer it gave before. Refused, in words a model can
 * act on:
 *
 * - **An agent that never asked it in this conversation.** The word goes only where it was asked.
 * - **While the agent that asked is still waiting for this answer.** The answer itself carries it.
 * - **From an ask made by a turn an update woke.** Otherwise two agents can keep each other going: an update wakes the
 *   asking agent, which asks again, whose answer sends an update, without a person anywhere in it.
 * - **Past `MAX_UPDATES` in one turn.** A word later is a correction or news, not a running commentary.
 */

import { clipTrimmed, newId, sessionIdFor, type Tool } from "@nouride/shared";
import { SAY_NOTHING } from "@/commons/silence.ts";
import type { PeerTurnRequest } from "@/modules/tools/builtins/ask-agent.ts";
import type { TurnContext } from "./turn-context.ts";
import { keepAgentWords } from "./archive-said.ts";
import { turnSource } from "@/modules/memory/index.ts";


/** The cause of the asking agent's turn an update wakes: what the next ask from that turn is refused an update for. */
export const ASK_UPDATE = "ask update";

/** Updates one asked turn may send. A design value: a correction and a piece of news, and one to spare. */
const MAX_UPDATES = 3;

/** An update's words at most: a correction says what changed, the rest goes in the answer. */
const MAX_UPDATE_CHARS = 2000;

/** What the asking agent is woken with: who sends it, about what, and the words. */
export interface AskUpdate {
  /** The agent woken: the one that asked. */
  to: string;
  /** The asked agent sending it. */
  from: string;
  gatewayId: string;
  chatId: string;
  /** What it was asked, for the asking agent to know which ask this is about. */
  task: string;
  text: string;
  /** The asked agent's record of it, which the chat draws on the turn it wakes (`ask-answers.store.ts`). */
  update: string;
}

/** The tool's own words to the model: the rule, asserted by a test. */
export const TELL_ASKER_RULE =
  "Send a word to the agent that asked you, before your answer: a correction of something you told it, now or in an " +
  "earlier ask in this conversation, or news it should have now. It reaches that agent in the conversation it asked you " +
  "from, and that agent tells the person if it matters to them. Only for what cannot wait for your answer: your answer " +
  "at the end still says everything.";

/**
 * What the brief of an asked turn says of the tool. A coding CLI reads an MCP tool's description only once it looks the
 * tool up, and a model's request carries it: said in the brief, both know the road is there before the answer is.
 */
export const tellAskerSaid = (from: string): string =>
  `A word for ${from} that cannot wait for your answer (a correction of something you told it, or news it should have now) goes with \`tell_asker\`.`;

/** The tool, lent to one asked turn: `moved` says whether it works in the background now, past the asking turn. */
export function tellAskerTool(ctx: TurnContext, request: PeerTurnRequest, turn: { sessionId: string; moved: () => boolean }): Tool {
  let sent = 0;
  return {
    requiresApproval: false,
    definition: {
      name: "tell_asker",
      description: TELL_ASKER_RULE,
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "The update, in English: what changed or what is new, and what it means for the answer." },
          to: { type: "string", description: `The agent to tell. Default: ${request.from}, who asked you now. Another only if it asked you earlier in this conversation.` },
        },
        required: ["text"],
      },
    },
    async execute(args) {
      const to = typeof args.to === "string" && args.to.trim() ? args.to.trim() : request.from;
      const text = typeof args.text === "string" ? args.text.trim() : "";
      // What that agent asked, which is not what this turn was asked where it is an earlier one's: told its update was about
      // another agent's ask, it passed the news on under the wrong one, or found nothing of its own in it.
      const task = to === request.from ? request.task : askedBefore(ctx, request, to);
      if (task === undefined) return { content: `${to} never asked you anything in this conversation: an update goes only to an agent that asked you here. Put it in your answer to ${request.from}.`, isError: true };
      const refused = refusal(ctx, request, { to, text, sent, moved: turn.moved() });
      if (refused) return { content: refused, isError: true };
      sent += 1;
      const update = keep(ctx, request, { to, text, task, sessionId: turn.sessionId });
      ctx.askUpdate?.({ to, from: request.to, gatewayId: request.ctx.gatewayId, chatId: request.ctx.chatId, task, text, update });
      return {
        content: `Sent to ${to}, in the conversation it asked you from. It passes it on to the person if it matters to them. Go on with the work: your answer at the end still says everything, this included.`,
        isError: false,
        metadata: { to, update },
      };
    },
  };
}

/** Why it cannot be sent to an agent that did ask, or null when it can. */
function refusal(ctx: TurnContext, request: PeerTurnRequest, call: { to: string; text: string; sent: number; moved: boolean }): string | null {
  if (!call.text) return "Say what the update is, in `text`.";
  if (call.text.length > MAX_UPDATE_CHARS) return `That update is ${call.text.length} characters; the most is ${MAX_UPDATE_CHARS}. Say what changed, and leave the rest for your answer.`;
  if (wokenByUpdate(ctx, request)) {
    return `${request.from} asked you from a turn an update woke, so an update now would wake it again for nothing a person said. Put it in your answer.`;
  }
  if (call.to === request.from && !call.moved) return `${request.from} is waiting for your answer now: put this in your answer instead.`;
  if (call.sent >= MAX_UPDATES) return `You sent ${MAX_UPDATES} updates in this turn already, the most one turn sends. Put the rest in your answer.`;
  return null;
}

/** What `agent` asked this one last in this conversation, or undefined where it never asked it anything here. */
function askedBefore(ctx: TurnContext, request: PeerTurnRequest, agent: string): string | undefined {
  const asking = sessionIdFor({ agentId: agent, gatewayId: request.ctx.gatewayId, chatId: request.ctx.chatId });
  return ctx.deps.turns?.earlierAsks(asking, request.to, 1)[0]?.task;
}

/** Whether the turn that asked was woken by an update: the guard against two agents keeping each other going. */
function wokenByUpdate(ctx: TurnContext, request: PeerTurnRequest): boolean {
  const asking = request.ctx.turnId ? ctx.deps.turns?.get(request.ctx.turnId) : null;
  return asking?.cause?.via === ASK_UPDATE;
}

/** The update as the asked agent's own record, kept for the chat's answer line to draw (`ask-answers.store.ts`). */
function keep(ctx: TurnContext, request: PeerTurnRequest, update: { to: string; text: string; task: string; sessionId: string }): string {
  // Named before it is kept: the turn it wakes carries the same name, which is how the chat finds it there.
  const name = newId("update");
  const turns = ctx.deps.turns;
  if (!turns) return name;
  const id = turns.begin({ sessionId: update.sessionId, agentId: request.to, gatewayId: request.ctx.gatewayId, chatId: request.ctx.chatId, prompt: update.task, cause: { via: "ask_agent", update: name } });
  turns.finish(id, { status: "done", reply: update.text });
  // Said in the chat it was asked from, as its answer is: memory's archive keeps it there.
  keepAgentWords(ctx.deps, request.ctx, request.to, `Update for ${update.to}: ${update.text}`, turnSource(id, "ask"), Date.now(), update.to);
  return name;
}

/** What the asking agent is woken with: the words that carry the two rules, a word on and a quiet end, asserted by a test. */
export function askUpdateMessage(update: AskUpdate): string {
  return [
    "[System event: not a message from a person. Nobody is waiting on a reply.]",
    `@${update.to}`,
    `An update from ${update.from}, about what you asked it: "${clipTrimmed(update.task.split("\n", 1)[0] ?? "", 160)}"`,
    "",
    `${update.from}'s words:`,
    update.text,
    "",
    `If it changes what the person was told, or is news they are waiting for, tell them now in a line or two, in their ` +
      `language: that it is from ${update.from}, and what changed. If there is nothing in it for the person, ${SAY_NOTHING}. ` +
      `Do not ask ${update.from} anything about it: its answer still comes when it finishes.`,
  ].join("\n");
}
