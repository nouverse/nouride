/**
 * One conversation: an agent's, a room's, or an agent's private chat on a chat app, read here.
 *
 * Built on the daemon's turn records. It does not hold the steps, the durations or the reply in React state; it does
 * not carry a message in the URL and re-send it on mount; it does not treat "my HTTP request is in flight" as "the agent
 * is working". All four were the same mistake — the turn belonged to the browser — and all four symptoms went with it:
 * the double-send on refresh, `1 step · 1s` after a reload, steps that vanished, and a running turn that no reopened
 * tab could see.
 *
 * Who it is with is its caller's to say, and never a picker of its own: on the Chats page the address (an agent's row
 * in the list opens its newest conversation, and a new chat is `/chat?agent=…`), in the floating chat the agent picked
 * in its bar. So is where it goes: the bar over it, the panels beside it and what becomes of a new conversation's id
 * are handed in, and the same conversation is drawn in both places.
 */

import { Fragment, useRef, type ReactNode, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ChatTurn, LiveTurn, OpenPage, Room } from "@nouride/wire";
import type { Look } from "@/commons/cat/look";
import { NothingWritten } from "@/commons/components/chat/ReadOnlyNote";
import { DropOverlay, useFileDrop } from "@/commons/components/ui/FileDrop";
import { useAnswerApproval } from "@/commons/hooks/use-answer-approval";
import { useAttachments } from "@/commons/hooks/use-attachments";
import type { ChatAgents } from "@/commons/hooks/use-chat-agents";
import { useConversation } from "@/commons/hooks/use-conversation";
import { ENTER, useMotionList } from "@/commons/hooks/use-motion-list";
import { useWorkNotes } from "@/commons/hooks/use-notes";
import { usePageFollows } from "@/commons/hooks/use-page-follows";
import { useStickyScroll } from "@/commons/hooks/use-sticky-scroll";
import { useStreamMarks } from "@/commons/hooks/use-stream-marks";
import { doingNow, orchestratorFirst, workingWords } from "@/commons/lib/agents";
import { api } from "@/commons/lib/api";
import { refreshChatLists } from "@/commons/lib/chat-lists";
import { askedInLog, oldestLine } from "@/commons/lib/group-stream";
import { interleave } from "@/commons/lib/interleave";
import { useMe } from "@/commons/lib/session";
import { startWith } from "@/commons/lib/start-with";
import { ApprovalStrip } from "./ApprovalStrip";
import { ChatLoading } from "./ChatLoading";
import { ConversationComposer, type ConversationComposerHandle } from "./ConversationComposer";
import { EmptyState } from "./EmptyState";
import { JobStrip } from "./Jobs";
import { PlanStrip } from "./PlanStrip";
import { ToNewest } from "./ToNewest";
import { EntryMarks } from "./StreamMarks";
import { EarlierMessage, UserBubble } from "./Turn";
import { StreamEntry, type StreamContext } from "./StreamEntry";

/** What the composer says under a room's box about a message that tags nobody: the router's answer, in words. */
function untaggedWords(untagged: string | undefined, nameOf: (agentId: string) => string): string {
  return untagged ? `Type @ to tag an agent. No tag: ${nameOf(untagged)} answers.` : "Type @ to tag an agent. No tag: nobody answers here.";
}

/** The colour of what an agent is doing, in the bar over its conversation. */
export const STATUS_TONES = { working: "text-success", success: "text-base-content/65", accent: "text-accent", muted: "text-base-content/65" } as const;

/** What a conversation knows of itself now, for the bar over it and the panels beside it, which its caller draws. */
export interface ConversationNow {
  /** The agent it is with: the daemon's answer, and in a new chat the one it starts with. */
  agentId: string;
  agentName: string;
  look: Look | undefined;
  /** What that agent is doing, and a longer tail of it for where there is room ("in the background"). */
  status: { words: string; more?: string; tone: keyof typeof STATUS_TONES };
  /** The room, when it is one: nobody may have spoken in it yet. */
  room: Room | null;
  /** The chat app a private chat lives on: read here, answered there. */
  elsewhere: string | undefined;
  /** Its agent was deleted: the chat is kept to read, and nothing is written in it while no agent has the id. */
  gone: boolean;
}

export interface ConversationProps {
  sessionId?: string;
  roomChatId?: string;
  /** The agent a new chat starts with (`lib/start-with.ts`). */
  agent?: string;
  agents: ChatAgents;
  /**
   * A new chat's first message has a conversation, and the daemon says which agent's: the Chats page goes to its
   * address, the floating chat keeps its id.
   */
  onSession: (sessionId: string, agentId: string) => void;
  header: (now: ConversationNow) => ReactNode;
  /** Panels beside it, under its bar: an agent's History, its work notes. */
  aside?: (now: ConversationNow) => ReactNode;
  /** A message written for the person to send (`useDraft`), and its giver letting go of it once it is in the box. */
  draft?: { text: string | undefined; onTaken: () => void };
  /** In a room, who answers a message that tags nobody, as the chat list says it. */
  untagged?: string | undefined;
  /** What this browser last saw of it, on the Chats page: where its unread part begins is drawn (`unread-line.ts`). */
  lastSeen?: number | undefined;
  /** The Chats list's row it is, where it is shown elsewhere: read here, the row is marked read (`use-stream-marks.ts`). */
  readAs?: string | undefined;
  /** The page each message is written from, read as it is sent: the floating chat's, so the agent is told (`OpenPage`). */
  page?: () => OpenPage;
  /** The box's text in a ref, where its caller keeps it past the conversation's own life: the floating chat, while it is closed. */
  box?: RefObject<string>;
  /** Drawn in a panel a phone's width at any window's: what lays itself out by the window's width is told. */
  narrow?: boolean;
  /** A model and an effort picked for a new conversation, read as its first message is sent (`ChatChoice`). */
  firstChoice?: () => { model?: string; effort?: string };
}

const NO_TURNS: readonly LiveTurn[] = [];

export function Conversation({ sessionId, roomChatId, agent, agents: chat, onSession, header, aside, draft, untagged, page, box, narrow = false, firstChoice, lastSeen, readAs }: ConversationProps) {
  const queryClient = useQueryClient();
  const me = useMe();

  /**
   * The room, fetched by id rather than read out of the transcript: the bar has to be right before anybody has spoken,
   * and a room created a second ago has no turns and no sessions, only its name and its members.
   */
  const roomQuery = useQuery({ queryKey: ["rooms", roomChatId], queryFn: () => api.room(roomChatId!), enabled: Boolean(roomChatId) });
  const room = roomQuery.data?.room ?? null;

  const orchestrator = chat.orchestrator;
  /** The orchestrator first, as every list of agents has it: the one a new chat opens with when none is named. */
  const agents = orchestratorFirst(chat.agents, orchestrator);
  // In a new chat, the agent its caller named (`lib/start-with.ts`).
  const chosenAgent = startWith(agent, sessionId, agents);
  /** The agent's work notes: the plan kept in them is drawn over the box (`PlanStrip`). */
  const workNotes = useWorkNotes(sessionId);

  const user = me.data?.user;
  /**
   * What to call them on screen: the same order the daemon uses for the agent's prompt — display name, then the account
   * they signed in with. Nothing is invented when both are empty.
   */
  const senderName = user?.displayName?.trim() || user?.username?.trim() || "";

  const conversation = useConversation({
    ...(sessionId ? { sessionId } : {}),
    ...(roomChatId ? { roomChatId } : {}),
    agentId: chosenAgent,
    onSession,
    ...(firstChoice ? { firstChoice } : {}),
  });
  // Over a page (the floating chat's): the page follows what the agent does. On Chats there is no page under it.
  usePageFollows(page ? conversation.liveTurns : NO_TURNS);

  /**
   * Which agent this conversation belongs to: the daemon's answer, since a conversation is keyed by (agent, chat) and
   * the transcript on screen *is* one agent's; in a new chat, the one the link named, else the orchestrator.
   */
  const sessionAgent = conversation.session?.agentId ?? conversation.liveTurns[0]?.agentId;
  const selectedAgent = sessionAgent || chosenAgent || orchestrator || agents[0]?.id || "";
  // A conversation whose agent is not among the agents there are: it was deleted, and its chats were kept. Named by
  // its id and not as the first agent of the list, which it never was with.
  const gone = Boolean(sessionAgent) && agents.length > 0 && !agents.some((a) => a.id === sessionAgent);
  const currentAgent = gone ? undefined : (agents.find((a) => a.id === selectedAgent) ?? agents[0]);
  const looks = chat.looks;

  const writable = conversation.session?.writable ?? true;
  /**
   * The conversation a file belongs to.
   *
   * The daemon's own id when it has answered, the URL's otherwise — an attachment URL is built from
   * this plus the file's position on its turn, so it has to be the id the daemon will look up.
   */
  const transcriptId = conversation.session?.id ?? sessionId ?? "";
  const busy = conversation.busy;

  /**
   * Approvals for *this* conversation.
   *
   * Was `chatId === chat || agentId === agent`, so a prompt from any other conversation with the same
   * agent appeared here too — and answering it from the wrong window is a decision made without the
   * context it belonged to.
   */
  const approvalsQuery = useQuery({
    queryKey: ["approvals"],
    queryFn: api.approvals,
    // With the stream open it says when one is about to be asked (a `waiting` step refetches this), and the timer is
    // a net. Without it, a running turn is watched every second, as before.
    refetchInterval: busy ? (conversation.streaming ? 10_000 : 1_000) : 15_000,
    retry: false,
  });
  const chatId = conversation.session?.chatId ?? conversation.liveTurns[0]?.chatId;
  const pendingApprovals = (approvalsQuery.data?.pending ?? []).filter(
    (request) => chatId && request.chatId === chatId,
  );
  // What an answer did — or that it changed nothing — is said by the hook, in a toast that outlives the card.
  const answerApproval = useAnswerApproval();

  const composerRef = useRef<ConversationComposerHandle>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);

  /**
   * Opens at the newest message, follows the answer as it is written, lets go the moment the reader
   * scrolls up, and goes to the end for what they send. All in one place — see the hook.
   */
  const scroll = useStickyScroll({ container: scrollRef, content: streamRef, resetKey: sessionId });

  const attachments = useAttachments();
  const drop = useFileDrop({ onFiles: attachments.add, disabled: !writable });

  /** A choice pressed under a question: sent as the person's message, as typing it would. */
  const choose = (choice: string) => {
    conversation.send(choice);
    scroll.toEnd();
  };

  const send = (text: string, ready: ReturnType<typeof useAttachments>["ready"]) => {
    conversation.send(text, ready, page?.());
    // What they send is theirs to see, wherever in the conversation they were reading.
    scroll.toEnd();
    /**
     * The sidebar is asked to catch up immediately, not at its next tick.
     *
     * A brand-new conversation has no row until the daemon records a session, which happens when the
     * turn starts — under two seconds, measured. Waiting for the poll meant sending the first message
     * of a new chat and watching the history not mention it for five, which reads as the message
     * having gone nowhere. The refetch that follows this may still be a moment early; the interval
     * above then catches it, and by then it is quick because something is running.
     */
    refreshChatLists(queryClient);
  };

  /*
    What arrives in the conversation moves in: a message, a note, an answer starting. What it opens on stays still —
    another conversation starts over (`scope`) — but a conversation a new chat just started opens on its first answer,
    which is what arrives. A turn is one entry by its id, live or finished, so one that finishes does not move again.
  */
  const stream = useMotionList(
    conversation.loading ? undefined : interleave(conversation.turns, conversation.liveTurns, conversation.events, conversation.messages),
    (entry) => (entry.kind === "message" ? `message ${entry.message.id}` : entry.kind === "event" ? `event ${entry.event.id}` : `turn ${entry.turn.id}`),
    { scope: roomChatId ?? sessionId ?? "", opensEmpty: conversation.startedHere },
  );

  // Where each day begins, in the reader's own time zone, where what came since they last saw it begins, and what came
  // below the reader since they were last at the end: what an agent said, by when it came.
  const { days, unread, below } = useStreamMarks(stream.map(({ item }) => ({ at: item.at, fromAgent: item.kind === "turn" || item.kind === "live", saidAt: item.kind === "turn" ? (item.turn.endedAt ?? item.at) : item.at })), lastSeen, { away: scroll.away, scope: roomChatId ?? sessionId ?? "", loaded: !conversation.loading, readAs });

  const empty =
    conversation.turns.length === 0 &&
    conversation.earlier.length === 0 &&
    // A room whose only content is a message nobody answered is not empty. Before room messages
    // existed there was nothing to count here, which is part of why an untagged message vanished.
    conversation.messages.length === 0 &&
    conversation.liveTurns.length === 0 &&
    !conversation.pending &&
    conversation.jobs.length === 0;

  /** A private chat on a chat app: read here, answered on its app, and its composer is a note saying so. */
  const elsewhere = !writable && conversation.session ? conversation.session.gatewayId : undefined;
  // In a room, and in a group on a chat app whose lines are kept, what was asked is a message of its own in the stream.
  const oldest = oldestLine(conversation.messages);
  const prompted = (turn: ChatTurn) => !room && !(elsewhere && askedInLog(turn, oldest));
  // In the background: one a turn still waits on is that turn's work, and its status says so already.
  const helpers = conversation.jobs.filter((job) => job.kind === "helper" && !job.waited).length;
  const working = workingWords(busy, helpers);
  const doing = currentAgent ? doingNow(currentAgent) : undefined;
  const now: ConversationNow = {
    agentId: selectedAgent,
    agentName: currentAgent?.displayName || selectedAgent || "Agent",
    look: looks.get(selectedAgent),
    status: gone ? { words: "Deleted", tone: "muted" } : working ? { words: working, ...(helpers > 0 ? { more: " in the background" } : {}), tone: "working" } : { words: doing?.words ?? "", tone: doing?.tone ?? "muted" },
    room,
    elsewhere,
    gone,
  };

  const streamAt: StreamContext = { elsewhere, transcriptId, viewer: user?.username, nameOf: chat.nameOf, prompted, onStop: (agentId) => conversation.stop(agentId), onRevealing: conversation.reveals };

  return (
    <div className="relative flex flex-col h-full w-full overflow-hidden">
      {header(now)}

      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {aside?.(now)}

        <div className="relative flex-1 min-h-0 flex flex-col h-full overflow-hidden" {...drop.handlers}>
          {/* Anywhere in the conversation, not just over the input: a file being dragged is aimed at
              the chat, and a target the size of a text box is a target people miss. */}
          {drop.dragging && <DropOverlay />}
          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 flex flex-col">
            {conversation.loading ? (
              <ChatLoading />
            ) : empty ? (
              <EmptyState
                agent={currentAgent}
                look={currentAgent ? looks.get(currentAgent.id) : undefined}
                room={room}
                senderName={senderName}
                narrow={narrow}
                onPick={(prompt) => composerRef.current?.pickPrompt(prompt)}
              />
            ) : (
              <div ref={streamRef} className="max-w-3xl mx-auto w-full space-y-5 py-6 pb-6">
                {conversation.earlier.map((message, index) => (
                  <EarlierMessage key={`earlier-${index}`} message={message} />
                ))}
                {/*
                  Turns and room events in one stream, ordered by when they happened.
                  Interleaved rather than listed in two blocks: a pill that says "a message was
                  dropped" means nothing above the whole conversation and everything between the
                  message before it and the one after.
                */}
                {stream.map(({ key, item: entry, motion }, index) => (
                  <Fragment key={key}>
                    <EntryMarks day={days[index]} unread={unread?.index === index ? unread.count : undefined} />
                    <StreamEntry
                      entry={entry}
                      motion={motion}
                      at={streamAt}
                      // Its question's choices, pressable while it is the newest thing in the conversation: a turn at work
                      // is drawn after it, and so is a message sent and not yet answered.
                      onChoose={entry.kind === "turn" && entry.turn.question && index === stream.length - 1 && writable && !conversation.pending ? choose : undefined}
                    />
                  </Fragment>
                ))}
                {/* Sent, and the daemon has not reported a turn for it yet: it enters as it is sent. */}
                {conversation.pending && <UserBubble text={conversation.pending} motion={ENTER} />}
                {/* Still running after the turn that started it ended, and what the agent runs from other chats, counted. */}
                <JobStrip jobs={conversation.jobs} elsewhere={conversation.elsewhere} onStop={conversation.stopWaiting} />

                <ApprovalStrip
                  requests={pendingApprovals}
                  answering={answerApproval.isPending}
                  onAnswer={(request, decision) => answerApproval.mutate({ request, decision })}
                />

              </div>
            )}
          </div>
          {/* On the Chats page: the floating chat is a few messages tall, and its end a flick away. */}
          {!narrow && scroll.away ? <ToNewest onPress={() => scroll.toEnd("smooth")} count={below} /> : null}

          {!room && <PlanStrip plan={workNotes.data?.plan} />}

          {gone || elsewhere ? (
            <NothingWritten gone={gone ? selectedAgent : undefined} platform={elsewhere} />
          ) : (
            <ConversationComposer
              handleRef={composerRef}
              box={box}
              draft={draft}
              writable={writable}
              busy={busy}
              room={room}
              agents={agents}
              agentName={currentAgent?.displayName}
              {...(room ? { untaggedHint: untaggedWords(untagged, chat.nameOf) } : {})}
              attachments={attachments}
              conversation={conversation}
              onSend={send}
            />
          )}
        </div>
      </div>
    </div>
  );
}
