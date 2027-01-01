/**
 * One conversation, as the daemon sees it.
 *
 * Everything that used to live in the page's own state — the steps, the clock, the reply, whether
 * anything is running — is read from the daemon here. That inversion is the fix for all three bugs
 * this rewrite is about: a refresh mid-turn reattaches instead of re-sending, a reload keeps the step
 * breakdown and the real duration, and a turn started in another tab (or by a background job
 * reporting in) shows up without anybody pressing anything.
 *
 * ## Why the live feed is a hand-rolled loop
 *
 * The steps arrive incrementally, keyed by a cursor that belongs to a specific turn, and have to be
 * merged onto what is already on screen. A cache keyed by URL is the wrong tool for that — it wants to
 * *replace* an answer, not extend one — so the polling is a plain loop with two refs, and the cached
 * queries are kept for the two things that genuinely are snapshots: the transcript and the session
 * list.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { follow, splitForDisplay, type Followed } from "@/commons/lib/turn-display";
import { useEventStream } from "@/commons/hooks/use-event-stream";
import { useRevealing, useRoomRevealing } from "@/commons/hooks/use-revealing";
import { useStops } from "@/commons/hooks/use-stops";
import { usePageVisible } from "@/commons/hooks/use-page-visible";
import { usePendingMessages, wordsAndFiles, type PendingMessage, type PendingMessages } from "@/commons/hooks/use-pending-messages";
import { notesKey } from "@/commons/hooks/use-notes";
import { useOlderTurns, type OlderTurns } from "@/commons/hooks/use-older-turns";
import { paneOpenIn, type PaneReport } from "@/commons/components/pane/open";
import { api, ApiError } from "@/commons/lib/api";
import { transcriptKey } from "@/commons/lib/chat-parts";
import { joinBeginning, openedSince, sameChat, visited, visitOf, type InTurn, type OnItsWay, type Visit } from "@/commons/lib/chat-beginning";
import type { ReadyAttachment } from "@/commons/lib/chat-box";
import type { Answered } from "@/commons/lib/said";
import type { ChatEvent, ChatSession, ChatTurn, LiveTurn, OpenPage, RoomMessage, RunningHere, RunningJob, Transcript } from "@nouride/wire";

/**
 * How often to ask while something is happening.
 *
 * Half a second, because the steps are the thing being watched: a tool that starts and finishes inside
 * one poll interval arrives as a pair of lines at once, and at 700ms that happened often enough to
 * read as "nothing, nothing, then everything". One indexed query per poll on the daemon's side.
 */
const LIVE_MS = 500;
/**
 * …and while the conversation's event stream is open, which polls the moment anything is written: the timer is
 * only the net under it then, for an event the stream did not carry.
 */
const STREAMED_LIVE_MS = 2_000;
/** …and while nothing is. Still polled, so an agent that speaks first is not invisible. */
const IDLE_MS = 4_000;
/** …and while the tab is hidden: a net, not a feed — nobody is looking. */
const HIDDEN_MS = 30_000;

/** What the pane beside the conversation has open as a message is written in it, to send with it; a room has no pane. */
function openBeside(sessionId: string | undefined): { open?: PaneReport } {
  const open = sessionId ? paneOpenIn(sessionId) : null;
  return open ? { open: { ...open } } : {};
}

/** No turns, the same list every time: a new one each draw would be read as a change. */
const NO_TURNS: ChatTurn[] = [];
/** Nothing running here or elsewhere, and no turn followed: what a conversation holds before its first live read. */
const NOTHING_RUNNING: RunningHere = { jobs: [] };
const NONE_FOLLOWED: Followed = { now: null };

/** Whether the history has a turn: as it comes, while it is being read, else as it was read last. */
async function historyHas(client: QueryClient, sessionId: string, turnId: string): Promise<boolean> {
  const query = client.getQueryCache().find<Transcript>({ queryKey: ["transcript", sessionId], exact: true });
  const read = (await query?.promise?.catch(() => undefined)) ?? query?.state.data;
  return read?.turns.some((turn) => turn.id === turnId) ?? false;
}

/**
 * Something finished beside the turn at work: a command's answer, or a side question's. The live read holds the turn at
 * work, so the finished one is only in the transcript, read again for it once where it was read before.
 */
async function readBeside(client: QueryClient, sessionId: string, settled: Set<string>, newer: string | undefined): Promise<void> {
  if (!newer || settled.has(newer)) return;
  settled.add(newer);
  if (!(await historyHas(client, sessionId, newer))) void client.invalidateQueries({ queryKey: ["transcript", sessionId] });
}

/**
 * A turn that ended: the history has it now, and what it may have changed beside that is read again. The notes, which
 * the agent writes in its turn; what the conversation is answered with, which a command changes; its active page, which
 * may be one a step wrote. Nothing of it where the turn was over as the conversation was opened (`found`) and the
 * history has it: all of that was read with it a moment ago.
 */
async function readEnded(client: QueryClient, sessionId: string, turnId: string, found: boolean): Promise<void> {
  if (found && (await historyHas(client, sessionId, turnId))) return;
  for (const queryKey of [["transcript", sessionId], ["sessions"], notesKey(sessionId), ["chat-choices", sessionId], ["active-artifact", sessionId]]) void client.invalidateQueries({ queryKey });
}

/**
 * What was just sent, so the route change that follows it does not lose the message.
 *
 * A new conversation has no URL until the daemon names it, so sending navigates — which unmounts this
 * hook. Without this the person's own message vanishes for the half second before the first poll
 * answers. Module scope, keyed by session, cleared on read.
 */
const justSent = new Map<string, { sent: readonly OnItsWay[]; at: number }>();

/**
 * Draws what a new chat's page had sent on the page its conversation opens on. One sent behind the first is answered
 * here: the page that sent it is gone.
 */
function drawCarried(sent: readonly OnItsWay[], page: Pick<PendingMessages, "add" | "taken" | "drop"> & { refused: (error: Error) => void; shown: () => boolean }): void {
  for (const one of sent) {
    const message = page.add(one.message);
    one.shown = page.shown;
    void one.came.then((error) => {
      if (!page.shown()) return;
      if (!error) return page.taken(message, one.message.id!, one.message.text);
      page.drop(message);
      page.refused(error);
    });
  }
}

/** What the next page draws: everything behind a first message, or the one message where the chat had begun. */
function carriedOn(turn: InTurn | undefined, { key: _, ...sent }: PendingMessage, result: { messageId: string; text?: string }): readonly OnItsWay[] {
  return turn ? [...turn.sent] : [{ message: { ...sent, id: result.messageId, text: result.text || sent.text }, came: Promise.resolve(null) }];
}

export interface Conversation {
  session: ChatSession | null;
  /** Exchanges recorded as turns: prompt, reply, steps, timings. */
  turns: ChatTurn[];
  /** Exchanges older than the oldest kept turn, from the agent's session. Text only. */
  earlier: { role: "user" | "assistant"; content: string; timestamp?: number }[];
  /**
   * Things that happened *to* this conversation, oldest first.
   *
   * Room-scoped, so a chat with two agents in it shows the same notices under both. Reordered here
   * rather than in the daemon, which sends them newest-first because that is the page a transcript
   * opens on.
   */
  events: ChatEvent[];
  /**
   * What people said in this room, whether or not anybody answered.
   *
   * Empty for a one-to-one conversation, where a turn already carries the question. In a room the
   * bubble comes from here, which is the only reason an untagged message is visible at all.
   */
  messages: RoomMessage[];
  /** What there is from before all of these, and how it is read: a page opens on the newest turns. */
  older: OlderTurns;
  /**
   * The turns happening now — plural, because a room can have several.
   *
   * A DM contributes its single turn, so the page renders a list either way rather than branching on
   * the mode.
   *
   * A message naming two agents runs both, so a single slot would draw one worker and imply the other
   * had finished. A one-to-one conversation puts its single turn in here too, so the page has one
   * shape to render rather than a branch.
   */
  liveTurns: LiveTurn[];
  /**
   * A live turn that is over says whether its answer is still being written out (`LiveTurnView`). A turn this page
   * saw at work stays in `liveTurns` until its view says it is not: an answer that came whole at the turn's end is
   * written out like any other, not handed to the history a moment later with every word at once. In a room too,
   * whose own list has only the turns at work (`useRoomRevealing`).
   */
  reveals: (turnId: string, on: boolean) => void;
  /**
   * What this conversation has running or waiting: background work, what a turn waits on, and its missions.
   *
   * Not part of any turn: `exec background: true` returns immediately, so the turn that started a
   * ten-minute build is long over while the build runs. This is what fills that silence — and it is
   * why a job finishing does not arrive as a surprise. Read again at every live poll, so one that starts or ends is
   * here or gone by the next.
   */
  jobs: RunningJob[];
  /** Whether those have been read once: until then, that a thing is not among them says nothing. */
  jobsRead: boolean;
  /** How many more things its agents have running from other conversations: a number, never what they are. */
  elsewhere: number;
  /** The messages sent that the conversation does not show yet, from here or from elsewhere, in the order they were sent. */
  pending: readonly PendingMessage[];
  /**
   * This conversation opened on a message the page sent a moment before, from a new chat: what it then holds is what
   * arrives in it, not what it was opened on.
   */
  startedHere: boolean;
  /** Something is running: this client sent it, or somebody else did. */
  busy: boolean;
  loading: boolean;
  /**
   * What is here is what was there when it was opened: read since, or a message has been sent from it. Until then it is
   * as this page last had it, and what an agent said while the reader was in another chat is still to come in.
   */
  current: boolean;
  /** The conversation's event stream is open — the page's polls are a net under it. */
  streaming: boolean;
  /** A send that was refused, a turn that never started, or a stop that was refused. */
  error: Error | null;
  send: (text: string, more?: SentWith) => void;
  /** Everything in the chat, or one agent when a card names it. */
  stop: (agent?: string) => void;
  /** One row of the waiting strip: an ask or a helper the turn waits on, or a job. A mission is stopped on its page. */
  stopWaiting: (job: RunningJob) => void;
}

/**
 * Told what came of a message: why it was refused, and the conversation what is written in its chat goes on in, where it
 * has one now. `here`: the chat it was sent from is still the one on screen; the person may have gone to another, or left
 * the page, before the daemon answered.
 */
export type Outcome = (came: { here: boolean; sessionId?: string | undefined; error?: Error }) => void;

/** The new chat a conversation began in: `Outcome`'s `here`, and the new chat with the same agent opened since, if one was. */
export interface Began {
  here: boolean;
  since: Visit | undefined;
}

/** What goes with a message besides its words. */
interface SentWith {
  files?: ReadyAttachment[];
  /** The message it answers. */
  answers?: Answered | null;
  /** The dashboard page it is written from, which the agent is then told (the floating chat's alone). */
  page?: OpenPage | undefined;
  outcome?: Outcome;
}

type Sending = SentWith & { text: string; message: PendingMessage; turn: InTurn | undefined; from: { visit: Visit; sessionId: string | undefined } };

/** One message posted: where it goes, and what goes with it. */
async function post(input: Sending, at: { roomChatId: string | undefined; sessionId: string | undefined; agentId: string; first: () => { model?: string; effort?: string } | undefined }) {
  const { roomChatId, sessionId, agentId } = at;
  // Behind a first message not answered yet: the conversation that one opens is this one's too.
  if (input.turn) input.turn.into = await input.turn.before;
  const to = input.turn?.into ?? sessionId;
  /**
   * No sender in the payload, deliberately.
   *
   * The daemon reads it from the login instead. A name a client asserts is a name a client can
   * make up, and this one reaches the agent's prompt — so it is the one thing about this request
   * that must not come from here.
   */
  return api.chatSend({
    text: input.text,
    /**
     * A room is addressed by its chat and names no agent.
     *
     * Naming one would pin it: the daemon turns `agent` into a mention the message's own text
     * cannot override, which is right for a conversation with one agent in it and the opposite
     * of what a tag is for in a room.
     */
    ...(roomChatId
      ? { chatId: roomChatId }
      : {
          ...(to ? { sessionId: to } : {}),
          ...(agentId ? { agent: agentId } : {}),
          // A conversation that has begun keeps its own choice, made on its page: only a first message carries one.
          ...(to ? {} : at.first()),
        }),
    ...(input.files?.length ? { attachments: input.files } : {}),
    ...(input.answers ? { replyTo: input.answers.id } : {}),
    ...(input.page ? { page: input.page } : {}),
    ...openBeside(roomChatId ? undefined : sessionId),
  });
}

/** The chat on screen as opened this time, and whether the one a message was sent from still is, or is again. */
function useVisit(chat: string | undefined, begun: boolean): { visit: Visit; onScreen: (from: Visit) => boolean } {
  const visit = useMemo(() => visitOf(chat, begun), [chat, begun]);
  const shown = useRef<Visit | null>(null);
  useEffect(() => {
    shown.current = visit;
    visited(visit);
    return () => void (shown.current = null);
  }, [visit]);
  return { visit, onScreen: (from) => shown.current !== null && sameChat(shown.current, from) };
}

/**
 * Whose events a conversation is kept current by. A room's stream names its gateway, as a one-to-one conversation's
 * does: a chat id alone is that chat on every connection.
 */
const streamOf = (roomChatId: string | undefined, transcript: Transcript | undefined) => ({
  chatId: roomChatId ?? transcript?.session?.chatId,
  gatewayId: roomChatId ? transcript?.room?.gatewayId : transcript?.session?.gatewayId,
});

export function useConversation(input: {
  sessionId?: string;
  /**
   * A room, addressed by its chat id.
   *
   * Mutually exclusive with `sessionId` in practice: a room has no session until somebody has spoken
   * in it, and a one-to-one conversation is always addressed by the session. Both present means the
   * room wins, because that is the more specific statement about what this conversation is.
   */
  roomChatId?: string;
  agentId: string;
  /** This chat's name (`boxOf`): one not begun has no id to know it by. */
  chat?: string;
  /** Called with the daemon's session id once a new conversation has one, and the agent it is with. */
  onSession: (sessionId: string, agentId: string, from: Began) => void;
  /** A model and an effort picked for a new conversation, read as its first message is sent (`ChatChoice`). */
  firstChoice?: () => { model?: string; effort?: string };
  /** All of it is drawn from the start, where a page counts its turns: a mission's. */
  whole?: boolean;
}): Conversation {
  const { sessionId, roomChatId, agentId, onSession, chat = roomChatId ?? sessionId } = input;
  const { visit, onScreen } = useVisit(chat, (roomChatId ?? sessionId) !== undefined);
  const queryClient = useQueryClient();
  /** Read when a message is sent, not when the hook was last drawn: the pick may be a moment old. */
  const firstChoice = useRef(input.firstChoice);
  firstChoice.current = input.firstChoice;

  const [followed, setFollowed] = useState(NONE_FOLLOWED);
  const live = followed.now;
  const { turnId: revealing, read: readForReveal, say: reveals, reset: resetReveal } = useRevealing();
  /** A room's running turns. Plural — see `Conversation.liveTurns`. */
  const [liveTurns, setLiveTurns] = useState<LiveTurn[]>([]);
  /** Which turns were running at the last poll, so one leaving the list can settle the transcript. */
  const seenRunning = useRef(new Set<string>());
  const [running, setRunning] = useState(NOTHING_RUNNING);
  const [startedHere, setStartedHere] = useState(false);
  const [startError, setStartError] = useState<Error | null>(null);

  const read = useQuery({
    /**
     * Keyed on which kind of conversation this is, not on the id alone.
     *
     * A room and a session are different addresses for different scopes — the room reads every
     * agent's turns, the session reads one agent's — so sharing a key would serve one from the
     * other's cache. Structurally distinct, the same fix the sessions list needed.
     */
    queryKey: transcriptKey({ sessionId, roomChatId }),
    queryFn: () => (roomChatId ? api.roomTurns(roomChatId) : api.transcript(sessionId!)),
    enabled: Boolean(roomChatId ?? sessionId),
    // Read each time it is opened and when a turn ends, never on a timer — the live loop below is the thing that
    // polls, and it is small. What is kept of it is drawn meanwhile, and is not taken for what is there: a room opened
    // again within half a minute did not have what an agent had answered in it since, until another turn ended there.
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
  const { older, whole: [transcript] } = useOlderTurns(roomChatId ?? sessionId ?? "", [{ place: { sessionId, roomChatId }, newest: read.data }], input.whole);
  /** A room's turns as drawn: one that ended stays live while its answer is written out (`useRoomRevealing`). */
  const room = useRoomRevealing((roomChatId && transcript?.turns) || NO_TURNS, liveTurns, read.dataUpdatedAt);
  const { read: readRoom, reset: resetRoom } = room;

  // One decision, in one place — see `lib/turn-display.ts` for what splitting it in two cost.
  const shown = splitForDisplay(transcript?.turns ?? NO_TURNS, followed, revealing, read.dataUpdatedAt);

  /**
   * In a room the daemon records a person's message before routing decides anything, so the read that follows the send
   * has it, whether or not anybody answers. A command's answer is a finished turn, read from the history.
   */
  const { pending, now: pendingNow, add: addPending, taken, drop: dropPending, waitedOut } = usePendingMessages(
    roomChatId ? { messages: transcript?.messages ?? [] } : { turns: shown.history, live: shown.live, ...(running.waiting ? { waiting: running.waiting } : {}), ...(running.foldedInto ? { foldedInto: running.foldedInto } : {}) },
  );
  /** Set by the polling effect, called by `send`. Replaced by a no-op while nothing is polling. */
  const wake = useRef<() => void>(() => {});

  /** Its events (`use-event-stream.ts`): each polls now instead of on the timer, which waits longer while they arrive. */
  const { streaming } = useEventStream({ ...streamOf(roomChatId, transcript), wake: () => wake.current() });
  /** Read inside the loops, which close over the first render's state. */
  const streamed = useRef(false);
  streamed.current = streaming;
  /** A hidden tab polls only as a slow net; looked at again, the stream's hook wakes the loop at once. */
  const visible = useRef(true);
  visible.current = usePageVisible();

  /** The cursor, and which turn it counts. Sent together, because one is meaningless without the other. */
  const cursor = useRef({ turnId: "", seq: 0 });
  /** Turns whose completion has already been folded into the transcript, so it is refetched once. */
  const settled = useRef(new Set<string>());

  // Before the conversation is on the page: what is done here a moment later was seen, and took a message sent in that
  // moment off the page with the last conversation's.
  useLayoutEffect(() => {
    // A different conversation is a different feed. Everything derived from the last one goes, a message on its way
    // there included: it was drawn in the one opened next until a turn started here, and then said to have none.
    dropPending();
    cursor.current = { turnId: "", seq: 0 };
    settled.current = new Set();
    setFollowed(NONE_FOLLOWED);
    resetReveal();
    resetRoom();
    setLiveTurns([]);
    seenRunning.current = new Set();
    setRunning(NOTHING_RUNNING);
    setStartError(null);

    /**
     * A room polls its own feed, and it has to: a room has no session id until an agent has taken a
     * turn in it, so the per-session loop below would return early and the first message in a new
     * room showed no sign of anything happening until the page was reloaded.
     */
    if (roomChatId) {
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let inFlight = false;
      /** A wake that came mid-request — see the one-to-one loop below. */
      let nudged = false;
      const settledHere = new Set<string>();

      const schedule = (ms: number) => {
        if (stopped) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(tick, ms);
      };
      wake.current = () => schedule(0);

      const tick = async () => {
        if (inFlight) {
          nudged = true;
          return;
        }
        inFlight = true;
        nudged = false;
        let wait = IDLE_MS;
        try {
          const { turns, ...here } = await api.roomLive(roomChatId);
          if (stopped) {
            inFlight = false;
            return;
          }
          setRunning({ ...here, jobs: here.jobs ?? [] });
          // Replaced whole rather than extended: every poll carries each turn's steps in full, so
          // merging would double them. A room's turns come with no cursor, since nothing is asked "since": none is kept.
          const atWork = turns.map((turn) => ({ ...turn, cursor: 0 }));
          // Before the list is replaced: a turn that was in it and is gone is held live while its answer is written out.
          readRoom(atWork);
          setLiveTurns(atWork);

          if (turns.length > 0 || pendingNow.current.length > 0) wait = streamed.current ? STREAMED_LIVE_MS : LIVE_MS;

          /**
           * A turn that has just left the running list has finished, so the transcript is refetched
           * — once per turn, because the transcript is what a finished turn is drawn from and a
           * refetch per poll would reload the room every second for as long as the tab is open.
           */
          const runningIds = new Set(turns.map((turn) => turn.id));
          for (const id of seenRunning.current) {
            if (!runningIds.has(id) && !settledHere.has(id)) {
              settledHere.add(id);
              void queryClient.invalidateQueries({ queryKey: ["transcript", "room", roomChatId] });
              void queryClient.invalidateQueries({ queryKey: ["sessions"] });
            }
          }
          seenRunning.current = runningIds;

          /**
           * That nobody started on it is **not** an error in a room: a message that addresses nobody is answered by
           * nobody, which is most of what gets typed in a group chat. It waits only to be read back, so one still
           * waiting was in a read that was lost, and the room is read again.
           */
          if (waitedOut(false)) void queryClient.invalidateQueries({ queryKey: ["transcript", "room", roomChatId] });
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            inFlight = false;
            // Deleted while it is open here: read again, the room says that it is gone (`useRoom`).
            return void queryClient.invalidateQueries({ queryKey: ["rooms", roomChatId], exact: true });
          }
        }
        inFlight = false;
        schedule(nudged ? 0 : visible.current ? wait : Math.max(wait, HIDDEN_MS));
      };

      void tick();
      return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        wake.current = () => {};
      };
    }

    if (!sessionId) {
      setStartedHere(false);
      return;
    }

    // Anything sent a moment ago, before this mount existed.
    const carried = justSent.get(sessionId);
    justSent.delete(sessionId);
    const fresh = carried !== undefined && Date.now() - carried.at < 60_000;
    setStartedHere(fresh);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    drawCarried(fresh ? carried.sent : [], { add: addPending, taken, drop: dropPending, refused: setStartError, shown: () => !stopped });
    const schedule = (ms: number) => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };
    /**
     * Poll now.
     *
     * Sending into a conversation that already has a URL does not restart this effect, so without a
     * nudge the first sign of the turn would arrive on the idle schedule — four seconds of a message
     * sitting there with nothing happening, which is exactly the impression the old chat gave.
     */
    wake.current = () => schedule(0);

    /**
     * One tick at a time: a nudge that arrived mid-request would otherwise fork the loop in two.
     *
     * Kept rather than dropped, though. It asks about something newer than the request in flight — a send that
     * has just landed — and dropped, the answer waited a whole interval behind a request that went out too soon.
     */
    let inFlight = false;
    let nudged = false;

    const tick = async () => {
      if (inFlight) {
        nudged = true;
        return;
      }
      inFlight = true;
      nudged = false;
      let wait = IDLE_MS;
      try {
        const { turn, newer, over, ...here } = await api.live(
          sessionId,
          cursor.current.seq,
          cursor.current.turnId || undefined,
        );
        if (stopped) {
          inFlight = false;
          return;
        }
        setRunning({ ...here, jobs: here.jobs ?? [] });

        void readBeside(queryClient, sessionId, settled.current, newer);

        /**
         * A turn this client has not been following: the one it was following is over, whether or not a poll caught
         * it finished. A message the turn never read starts the next one the moment it ends, so this can come
         * between two polls; without a refetch the answer just written was in neither the history nor the live slot
         * until the tab was focused again.
         */
        const before = cursor.current.turnId;
        if (turn && turn.id !== before && before && !settled.current.has(before)) {
          settled.current.add(before);
          void queryClient.invalidateQueries({ queryKey: ["transcript", sessionId] });
          void queryClient.invalidateQueries({ queryKey: notesKey(sessionId) });
        }
        if (turn) cursor.current = { turnId: turn.id, seq: turn.cursor };
        else if (over) cursor.current = { turnId: over.id, seq: over.cursor };
        setFollowed((was) => follow(was, turn, Date.now()));

        // The agent rewrote its plan: the strip above the composer reads it again now, not when the turn ends (0.8.0).
        if (turn?.steps.some((step) => step.kind === "tool_done" && step.name === "notes")) {
          void queryClient.invalidateQueries({ queryKey: notesKey(sessionId) });
        }

        // Fast while something is happening, and fast while waiting for something to start.
        if (turn?.status === "running" || pendingNow.current.length > 0) wait = streamed.current ? STREAMED_LIVE_MS : LIVE_MS;

        /**
         * A turn that has just ended, folded into the history exactly once.
         *
         * Once, because the transcript is what the finished turn is then rendered from, and a refetch
         * per poll would reload the whole conversation every second for as long as the tab is open.
         */
        // Before the history is asked for it: an ended turn's answer still to write out is held live (`useRevealing`).
        readForReveal(turn);
        const ended = turn && turn.status !== "running" ? turn.id : over?.id;
        if (ended && !settled.current.has(ended)) {
          settled.current.add(ended);
          void readEnded(queryClient, sessionId, ended, !before);
        }

        // Sent, but nothing is running and nothing was recorded. Say so rather than spin. A side question's answer is a
        // turn only once it is written, up to a minute after it was asked: the daemon says one is in flight (`aside`).
        // And what waits for its turn, where every agent's place is taken for a while (`waiting`).
        if (waitedOut(turn?.status === "running" || here.aside === true || here.waiting !== undefined)) {
          setStartError(
            new Error(
              "Nouride took the message, but no agent started on it: check which agent answers this chat on the Agents page",
            ),
          );
        }
      } catch (err) {
        // A poll that fails is not an error worth showing: the next one is 700ms away, and a daemon
        // being restarted under a tab that is open would otherwise fill the screen with notices. A
        // 404 is different — the conversation is gone — and stops the loop.
        if (err instanceof ApiError && err.status === 404) {
          inFlight = false;
          return;
        }
      }
      inFlight = false;
      schedule(nudged ? 0 : visible.current ? wait : Math.max(wait, HIDDEN_MS));
    };

    void tick();
    return () => {
      stopped = true;
      wake.current = () => {};
      if (timer) clearTimeout(timer);
    };
    /**
     * `roomChatId` is in here, and leaving it out was a real bug.
     *
     * A room has no session id until an agent has taken a turn in it, so moving from one room to
     * another leaves `sessionId` `undefined` at both ends — the effect never re-ran, and the live
     * loop went on polling the room it was started for. The symptom was exact: the first message in
     * a room showed the bubble and nothing else, no working card, no steps, until the page was
     * reloaded. The daemon was reporting the running turn within two seconds the whole time.
     */
  }, [sessionId, roomChatId, chat, queryClient, readForReveal, resetReveal, readRoom, resetRoom, pendingNow, addPending, taken, dropPending, waitedOut]);

  const sendMutation = useMutation({
    mutationFn: (input: Sending) => post(input, { roomChatId, sessionId, agentId, first: () => firstChoice.current?.() }),
    // What came of a message is told of the chat it was sent from (`from`): these are the newest render's, and the chat
    // on screen by then, with a message of its own on the way, took the other's words, its error and its address.
    onSuccess: (result, { outcome, from, message, turn }) => {
      const began = { here: onScreen(from.visit), since: openedSince(from.visit) };
      turn?.taken(result.sessionId, result.messageId, result.text);
      // What was written after it goes on there: moved already behind one that waited, by the first one's answer, and
      // left where it is with a new chat opened since, which it is written in.
      outcome?.({ here: began.here, ...(turn?.into || began.since ? {} : { sessionId: result.sessionId }) });
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
      // What had come back on Helpers and waited for an answer has it now: its page does not go on saying it needs one.
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      taken(message, result.messageId, result.text);
      // A room stays where it is: it is already addressed by its chat id, and there is no session to
      // navigate to — a member's session appears only once that member has taken a turn.
      if (roomChatId) {
        void queryClient.invalidateQueries({ queryKey: ["transcript", "room", result.chatId] });
        wake.current();
        return;
      }
      /**
       * Polled again now that the daemon has it. A message read into the turn at work is on that turn's record
       * by the time the send returns (`steer-accept.ts` in the engine), and the poll `send` woke went out before
       * it was — so without this the person's own message appeared a beat after the box had already emptied.
       */
      if (result.sessionId === (turn?.into ?? from.sessionId)) {
        wake.current();
        return;
      }
      // A new conversation, or the same chat with a different agent. Carry the message across the
      // route change so it does not blink out of existence.
      justSent.set(result.sessionId, { sent: carriedOn(turn, message, result), at: Date.now() });
      onSession(result.sessionId, result.agentId, began);
    },
    // Refused: no turn comes to clear the message drawn as sent. It stayed, with the chat held as busy and a question's
    // choices held, until the wait for a turn to start ran out; the error says what happened.
    onError: (error, { outcome, from, message, turn }) => {
      dropPending(message);
      turn?.refused(error);
      // `sent` below is the latest send's alone: an earlier one refused put its words back with no reason said.
      if (onScreen(from.visit)) setStartError(error);
      // One that waited has its conversation: its words go back to that one's box, and it may be on screen there.
      outcome?.({ here: onScreen(from.visit) || turn?.one.shown?.() === true, error, ...(turn?.into ? { sessionId: turn.into } : {}) });
    },
  });

  const send = useCallback(
    (text: string, more: SentWith = {}) => {
      const trimmed = text.trim();
      const files = more.files?.length ?? 0;
      // A message may be nothing but files — the same rule the daemon applies.
      if (!trimmed && files === 0) return;
      setStartError(null);
      const drawn = { ...wordsAndFiles(trimmed, files), answers: more.answers ?? null };
      const message = addPending(drawn);
      const turn = !roomChatId && !sessionId ? joinBeginning(visit, drawn) : undefined;
      sendMutation.mutate({ ...more, text: trimmed, message, turn, from: { visit, sessionId } });
      wake.current();
    },
    [sendMutation, addPending, roomChatId, sessionId, visit],
  );
  /** The last message sent, while the chat it was sent from is the one on screen. */
  const sent = sendMutation.variables && sameChat(visit, sendMutation.variables.from.visit) ? sendMutation : undefined;

  /**
   * The chat to stop in.
   *
   * A room is addressed by its own id and may have no session at all yet, so the room id comes
   * first — without it the stop button on the first turn of a new room had nothing to send.
   */
  const working = (roomChatId ? liveTurns : live ? [live] : []).filter((turn) => turn.status === "running").map((turn) => turn.id);
  const stops = useStops({ chatId: roomChatId ?? transcript?.session?.chatId ?? live?.chatId, working, jobs: running.jobs, looked: () => wake.current() });

  return {
    session: transcript?.session ?? null,
    turns: roomChatId ? room.history : shown.history,
    earlier: transcript?.earlier ?? [],
    events: [...(transcript?.events ?? [])].sort((a, b) => a.at - b.at),
    messages: transcript?.messages ?? [],
    older,
    liveTurns: roomChatId ? room.live : shown.live,
    reveals: roomChatId ? room.say : reveals,
    jobs: running.jobs,
    jobsRead: running !== NOTHING_RUNNING,
    elsewhere: running.elsewhere ?? 0,
    pending,
    startedHere,
    /**
     * Something is running here.
     *
     * A room's answer comes from its own feed, not from `live` — which the room loop never sets, so
     * the composer's stop button and the "busy" styling were dead in a room and the send button
     * stayed enabled while two agents worked.
     */
    busy:
      working.length > 0 ||
      sent?.isPending === true ||
      pending.length > 0,
    loading: read.isLoading,
    current: sent?.isPending === true || (read.isFetchedAfterMount && read.isSuccess),
    streaming,
    error: startError ?? sent?.error ?? stops.failed,
    send,
    stop: stops.stop,
    stopWaiting: stops.stopWaiting,
  };
}
