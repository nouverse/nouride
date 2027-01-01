/**
 * The pipeline's half of `send`: which chats an agent can reach, putting a message into one, and recording
 * what the daemon said in a chat without a turn there — a sent message, or a scheduled job's delivered output.
 *
 * ## Reachable
 *
 * Through a connection that is the agent's: one it owns (`[gateways.*] agent`), or one without an owner where it already
 * has a conversation. The chats are its conversations on those (never a cron run's, never a mission's own, which is the
 * agent's work log and nobody's chat: thirteen of the twenty lines one agent was given were its ended missions, each
 * "the web one-to-one with msn_…"), and on a connection it owns, the
 * one-to-one chat with each person in `[[people]]` who has an account on that platform — the account is the chat's
 * address there. A connection another agent owns is out, whatever conversations this agent has through it.
 *
 * ## Recorded
 *
 * Into this agent's conversation in that chat, after it landed: a `[system]` line saying where it came from, then the
 * message as the agent's own. A pair rather than the reply alone, so the history still alternates and starts with a
 * user message — a provider refuses one that opens with the assistant — and so the next turn there knows why it said
 * something nobody in that chat asked for. The line carries no timestamp: the overheard block counts from when the
 * agent was last spoken to (`lastAddressedAt`), and a note is not someone speaking.
 *
 * A file the message carried (`send`'s `path`, `paths`) is named in that line, and a copy of it is kept with
 * that chat's files: the agent there knows what was sent, and can open it.
 *
 * A turn of this agent running in that chat would save its own copy of the history over the append, so the append
 * waits for it to end (`waitUntilFree`), and is written in the same step as the read, with nothing awaited between.
 */

import { estimateMessagesTokens } from "@nouride/llm";
import { contained, createLogger, isAppChat, SENT_MESSAGE, sessionId, type Attachment, type ChatMessage, type ChatType, type GatewayName, type ToolContext } from "@nouride/shared";
import { capStoredTurns } from "@/modules/llm/context.ts";
import { cronJobOfChat } from "@/modules/cron/session.ts";
import { isMissionChat } from "@/modules/missions/gateway.ts";
import { idsOf } from "@/modules/people/match.ts";
import { roomName } from "@/modules/rooms/room-names.store.ts";
import type { ReachableChat, SendTargets } from "@/modules/tools/builtins/send-message.ts";
import { SYSTEM_SENDER, type PipelineDeps } from "./deps.ts";
import type { TurnContext } from "./turn-context.ts";
import type { ChatTypes } from "./chat-types.ts";
import { chatKind, peopleIn, personFor, SESSIONS_READ, type RoomSources } from "./known-rooms.ts";import { keepAgentWords } from "./archive-said.ts";
import { sentSource } from "@/modules/memory/index.ts";
import { partlyArrived, stillOnItsWay } from "@/modules/tools/builtins/attach.ts";
import { keepSentCopy, wireFiles, type SendAttachmentResult, type SentCopy } from "./sent-files.ts";
import { TurnRecorder } from "@/modules/turns/recorder.ts";


const log = createLogger("pipeline.send-message");

/** The chats `agentId` may send into, and the connections it may not use — `send`'s `targets`. */
export function sendTargets(deps: RoomSources, agentId: string, chatTypes?: Pick<ChatTypes, "of">): SendTargets {
  const othersGateways = deps.config.gateways.filter((gateway) => gateway.agent && gateway.agent !== agentId).map((gateway) => gateway.id);
  const usable = (gatewayId: string) => deps.gateways.has(gatewayId) && !othersGateways.includes(gatewayId);

  const chats = new Map<string, ReachableChat>();
  const add = (gatewayId: string, chatId: string, lastActive: number) => {
    const address = `${gatewayId}:${chatId}`;
    if (chats.has(address)) return;
    const gateway = deps.gateways.get(gatewayId)!;
    const platform = gateway.platform;
    const otherId = gateway.otherChatId?.(chatId);
    // A room's log is written only in a group; what a platform said of the chat this process, where the log is empty.
    const kind = chatKind(deps, gatewayId, chatId, chatTypes);
    // Its one name (`roomName`): a dashboard room's title, the operator's rename, the platform's — never a memory file's.
    const title = kind === "group" ? roomName(deps, { gatewayId, platform, chatId }) : undefined;
    chats.set(address, { gatewayId, chatId, ...(otherId ? { otherId } : {}), platform, kind, ...(title ? { title } : {}), people: peopleIn(deps, gatewayId, chatId, kind), lastActive });
  };

  for (const session of deps.sessions.list({ agentId, limit: SESSIONS_READ })) {
    if (session.sessionType !== "main" || cronJobOfChat(session.chatId) !== null || isMissionChat(session) || isAppChat(session) || !usable(session.gatewayId)) continue;
    add(session.gatewayId, session.chatId, session.updatedAt);
  }
  // A person's one-to-one on a connection this agent owns — reachable before it ever talked there.
  for (const gateway of deps.config.gateways) {
    if (gateway.agent !== agentId || !usable(gateway.id)) continue;
    for (const person of deps.config.people) {
      for (const id of idsOf(person)) {
        if (id.startsWith(`${gateway.platform}:`)) add(gateway.id, id.slice(gateway.platform.length + 1), 0);
      }
    }
  }
  return { chats: [...chats.values()].sort((a, b) => b.lastActive - a.lastActive), othersGateways };
}

/**
 * Every chat some agent can send into, most recently active first — what the Schedule and Webhooks forms offer as where
 * a job's results go (0.8.0). Those offered bare chat ids, and nobody could tell `5550001111` from `-1005550002`; this
 * says which is a one-to-one and with whom, and which a group and its name, as `send` already knew.
 */
export function reachableChats(deps: RoomSources & Pick<PipelineDeps, "registry">, chatTypes?: Pick<ChatTypes, "of">): ReachableChat[] {
  const chats = new Map<string, ReachableChat>();
  for (const agent of deps.registry.all()) {
    for (const chat of sendTargets(deps, agent.config.id, chatTypes).chats) {
      const address = `${chat.gatewayId}:${chat.chatId}`;
      const known = chats.get(address);
      if (!known || chat.lastActive > known.lastActive) chats.set(address, chat);
    }
  }
  return [...chats.values()].sort((a, b) => b.lastActive - a.lastActive);
}

/** Where a message was sent from, for the line in front of it: "your telegram one-to-one with Sam". */
function origin(deps: PipelineDeps, ctx: ToolContext): string {
  const platform = ctx.gateway;
  const who = personFor(deps.config.people, ctx.gatewayId, ctx.senderId)?.name;
  return ctx.chatType === "dm"
    ? `your ${platform} one-to-one${who ? ` with ${who}` : ""}`
    : `a ${platform} group${who ? `, asked there by ${who}` : ""}`;
}

/**
 * Append what was said in a chat without a turn there to `agentId`'s conversation in it — now, or once its turn there
 * ends. Never throws: the message is out already, and a record that failed is a log line, not a failed send.
 */
export function recordSaid(turns: TurnContext, input: { agentId: string; gatewayId: string; chatId: string; text: string; note: string }): void {
  const key = { agentId: input.agentId, gatewayId: input.gatewayId, chatId: input.chatId };
  const write = contained(log, "could not record a message sent into a chat", () =>
    turns.atomically(() => {
      const note: ChatMessage = { role: "user", content: `[system] ${input.note}` };
      const said: ChatMessage = { role: "assistant", content: input.text, timestamp: Date.now() };
      const messages = capStoredTurns([...turns.deps.sessions.load(key).messages, note, said], turns.deps.config.security.maxConversationTurns);
      turns.deps.sessions.save(key, messages, estimateMessagesTokens(messages));
    }),
  );
  if (!turns.isBusy(input.agentId, input.chatId, input.gatewayId)) write();
  else void turns.waitUntilFree(input.agentId, input.chatId, input.gatewayId).then(write);
}

/**
 * A line from the daemon into the chat a tool call came from (0.8.8): what the person there is told of a change the agent
 * made to itself — `agent_configure` moving its coding CLI to another model, whose account's limits other agents share.
 * Not put into the conversation: the call's result, which is, says the same to the agent.
 */
export async function tellChat(turns: TurnContext, ctx: ToolContext, text: string): Promise<boolean> {
  const gateway = turns.deps.gateways.get(ctx.gatewayId);
  if (!gateway) return false;
  const envelope = { id: `told:${ctx.callId ?? Date.now()}`, timestamp: Date.now(), gateway: gateway.platform as GatewayName, gatewayId: ctx.gatewayId, chatId: ctx.chatId, chatType: ctx.chatType, senderId: SYSTEM_SENDER, senderName: "", text: "", raw: {} };
  return Boolean(await turns.voice.reply(envelope, text, ctx.agentId));
}

/**
 * A line the daemon says in a chat for an agent, outside any turn, and keeps in the agent's conversation there (0.8.23):
 * an admin's answer about a document the agent kept waiting for one. Without it the document was found once approved,
 * and the agent still said in that chat that it waited (0.8.20's full check).
 */
export async function sayInChat(turns: TurnContext, chat: { agentId: string; gatewayId: string; chatId: string; chatType: ChatType }, text: string, note: string): Promise<boolean> {
  const gateway = turns.deps.gateways.get(chat.gatewayId);
  if (!gateway) return false;
  const envelope = { id: `said:${Date.now()}`, timestamp: Date.now(), gateway: gateway.platform as GatewayName, gatewayId: chat.gatewayId, chatId: chat.chatId, chatType: chat.chatType, senderId: SYSTEM_SENDER, senderName: "", text: "", raw: {} };
  const keep = () => {
    keepAgentWords(turns.deps, chat, chat.agentId, text, sentSource(envelope.id));
    recordSaid(turns, { agentId: chat.agentId, gatewayId: chat.gatewayId, chatId: chat.chatId, text, note });
  };
  const went = await turns.voice.replyOrHold(envelope, text, chat.agentId, keep);
  if (went === "there") keep();
  return went !== "not";
}

/**
 * The longest text that rides on a file as its caption. Telegram and WhatsApp end a caption at 1,024 characters and a
 * longer one arrives cut: it goes as a message of its own, ahead of the file.
 */
const CAPTION_MAX = 1000;

/** What a connection that is down holds, as the agent is told it: not a failure to make up for by sending it once more. */
function waiting(platform: string, what: string): string {
  return `The connection to ${platform} is down just now: ${what} goes out when it is back. Do not send it again before asking whether it arrived.`;
}

/** How a send into another chat ended. `textArrived`: its words are there and its file is not; `partly`: some of its files are. */
export type Posted = { ok: true } | { ok: false; reason: string; textArrived?: true; partly?: true; underWay?: true };

/**
 * Files into a chat in the agent's own voice there, as its words go (`Voice.voiceFor`). Its own bot may not be in that
 * room, and nothing in config says which rooms a bot was invited to: refused there, they go through the chat's own
 * connection, which is the agent's to use too.
 */
async function wireInVoice(turns: TurnContext, agentId: string, chat: ReachableChat, files: readonly Attachment[], late: (landed: readonly Attachment[]) => void): Promise<SendAttachmentResult> {
  const own = turns.voice.voiceGatewayId(agentId, chat.gatewayId, chat.chatId);
  const sent = await wireFiles(turns.deps, { gatewayId: own, chatId: chat.chatId }, files, late);
  if (sent.refused === undefined || sent.underWay || own === chat.gatewayId) return sent;
  return await wireFiles(turns.deps, chat, files, late);
}

/**
 * The line in front of a sent message in the chat it went to. A file it carried is named with the ref
 * `attachment_read` opens it by there, and no path of this machine: asked about "the file you sent", the agent in that
 * chat knows which, and can open it.
 */
function sentNote(from: string, files: readonly Attachment[], kept: readonly (SentCopy | null)[]): string {
  const named = files.map((file, at) => `\`${file.filename ?? "file"}\`${kept[at]?.ref ? ` (ref \`${kept[at].ref}\`)` : ""}`);
  const carried = files.length === 0 ? "" : files.length === 1 ? `, with the file ${named[0]}` : `, with ${files.length} files: ${named.join(", ")}`;
  const opened = files.length === 0 ? "" : " `attachment_read` opens a file by its ref.";
  return `You sent the message below into this chat with send, from ${from}${carried}. It is part of this conversation now: anyone here may answer it.${opened}`;
}

/**
 * A message sent into a chat of the dashboard, kept as the agent's turn there. The dashboard draws a chat from its
 * turns, so for it sending is the turn's record (`Voice.reply`): without one the message was in the agent's
 * conversation and on nobody's screen, while the call said it was delivered. What the agent was told is the turn's
 * question, what it sent the reply, and its files the turn's, each from the copy that chat keeps. No turn of a model:
 * memory's cut reads it as a note, and keeps the words from the archive (`keepAgentWords`).
 */
function keepSentTurn(turns: TurnContext, ctx: ToolContext, chat: ReachableChat, said: { text: string; note: string }, files: readonly Attachment[], kept: readonly (SentCopy | null)[]): void {
  const record = TurnRecorder.begin(turns.deps.turns, {
    sessionId: sessionId(ctx.agentId, chat.gatewayId, chat.chatId),
    agentId: ctx.agentId,
    gatewayId: chat.gatewayId,
    chatId: chat.chatId,
    senderId: SYSTEM_SENDER,
    prompt: `[system] ${said.note}`,
    cause: { via: SENT_MESSAGE },
    attachments: files.map((file, at) => ({
      name: file.filename ?? "file",
      mimeType: file.mimeType,
      kind: file.type,
      ...(file.size === undefined ? {} : { bytes: file.size }),
      direction: "out" as const,
      ...(kept[at] ? { path: kept[at].path } : {}),
    })),
  });
  record?.finish({ status: "done", reply: said.text });
}

/**
 * `send`'s `post`: out through the agent's voice in that chat, then into its conversation there.
 *
 * A file goes with the words as its caption (the first file's, for several), in one message, so the two arrive as one
 * thing or not at all. A copy of each file is kept with that chat's files and listed there (`keepSentCopy`), and the
 * line in front of the words names it. What a connection that is down holds is kept there the same once it lands.
 */
export async function postMessage(turns: TurnContext, ctx: ToolContext, chat: ReachableChat, text: string, files: readonly Attachment[]): Promise<Posted> {
  const gateway = turns.deps.gateways.get(chat.gatewayId);
  if (!gateway) return { ok: false, reason: `${chat.gatewayId} is not connected` };
  // Again here, where the send is: whatever chose the chat, another agent's bot never speaks for this one.
  const owner = turns.deps.config.gateways.find((configured) => configured.id === chat.gatewayId)?.agent;
  if (owner && owner !== ctx.agentId) return { ok: false, reason: `${chat.gatewayId} is another agent's connection` };
  const id = `sent:${ctx.callId ?? Date.now()}`;
  const down = `${chat.platform} did not take it: the connection is down, or it cannot reach that chat`;
  const captioned = files.length > 0 && text.length <= CAPTION_MAX;
  /** Into that chat's conversation and memory's archive: what arrived there, with the files that did. */
  const record = (arrived: readonly Attachment[], kept: readonly (SentCopy | null)[]) => {
    // Said in that chat, so memory's archive keeps it there: it was in the agent's conversation alone, which `/new` clears.
    keepAgentWords(turns.deps, { gatewayId: chat.gatewayId, chatId: chat.chatId, chatType: chat.kind }, ctx.agentId, text, sentSource(id));
    const note = sentNote(origin(turns.deps, ctx), arrived, kept);
    recordSaid(turns, { agentId: ctx.agentId, gatewayId: chat.gatewayId, chatId: chat.chatId, text, note });
    if (chat.platform === "web") keepSentTurn(turns, ctx, chat, { text, note }, arrived, kept);
    log.info("sent a message into another chat", { agent_id: ctx.agentId, from: `${ctx.gatewayId}:${ctx.chatId}`, to: `${chat.gatewayId}:${chat.chatId}`, chars: text.length, files: arrived.length });
  };
  const to = { agentId: ctx.agentId, platform: chat.platform, gatewayId: chat.gatewayId, chatId: chat.chatId };
  const copies = (landed: readonly Attachment[]) => Promise.all(landed.map((file) => keepSentCopy(turns.deps, to, file)));
  const keep = async (landed: readonly Attachment[]) => record(landed, await copies(landed));
  if (!captioned) {
    const went = await turns.voice.replyOrHold(
      {
        id,
        timestamp: Date.now(),
        gateway: gateway.platform as GatewayName,
        gatewayId: chat.gatewayId,
        chatId: chat.chatId,
        chatType: chat.kind,
        // The daemon's, so nothing is quoted: the message it would quote was never in that chat.
        senderId: SYSTEM_SENDER,
        senderName: "",
        text: "",
        raw: {},
      },
      text,
      ctx.agentId,
      () => record([], []),
    );
    if (went === "not") return { ok: false, reason: down };
    if (went === "held") return { ok: false, underWay: true, reason: `${waiting(chat.platform, "the message")}${files.length ? ` Not sent at all: ${files.map((file) => `\`${file.filename ?? "file"}\``).join(", ")}.` : ""}` };
  }
  if (files.length === 0) {
    record([], []);
    return { ok: true };
  }
  // Held whole, the words land with them; where the words or the first of them are there already, only their copies are owed.
  const late = (landed: readonly Attachment[]) =>
    void (captioned && landed.length === files.length ? keep(landed) : copies(landed)).catch((err: unknown) => log.warn("could not keep files that landed later", { chat_id: chat.chatId, error: String(err) }));
  const sent = await wireInVoice(turns, ctx.agentId, chat, captioned ? files.map((file, at) => (at === 0 ? { ...file, caption: text } : file)) : files, late);
  if (!sent.delivered) {
    const refusal = sent.refused ? `${chat.platform} refused ${files.length === 1 ? "the file" : "the files"}: ${sent.refused}` : down;
    const held = waiting(chat.platform, captioned ? "the message, with what it carries," : "what it carries");
    const reason = sent.underWay ? stillOnItsWay(files, sent.refused ?? "") : sent.held ? held : refusal;
    const mayArrive = sent.underWay || sent.held ? { underWay: true as const } : {};
    if (captioned) return { ok: false, reason, ...mayArrive };
    // The words went ahead of the file and are there: recorded as said, and the call says which half arrived.
    record([], []);
    return { ok: false, reason, textArrived: true, ...mayArrive };
  }
  await keep(files.slice(0, files.length - (sent.missed?.files.length ?? 0)));
  return sent.missed ? { ok: false, partly: true, reason: partlyArrived(files, sent.missed) } : { ok: true };
}
