/**
 * What a turn asks its model: the tools it holds, the question it composes — the words, the files that came with
 * them, what the room said meanwhile — and the request that carries both with everything the prompt is built from.
 * Phases of `TurnRunner.runTurn` (`turn.ts`), in the order it runs them.
 */

import { shownNote } from "./active-artifact.ts";
import { statFile } from "@nouride/runtime";
import { isOpenAgent, newId, turnTierModel, type ChatMessage, type LLMProvider } from "@nouride/shared";
import type { ModelOverrides } from "@/modules/hooks/registry.ts";
import type { TurnRequest, Unattended } from "@/modules/llm/executor/types.ts";
import type { Recall } from "@/modules/memory/index.ts";
import { notesOf } from "@/modules/notes/tail.ts";
import { speakerName } from "@/modules/people/match.ts";
import { FORWARDED } from "@/modules/sessions/group-context.ts";
import { fallbacksFor } from "@/modules/llm/fallbacks.ts";
import { resolveToolset } from "@/modules/tools/registry.ts";
import { isSystemEvent, peerSender } from "./deps.ts";
import { editedQuestionNote, isEdit } from "./edit-rules.ts";
import { arrivingQuestion, composeContent, composeQuestion, folderNote, handleTools, outsideOf, pageNotes, secretsNote, threadOpenerNote, turnReminders } from "./messages.ts";
import { missionQuestions } from "./mission-questions.ts";
import { openMission } from "./open-mission.ts";
import { OWN_WORDS } from "./own-words-wake.ts";
import { scheduledInChat } from "./job-turns.ts";
import type { AttachmentIntake } from "./attachments.ts";
import type { RoomMemory } from "./room-memory.ts";
import { senderFields } from "./sender-fields.ts";
import { SILENT, type TurnContext } from "./turn-context.ts";
import { withQuotedContext } from "./quoted.ts";
import type { TurnState } from "./turn-state.ts";
import { doneNotes, doneSources, heldIn } from "./work-done.ts";
import { sourcesFrom, workNotes } from "./work-now.ts";
import { providerOf } from "@/modules/llm/providers.ts";
import { effortOfTier } from "./tier-effort.ts";

/**
 * What the turn holds to answer with: its provider, its tools, and the model it names where that is not the agent's
 * own: the conversation's `/model` when it has one, else the model of the tier a shaped turn works on.
 */
export interface TurnKit {
  provider: LLMProvider;
  toolset: ReturnType<typeof resolveToolset>;
  override: string | undefined;
}

/** The provider, the toolset and the model — read when the turn starts its work, so a `/model` sent before counts. */
export function equip(ctx: TurnContext, turn: TurnState, modelOverrides: Pick<ModelOverrides, "get">): TurnKit {
  const { agent, shape } = turn;
  const provider = providerOf(ctx.deps.providers, agent);
  // `mission` as this turn holds it: `start` in a chat, the mission's own actions in a mission's turn (0.8.0).
  const missionTool = shape ? ctx.deps.missionTools?.inside : ctx.deps.missionTools?.chat;
  // `schedule` in a chat's turn only: a mission's conversation is read by nobody, and its card would go nowhere.
  const scheduleTool = shape ? undefined : ctx.deps.scheduleTool;
  const workTool = ctx.deps.missionTools?.work;
  const toolset = resolveToolset(agent, ctx.tools, ctx.deps.config.security, { ...ctx.toolsetDeps(), ...(missionTool ? { missionTool, ...(shape ? { ownMission: true } : {}) } : {}), ...(workTool ? { workTool } : {}), ...(scheduleTool ? { scheduleTool } : {}), ...(shape?.helperWorktrees ? { helperWorktrees: true } : {}) });
  // A shaped turn works on its tier (a mission's on the agent's stronger model), read from the agent as it is loaded
  // now: a stronger model set while a mission runs is its next turn's. A model chosen for the conversation comes first.
  const override = modelOverrides.get(turn.session.id) ?? (shape ? turnTierModel(agent.config, ctx.deps.config.llm.defaults, shape.tier).asked : undefined);
  return { provider, toolset, override };
}

/**
 * The question, composed and kept: the journal opened with the words alone, the files downloaded, what the room said
 * since this agent was last spoken to, and the message the model is asked — on the state as soon as it exists, so the
 * failure path can save it.
 */
export async function compose(
  ctx: TurnContext,
  turn: TurnState,
  with_: {
    rooms: Pick<RoomMemory, "filesBefore" | "overheardBefore" | "eventsBefore" | "missionNoticesBefore">;
    attachments: Pick<AttachmentIntake, "store" | "pictures" | "quotedFiles">;
  },
  kit: Pick<TurnKit, "toolset" | "override">,
): Promise<{ asked: ChatMessage; workspace: ReturnType<TurnContext["workspaceFor"]> }> {
  const { override } = kit;
  const { agent, envelope, session, history, record } = turn;
  // With what it answers over it: here, for the model, and never in the record of what was asked (`quoted.ts`).
  const text = withQuotedContext(envelope, turn.text);
  const { rooms, attachments } = with_;
  /**
   * The turn's journal — `modules/turns/journal.store.ts` — opened before anything slow.
   *
   * With the words alone, because the files that came with them download first, up to thirty seconds a file. A
   * crash in that window used to leave a record and no journal: at the next boot the person was told the turn
   * was gone, and it was taken up again in the same breath. Opened here, it is closed like any turn a crash cut
   * off, and the composed question takes this one's place once it exists. From here nothing the turn does is lost
   * to a crash: the executor commits every message as it happens, and however the turn ends, what it did is
   * folded into the conversation.
   */
  const head = { agentId: agent.config.id, gatewayId: envelope.gatewayId, chatId: envelope.chatId, kind: "chat" as const, startedAt: Date.now() };
  turn.journal = ctx.deps.journal?.open(record?.id ?? newId("turn"), head, { role: "user", content: arrivingQuestion(text, envelope.attachments), timestamp: envelope.timestamp });

  // Show typing indicator immediately while downloading attachments and analyzing images
  if (ctx.deps.config.llm.streaming.typingIndicator) void turn.voiceGateway?.setTyping(envelope.chatId);

  // Downloaded before the turn starts, so the agent can open the file within the same reply
  // rather than telling the user to send it again. A failure here is a note in the prompt, never
  // an aborted turn: a message whose image did not download still has its text.
  // The model this turn will actually run on — a `/model` override hears or not on its own terms.
  const target = { agentId: agent.config.id, profile: agent.config.llm.provider, model: override ?? agent.config.llm.model };
  const intake = await attachments.store(agent.config.id, envelope, target);
  /**
   * Plus the pictures that reached this conversation without being attached to this message.
   *
   * Two ways that happens and both were losing them. A reply brings the quoted *text* and nothing
   * else, so the image somebody was pointing at never arrived. And a picture posted while nobody
   * was talking to this agent was replayed as a line of chatter with its file left behind — the
   * shape of "here is a screenshot" followed by "@agent look at this" in the next message.
   *
   * Both are the same fix and both are bounded: the quoted message, and the window
   * `overheardBefore` already replays. Empty for an ordinary turn.
   */
  const carried = await attachments.pictures(agent.config.id, envelope, [
    ...(await attachments.quotedFiles(envelope)),
    ...rooms.filesBefore(envelope, history, session.startedAt),
  ]);
  // Said of those a request takes: one heavier is a line in its place, which says how to look at it (`llm/images.ts`).
  const seen = carried.filter((part) => (statFile(part.localPath)?.size ?? 0) <= ctx.deps.config.media.maxImageBytes).length;
  const attachmentNotice = seen > 0
    ? `${intake.notice}\n[${seen} image(s) from earlier in this conversation are in` +
      ` your context as pictures: the message you are replying to, or what was posted here` +
      ` while nobody was talking to you. Read what you need from them.]`.trim()
    : intake.notice;
  /**
   * The record points at the durable copies, not the browser upload.
   *
   * `TurnRecorder.begin` wrote the upload paths, which live in `data/uploads` for a day. These are
   * the files in the agent's own attachment directory, which is what the retention sweep governs
   * and what the dashboard can still serve a week later.
   */
  if (intake.stored.length > 0) {
    record?.attachments(
      intake.stored.map((stored) => ({
        name: stored.filename ?? "file",
        mimeType: stored.mimeType,
        kind: stored.type,
        ...(stored.size === undefined ? {} : { bytes: stored.size }),
        direction: "in" as const,
        path: stored.localPath,
      })),
    );
  }

  /**
   * What the room said since this agent was last spoken to.
   *
   * Composed into the user message and *stored with it*, which is what keeps this from repeating
   * itself: the block is replayed once, becomes part of the conversation like anything else, and
   * the next turn's window starts after the message that carried it. So the history grows by the
   * chatter that actually happened and never by the same line twice.
   */
  const overheard = rooms.overheardBefore(agent, envelope, history, session.startedAt);
  // The same window, read from the events table. Stored with the message for the same reason, so
  // an event reaches this agent once and then belongs to its conversation.
  const events = rooms.eventsBefore(agent, envelope, history, session.startedAt);
  // And what its own missions told this chat in that window, under its name: read by the person, and by it only here.
  const told = rooms.missionNoticesBefore(agent, envelope, history, session.startedAt);
  // Who wrote, by `[[people]]` name; for an agent open to everyone by what the chat app calls them (`room-memory.ts`).
  const people = isOpenAgent(agent) ? [] : ctx.deps.config.people;
  const question = composeQuestion({
    text,
    overheard,
    // The answers it took first: they came before the person's message, and the room's blocks are read after them.
    events: [turn.answersIn, events, told].filter(Boolean).join("\n\n"),
    hasAttachments: Boolean(attachmentNotice),
    // A message its sender forwarded is said as forwarded, the same as the room's line (`FORWARDED`).
    ...(envelope.chatType === "dm" ? {} : { speaker: `${speakerName(people, envelope)}${envelope.forwarded ? FORWARDED : ""}` }),
    // A thread's first question carries what the thread was started from; after that it is in the history (0.7.24).
    ...(envelope.threadOpener && history.length === 0
      ? { opener: threadOpenerNote({ name: speakerName(people, { gatewayId: envelope.gatewayId, ...envelope.threadOpener }), ...envelope.threadOpener }) }
      : {}),
    // An edit of a message already answered is asked as one, so the agent can say what changes (`edit-rules.ts`).
    ...(isEdit(envelope) ? { edit: editedQuestionNote(envelope) } : {}),
    // What its handles stand for, in the model's copy only: the turn's record keeps what the person wrote. A coding
    // CLI's own shell never has a handle (0.8.11), and is told so, with the tool of its turn that uses or keeps one.
    ...(envelope.secrets?.length ? { secrets: secretsNote(envelope.secrets, { ownShell: agent.config.external !== undefined, ...handleTools(kit.toolset.definitions) }) } : {}),
  });

  const workspace = ctx.workspaceFor(agent.config.id);

  /**
   * Kept on the state, so the failure path can still save it.
   *
   * A turn that throws never reaches `sessions.save`, and that is where the question went: stop an
   * agent mid-answer and the message you had just sent was gone from the conversation with it, so
   * `/start` resumed an agent that had never heard it. Reported as "kalo stop beneran hilang
   * konteks di atasnya ya?", and it was — for every failed turn, not only a stopped one.
   */
  const asked: ChatMessage = (turn.asked = {
    role: "user",
    /**
     * Parts when a picture came with the message, a plain string otherwise.
     *
     * Text first and images after, which is the order that reads correctly to every provider
     * this talks to: the question, then the thing it is about. The refs are pointers — the
     * executor turns them into bytes for the request and the transcript keeps the pointers,
     * so the session row stays a few hundred bytes rather than a megabyte per screenshot.
     */
    content: composeContent(
      attachmentNotice ? `${question}\n\n${attachmentNotice}`.trim() : question,
      // The message's own first: `resolveImages` reads newest-first within a budget, and what
      // somebody just sent beats what they are pointing back at.
      [...intake.media, ...carried.filter((part) => !intake.media.some((own) => own.ref === part.ref))],
    ),
    timestamp: envelope.timestamp,
  });

  turn.journal?.question(asked);
  return { asked, workspace };
}

/** The request the turn's brain is run with: the question, the history, the tools, and what the prompt is built from. */
export function turnRequest(
  ctx: TurnContext,
  turn: TurnState,
  ask: {
    kit: TurnKit;
    asked: ChatMessage;
    workspace: ReturnType<TurnContext["workspaceFor"]>;
    recall: Recall | undefined;
    modelOverrides: Pick<ModelOverrides, "effortOf" | "cliEffortOf">;
  },
): TurnRequest {
  const { agent, envelope, session, record, shape, cause, journal, nudges, person, asPerson, turnKey } = turn;
  const { provider, toolset, override } = ask.kit;
  const { recall, modelOverrides, workspace } = ask;
  // Who reads this chat's work notes: a mission's turn reads as the person who started it; a turn no person began, as nobody.
  const reader = shape || !(isSystemEvent(envelope) || envelope.senderIsBot) ? person : undefined;
  const now = Date.now();
  const chosen = chatEffort(modelOverrides, session.id);
  // The mission whose page they write from: what "it" is then, in the place of what else is open or pointed at.
  const mission = isOpenAgent(agent) ? null : openMission(ctx.deps, { agentId: agent.config.id, tools: toolset.definitions, history: turn.history }, envelope.open);
  // A forwarded message, a webhook's payload, an app's words, or what a mission read in an earlier turn: read as outside
  // content from the first step. What is sent while the turn works adds its own (`takeSteers`).
  const outside = [...(outsideOf({ ...envelope, outsideContent: [...(envelope.outsideContent ?? []), ...(mission?.outside ?? []), ...(shape?.outsideContent ?? [])] }).outsideContent ?? [])];
  return {
    signal: turn.controller.signal,
    agent,
    provider,
    ...fallbacksFor(agent, ctx.deps.providers),
    toolset,
    history: turn.history,
    // Already stripped of the address prefix by the caller: left in, the model sees its own
    // name as the first token of every message and starts echoing the pattern back.
    //
    // Attachments are *described*, never silently dropped. Before this, a photo with a caption
    // sent the caption alone and the model answered confidently about a screenshot it had never
    // seen — worse than an error, because nothing in the reply shows it happened.
    userMessage: ask.asked,
    // An open agent's words go to anyone who asks, so nothing of the household is put beside the message it reads: not
    // who else is at work here and in which folder, not how full the box is, not a page of the dashboard.
    reminders: isOpenAgent(agent) ? [] : [
      ...turnReminders(withQuotedContext(envelope, turn.text), toolset.definitions, { running: ctx.helpersRunning(agent.config.id, envelope), now: Date.now() }, ctx.loadNow(agent)),
      // The other agents of this chat, and what else is at work on the box (`work-now.ts`).
      ...workNotes(sourcesFrom(ctx, agent, envelope, reader), now),
      // And how full the box is, where it is short of room (`commons/box-full.ts`).
      ...[ctx.deps.full?.() ?? null].filter((note): note is string => note !== null),
      // What it did for another agent lately, and what one that worked for it has since said to this person (`work-done.ts`).
      ...doneNotes(doneSources(ctx.deps.workDone, { me: agent.config.id, at: envelope, private: envelope.chatType === "dm", reader, people: ctx.deps.config.people, now, timeZone: ctx.deps.config.daemon.timezone, held: (line) => heldIn(turn.history, line) })),
      // What its own missions in this chat wait for the person to answer (`mission-questions.ts`), but for the one below.
      ...missionQuestions((ctx.deps.missionCommands?.forChat(envelope.gatewayId, envelope.chatId) ?? []).filter((one) => !mission || one.id !== envelope.open?.id), agent.config.id, toolset.definitions),
      // The dashboard page the person had open as they wrote, where the message says one, and the dashboard's pages
      // where this conversation does not hold them yet (`pageNotes`).
      ...pageNotes(envelope.page, turn.history),
      // Or the folder their editor has open, where they wrote in one.
      ...[folderNote(envelope.openFolder)].filter((note): note is string => note !== null),
      // What "this one" is: that mission (`open-mission.ts`), else what the panel beside the chat has open, else the
      // artifact this conversation points at, where it points at one still there (`active-artifact.ts`).
      ...(mission?.said ?? [shownNote(ctx.deps, { agentId: agent.config.id, sessionId: session.id }, envelope)].filter((note): note is string => note !== null)),
      // And what that page holds open to be changed, in the words of the tool that changes it (`modules/live-edit`).
      ...[ctx.deps.liveEdits?.note(envelope.page?.liveEdit, turn.history, { agentId: agent.config.id }) ?? null].filter((note): note is string => note !== null),
    ],
    workspaceDir: workspace.shared,
    privateDir: workspace.own,
    // The conversation's own `/effort` first; a shaped turn's tier's after it (a mission's: its high tier's).
    ...(Object.keys(chosen).length > 0 || !shape ? chosen : effortOfTier(agent, ctx.deps.config.llm.defaults, shape.tier)),
    // Set only on a synthesized wake-up. Forwarded rather than re-derived: the executor has no
    // business knowing what a background job is, and the envelope already knows.
    ...(envelope.owedReport ? { owedReport: envelope.owedReport } : {}),
    // Only the agents that could actually be reached from here. Naming one that is disabled, or
    // that no gateway would deliver to, teaches the model to address somebody who never answers.
    //
    // And *how* they are reached, which is not the same question in every chat. In a room every
    // bot present sees what is said, so a tag is delivered and the exchange is visible to the
    // people in it. A DM is one person and one bot: nothing written there reaches another agent,
    // whether or not it has a connection of its own, so the handover goes over the bus instead
    // and the agent the person is talking to stays the only voice in the conversation.
    /**
     * Narrowed to the room's members where the room has any.
     *
     * `registry.enabled()` is every live agent on the daemon, which is the right answer for a
     * platform chat — the operator decides who is in a Discord channel and we cannot see it — and
     * the wrong one for a room somebody built out of three agents. There it told Nero it could
     * tag Nexa and Nestor, who are not in the conversation: the tag goes out, the router delivers
     * it to nobody, and it reads as a routing bug rather than as a prompt that named the wrong
     * people. `roomAgents` returns null when nothing knows, and this falls back to the old list.
     */
    ...(() => {
      const otherAgents = ctx.otherAgentsFor(agent.config.id, envelope);
      return otherAgents ? { otherAgents } : {};
    })(),
    // `exec` hands back `Live log: <dataDir>/jobs/<id>.log` when it starts something in the
    // background, and `read` used to refuse that path — the tool named a file its own sandbox
    // would not open. Read-only, because the job is still writing to it.
    readOnlyRoots: ctx.readOnlyRoots(agent, session.id),
    // Scoped to THIS conversation, not the agent's whole attachment tree: a file posted in a
    // Discord channel must not be readable from a Telegram DM.
    ...(ctx.deps.attachments
      ? {
          attachmentRoot: ctx.deps.attachments.rootFor({
            agentId: agent.config.id,
            gatewayId: envelope.gatewayId,
            chatId: envelope.chatId,
          }),
        }
      : {}),
    gateway: envelope.gateway,
    ...ctx.formattingFor(envelope.gatewayId),
    gatewayId: envelope.gatewayId,
    chatId: envelope.chatId,
    // The signal says the turn will end; this says when, as each step moves it. Anything deciding how long to block —
    // the approval gate, today — needs the second to leave room for the model to react.
    clock: turn.clock,
    chatType: envelope.chatType,
    ...ctx.roomNameOf(envelope),
    sessionId: session.id,
    // With the call ids its helpers and peers draw from too: their steps are rows of this turn (`stepsInto`).
    ...(record ? { turnId: record.id, callIds: ctx.callIdsOf(record.id), answeredInRoom: () => ctx.roomAnswers.allSaid(record.id) } : {}),
    senderId: person.senderId,
    // A mission's call that needs a person is parked, not waited on.
    ...(shape ? { parkApprovalsMs: shape.parkApprovalsMs, workdir: shape.workdir, ...(shape.parked > 0 ? { parkedCalls: shape.parked } : {}) } : {}),
    // Work nobody watches (0.8.0): a mission's turn, or a scheduled job's turn put into its own chat.
    ...((): { unattended?: Unattended } => {
      const unattended = shape?.unattended ?? scheduledInChat(envelope);
      return unattended ? { unattended } : {};
    })(),
    // A schedule's, a job's or a resume's turn says so, rather than reading as a stranger's (#13).
    ...(isSystemEvent(envelope) ? { systemEvent: true } : {}),
    // Another agent's tag says whose it is, rather than reading as a stranger's.
    ...((): { fromPeer?: string } => {
      const peer = peerSender(envelope, ctx.deps.registry);
      return peer ? { fromPeer: peer } : {};
    })(),
    ...(cause?.via === OWN_WORDS ? { ownWords: true } : {}),
    // Who it answers: the name, the matched person, whether anyone is named at all (`sender-fields.ts`).
    ...senderFields(ctx, envelope, asPerson),
    // The sender's other ids, for what the daemon says of them to an MCP server (`mcp-identity.ts`), never the prompt.
    ...(envelope.senderAlso?.length ? { senderAlso: envelope.senderAlso } : {}),
    // What the page holds open, for the tool that changes it: only where the daemon knows that kind of thing.
    ...(envelope.page?.liveEdit && ctx.deps.liveEdits?.knows(envelope.page.liveEdit.kind) ? { liveEdit: envelope.page.liveEdit } : {}),
    ...(recall ? { recall } : {}),
    ...(override ? { model: override } : {}),
    ...(journal ? { journal } : {}),
    outsideContent: outside,
    // A shutdown ends a turn between steps rather than in the middle of one; a person's new message is read there.
    // A shutdown, or the agent put to sleep (0.8.0): either stops the turn at its next step, never mid-call. Its own
    // clock did stop it mid-call, and the turn ends there too, closed from what it had done (`turn-endings.ts`).
    pause: () => ctx.paused || ctx.deps.registry.isPaused(agent.config.id) || turn.controller.signal.reason === SILENT, restarting: () => ctx.paused, steer: () => ctx.takeSteers(turnKey, outside), unsteer: (messages) => ctx.unsteer(turnKey, messages),
    steerListen: (poke) => {
      const active = ctx.activeTurns.get(turnKey);
      if (!active) return () => {};
      active.onSteer = poke;
      return () => {
        if (active.onSteer === poke) active.onSteer = undefined;
      };
    },
    steerReplying: () => ctx.activeTurns.get(turnKey)?.replying === true,
    ...(nudges ? { harnessNote: nudges.take } : {}),
    // The conversation's work notes, read at every request and sent after everything else (`modules/notes/`).
    ...notesOf(ctx.deps.notes, { agentId: agent.config.id, gatewayId: envelope.gatewayId, chatId: envelope.chatId }),
  };
}

/**
 * This chat's `/effort` for the turn: a level of Nouride's goes to whatever answers (`effort`); a word that is none
 * of them goes to a coding CLI alone (`cliEffort`), which only its runner reads, so no model is ever sent it.
 */
function chatEffort(chosen: Pick<ModelOverrides, "effortOf" | "cliEffortOf">, sessionId: string): Pick<TurnRequest, "effort" | "cliEffort"> {
  const effort = chosen.effortOf(sessionId);
  if (effort) return { effort };
  const named = chosen.cliEffortOf(sessionId);
  return named ? { cliEffort: named } : {};
}
