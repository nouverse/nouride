/**
 * Writing in the dashboard's chat: a message into a conversation with one agent, or into a room.
 *
 * A message may answer another one of the same conversation (`replyTo`). The page sends that one's id and no more: its
 * words and who wrote them are read here (`said-here.ts`) and put where a chat app's reply has them, so an agent reads
 * it as it reads one from a chat app, and in a room it reaches the agent it answers with no tag.
 */

import type { ChatSent, RoomPin } from "@nouride/wire";
import { clipTrimmed, sessionIdFor } from "@nouride/shared";
import type { Answered } from "@/modules/gateways/local.ts";
import type { Room } from "@/modules/rooms/rooms.store.ts";
import { personWhoOpened } from "@/modules/sessions/sessions.store.ts";
import type { Principal } from "@/modules/users/auth.ts";
import { conversationNamed } from "../conversation.ts";
import { wroteFrom } from "../job-rows.ts";
import { writtenFrom, writtenThere, type WrittenFrom } from "../page.ts";
import { jsonBody, parseAttachments } from "../payloads.ts";
import { CHAT_OFF } from "../plain.ts";
import { saidInChat, saidInRoom } from "../said-here.ts";
import { writerOf } from "../senders.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { refuseAttached } from "../uploads.ts";
import { mayOpen, readerOf } from "../whose.ts";
import { keepFirstChoice } from "./chat-choices.ts";

/** What a client sends. `sessionId` is what it has; everything else is optional. */
interface SendBody extends WrittenFrom {
  text?: string;
  /** The conversation to continue, as it appears in the URL. */
  sessionId?: string;
  /** Or the chat id inside one, for a client that has that instead. */
  chatId?: string;
  agent?: string;
  senderId?: string;
  senderName?: string;
  attachments?: unknown;
  /** The message this one answers, by its id in the conversation. */
  replyTo?: unknown;

  /** A model and an effort chosen on the page for this conversation, before its first message (`chat-choices.ts`). */
  model?: unknown;
  effort?: unknown;
}

const NOT_THERE = { error: "no such conversation", plain: "That conversation is not there any more." } as const;
const NO_ROOM = { error: "no such room", plain: "That room is not there any more." } as const;

/** What a message into a room is answered where no agent of it can take it: none awake, or none left in it. */
const ALL_ASLEEP = "Every agent in this room is asleep or turned off. Wake one on the Agents page, or send /wake here.";
const NOBODY_LEFT = "No agent is left in this room. Add one in the room's settings first.";

/** The same for one of another conversation as for one that is gone: which of the two it is would say that it exists. */
const NOT_SAID_HERE = { error: "no such message in this conversation", plain: "The message you are answering is not there any more. Take the reply off, then send." } as const;

/** As much of an answered message as its agent is handed: as long as a chat app lets a message be. */
const ANSWERED_CHARS = 4_000;

/** What a message answers, in the words the daemon has of it. Null where there is no such message. */
function answeredBy(deps: ControlDeps, said: RoomPin | null): Answered | null {
  if (!said) return null;
  const name = said.agentId ? (deps.registry.get(said.agentId)?.config.displayName ?? said.agentId) : said.name;
  return { id: said.id, text: clipTrimmed(said.text, ANSWERED_CHARS), ...(name ? { name } : {}), ...(said.agentId ? { agentId: said.agentId } : {}) };
}

export function registerChatSendRoute(control: ControlApp, deps: ControlDeps): void {
  /**
   * Start a turn. Do not wait for it.
   *
   * Answers with the conversation's id, which is the only thing the caller needs: everything else
   * about the turn is readable from `/sessions/:id/live` a moment later, by this client or any other.
   *
   * The checks that happen here are the ones a client cannot recover from on its own — no local
   * gateway, no such agent, an agent that is disabled or paused. Everything else is the pipeline's to
   * decide, and it decides asynchronously.
   */
  control.post("/chat/send", async (c) => {
    if (!deps.local) {
      return c.json({ error: "the local gateway is not enabled: set [control] chat = true", plain: CHAT_OFF }, 409);
    }
    if (!deps.turns) return c.json({ error: "turn records are not available" }, 501);

    const json = await jsonBody(c);
    if (!json) return c.json({ error: "body must be a JSON object" }, 400);
    const body = json as SendBody;

    const attachments = parseAttachments(body.attachments);
    if ((typeof body.text !== "string" || !body.text.trim()) && attachments.length === 0) {
      return c.json({ error: "`text` or `attachments` is required" }, 400);
    }

    const unattached = refuseAttached(deps.uploads, attachments);
    if (unattached) return c.json(unattached, 400);
    const { replyTo } = body;
    if (replyTo !== undefined && typeof replyTo !== "string") return c.json({ error: "`replyTo` must be the id of a message in this conversation" }, 400);

    /**
     * Which conversation this belongs to, resolved from the id the client already has.
     *
     * The client holds a *session* id — it is in the URL — and not the chat id inside it. Making it
     * parse one out of the other would put the id format in two places, and it is the kind of format
     * that changes. So the session is looked up here and its chat id used — through its running turn
     * while the first one has not ended, which is when the row is written (`conversationNamed`).
     */
    const asked = body.sessionId?.trim();
    const existing = asked ? conversationNamed(deps, asked) : body.chatId?.trim() ? deps.sessions?.find(body.chatId.trim()) : null;
    // Never into a conversation the sender may not open: another person's chat is not there to send into.
    const reader = readerOf(c.get("principal"), deps.ctx.config.people);
    if (existing && !mayOpen(deps, reader, existing)) return c.json(NOT_THERE, 404);

    /**
     * A room, or a one-to-one chat with one agent — decided by whether the chat has a membership
     * list, not by a flag the client sends.
     *
     * Derived rather than declared because the two must never disagree: the router reads the
     * membership list to decide who may answer here, so a client that said "this is a DM" about a
     * chat with three members would be sending into a conversation the daemon routes as a room.
     *
     * The whole DM path below is untouched. That is deliberate and not laziness — in a one-to-one
     * chat a tag reaches nobody, because each bot has its own private conversation with the person,
     * and the handover goes over `ask_agent` instead so the agent being spoken to stays the only
     * voice. Making a DM "a room of one" would turn that back on, and `voice.ts` records what it
     * cost: a second agent answering under the first one's name, with its progress lines and its
     * approval prompts arriving in a conversation the person opened with somebody else.
     */
    const roomChatId = existing?.chatId ?? body.chatId?.trim() ?? "";
    const room =
      roomChatId && deps.rooms ? deps.rooms.get(deps.local.id, roomChatId) : null;

    if (room && !mayOpen(deps, reader, { gatewayId: deps.local.id, chatId: room.chatId })) return c.json(NOT_THERE, 404);
    if (room) {
      const sent = sendToRoom(deps, {
        room,
        ...(body.text ? { text: body.text } : {}),
        attachments: body.attachments,
        replyTo,
        principal: c.get("principal"),
      });
      return c.json(sent.body, sent.status);
    }
    // A chat id with no agent named is one there already is. A room deleted while it was written in is none: its message
    // began a private chat with the orchestrator under the room's id, out of sight of the page it was sent from.
    if (!existing && !body.agent && roomChatId) return c.json(NO_ROOM, 404);

    // Named by the client, the conversation's own agent, or the orchestrator — in that order. A
    // client that names a different agent for an existing chat gets that agent's own conversation in
    // it, which is what the session key already means.
    const agentId = (body.agent ?? existing?.agentId ?? deps.ctx.config.daemon.orchestrator ?? "").trim();
    const agent = agentId ? deps.registry.get(agentId) : undefined;
    if (!agent) {
      const known = deps.registry.enabled().map((a) => a.config.id);
      return c.json(
        {
          error: agentId
            ? `there is no agent called "${agentId}". Available: ${known.join(", ") || "none"}`
            : "name an agent: this daemon has no default",
          plain: agentId ? `There is no agent called "${agentId}". Pick another one.` : "Pick an agent to talk to first.",
        },
        404,
      );
    }
    if (!agent.config.enabled) return c.json({ error: `${agent.config.id} is disabled` }, 409);
    // Refused up front, and this is the one refusal worth being synchronous about: a paused agent
    // produces no turn at all, so a client that got a 200 here would wait for a record that is never
    // written and eventually decide the daemon is broken. Except a command it still answers — `/start`
    // above all, which the composer offers like any other: refused here, a person who typed `/stop` in
    // this chat could not type `/start` after it. It is answered, and the answer written down as a
    // turn's record, as on any platform.
    if (deps.registry.isPaused(agent.config.id) && !deps.pipeline.answersWhilePaused(typeof body.text === "string" ? body.text : "")) {
      return c.json({ error: `${agent.config.id} is asleep. Wake it from Agents, or send /wake`, plain: `${agent.config.displayName} is asleep. Wake it on the Agents page, or send /wake in its chat.` }, 409);
    }

    const chatId = existing?.chatId ?? body.chatId?.trim() ?? `web-${Date.now()}`;
    const key = { agentId: agent.config.id, chatId, gatewayId: deps.local.id };
    const sessionId = sessionIdFor(key);

    /**
     * A conversation that happened somewhere else is readable here, not writable.
     *
     * The history list spans every gateway — that is what makes the dashboard a monitor — and typing
     * into a Discord conversation used to silently start a *different*, local one with the same chat
     * id: two transcripts, one name, and the agent answering into the wrong one. This daemon cannot
     * post as the person on Discord, so the honest answer is to say so.
     */
    if (existing && existing.gatewayId !== deps.local.id) {
      return c.json(
        {
          error: `this conversation belongs to ${existing.gatewayId}: you can read it here, but replies have to be sent from there`,
        },
        409,
      );
    }

    const sender = writerOf(c.get("principal"), body);
    if ("error" in sender) return c.json(sender, 400);
    const answers = replyTo === undefined ? undefined : answeredBy(deps, saidInChat(deps, sessionId, replyTo));
    if (answers === null) return c.json(NOT_SAID_HERE, 404);

    // A model and an effort picked on the page before the conversation had a message come with its first one.
    const refused = keepFirstChoice(deps, agent, chatId, body);
    if (refused) return c.json(refused, 400);
    // A new conversation is its sender's from here, before its message is a turn: the id answered below names it.
    if (!existing) deps.sessions?.keepOpened(key, personWhoOpened({ gatewayId: deps.local.id, ...sender }));

    const from = writtenThere(deps, c.get("principal"), writtenFrom(body, (kind) => deps.pipeline.liveEdits?.()?.knows(kind) === true));
    const { messageId, text: kept } = deps.local.dispatch({
      ...(body.text ? { text: body.text } : {}),
      chatId,
      agent: agent.config.id,
      ...sender,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(answers ? { answers } : {}),
      ...from,
    });
    wroteFrom(deps, reader, agent.config.id, from.page?.path);
    deps.uploads?.markSent(attachments);

    deps.audit.record({
      action: "chat_sent",
      actor: c.get("principal").actor,
      agentId: agent.config.id,
      chatId,
      details: { session: sessionId, message: messageId },
    });

    // `text`: the words as kept, a credential in them a handle, for the sender's own bubble (`gateways/local.ts`).
    return c.json({ sessionId, chatId, messageId, agentId: agent.config.id, text: kept } satisfies ChatSent);
  });
}

/**
 * Send into a room, where nobody is pinned and the tag decides.
 *
 * The DM path resolves exactly one agent and hands `agent:` to the gateway, which becomes a mention
 * the message's own text cannot override — right for a conversation with one agent in it, and wrong
 * here: in a room the person chooses who they are talking to by tagging them, and the router already
 * knows how to read that (`findMentioned` matches an id or a display name, a leading `nero:` or an
 * `@nero` anywhere in the text).
 *
 * So this dispatches the message as written, with `chatType: "group"`, and lets routing do its job.
 * Everything that makes a room a room follows from that flag: the mention gate, the room's shared
 * history, and the handover between agents.
 *
 * ## Several agents in one message
 *
 * Nothing special happens here, and that is the point. The route dispatches one message; the pipeline
 * decides who it addressed and runs each of them — see `addressees` (`pipeline/addressees.ts`).
 *
 * It was briefly done in this route, in both available shapes, and both are wrong. Dispatching once
 * per member with fresh message ids makes `GroupContext.record` store the person's message once per
 * member, because its dedupe is by message id, so the room's own history repeats it. Dispatching with
 * one shared id makes the queue drop every copy but the first, because that is precisely its dedupe
 * key. A message has to stay one message through observation and the queue and only then fan out,
 * which puts the fan-out inside the pipeline rather than out here.
 */
function sendToRoom(
  deps: ControlDeps,
  input: {
    room: Room;
    text?: string;
    attachments?: unknown;
    replyTo: string | undefined;
    /** Taken from the login by the caller, so a room send cannot introduce itself as somebody else. */
    principal: Principal;
  },
): { status: 200 | 400 | 404 | 409; body: Record<string, unknown> } {
  const fail = (status: 400 | 409, error: string) => ({ status, body: { error } }) as const;
  if (!deps.local) return { status: 409, body: { error: "the local gateway is not enabled", plain: CHAT_OFF } };

  const attachments = parseAttachments(input.attachments);
  const text = input.text?.trim() ?? "";
  if (!text && attachments.length === 0) return fail(400, "`text` or `attachments` is required");

  // Asleep, an agent still answers `/start` and `/wake`: a room put to sleep with `/stop` is woken where it was.
  const live = input.room.members.filter((member) => {
    const agent = deps.registry.get(member.agentId);
    return agent?.config.enabled && (!deps.registry.isPaused(member.agentId) || deps.pipeline.answersWhilePaused(text));
  });
  if (live.length === 0) return { status: 409, body: { error: "no agent in this room can answer: every member is disabled or paused", plain: input.room.members.length === 0 ? NOBODY_LEFT : ALL_ASLEEP } };
  const answers = input.replyTo === undefined ? undefined : answeredBy(deps, saidInRoom(deps, input.room, input.replyTo));
  if (answers === null) return { status: 404, body: NOT_SAID_HERE };

  const account = input.principal.user;
  const sender = account
    ? {
        senderId: account.id,
        senderName: account.displayName.trim() || account.username.trim(),
        senderVerified: true,
      }
    : {};

  const { messageId, text: kept } = deps.local.dispatch({
    ...(text ? { text } : {}),
    chatId: input.room.chatId,
    // The flag the whole room behaviour hangs off. Without it this is a DM with several agents in
    // it, which is the arrangement `busConventionLines` exists to describe and refuse.
    chatType: "group",
    ...sender,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(answers ? { answers } : {}),
  });
  deps.uploads?.markSent(attachments);

  deps.audit.record({
    action: "chat_sent",
    actor: input.principal.actor,
    chatId: input.room.chatId,
    details: { room: true, members: live.map((member) => member.agentId), message: messageId },
  });

  return { status: 200, body: { chatId: input.room.chatId, messageId, text: kept, room: true } };
}
