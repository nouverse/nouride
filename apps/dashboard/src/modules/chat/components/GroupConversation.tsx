/**
 * A group from a chat app, read here: what the agents in it were asked and answered, one conversation however many of
 * our bots sit in it, and their work as it happens. Nothing is written from here — the group lives on its app, and in
 * place of the box to write in, a note says so.
 *
 * A group can be pinned to Chats, in this browser, to keep it with the conversations.
 */

import { Fragment, useRef } from "react";
import { useQueries } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Pin, PinOff } from "lucide-react";
import type { ChatListGroup, ChatTurn, LiveTurn } from "@nouride/wire";
import { GroupAvatar } from "@/commons/components/chat/Avatars";
import { KeepsPlace } from "@/commons/components/chat/KeepsPlace";
import { BETWEEN_MESSAGES } from "@/commons/components/chat/MessageRow";
import { OlderLine } from "@/commons/components/chat/OlderLine";
import { Messages } from "@/commons/components/chat/Messages";
import { PlatformTag } from "@/commons/components/chat/PlatformBadge";
import { ReadOnlyNote } from "@/commons/components/chat/ReadOnlyNote";
import { RoomLine } from "@/commons/components/chat/PersonMessage";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { EmptyState } from "@/commons/components/ui/ui";
import { useEndFirst } from "@/commons/hooks/use-end-first";
import { useCopyShown, useFromDevice } from "@/commons/hooks/use-from-device";
import { FromDevice } from "@/commons/components/chat/FromDevice";
import { useGoingUp, useOlderTurns } from "@/commons/hooks/use-older-turns";
import { useStickyScroll } from "@/commons/hooks/use-sticky-scroll";
import { api } from "@/commons/lib/api";
import { platformName, roomWord } from "@/commons/lib/platform";
import { cn } from "@/commons/lib/utils";
import type { ChatListData } from "../hooks/use-chat-list";
import { usePinnedGroups } from "../hooks/use-pinned";
import { groupKey } from "../lib/chat-list";
import { groupStream, readTags, type GroupEntry } from "@/commons/lib/group-stream";
import { lastSaid, saidInRoom, saidInTurn } from "@/commons/lib/said";
import { HEADER, HEADER_BUTTON } from "./AgentHeader";
import { groupName } from "./ListRows";
import { NoConversation } from "./NoConversation";
import { LiveTurnView, TurnView } from "@/commons/components/chat/Turn";
import { DayLine } from "@/commons/components/chat/DayLine";
import { useStreamMarks } from "@/commons/hooks/use-stream-marks";
import { lineMarked, turnMarked } from "@/commons/lib/stream-marks";

const saidIn = (entry: GroupEntry) => (entry.kind === "message" ? [saidInRoom(entry.message)] : saidInTurn(entry.turn, { asks: entry.showPrompt, over: !entry.live }));

/** What this browser had read of the group as it was opened, and the row that is marked by what is read here (`use-stream-marks.ts`). */
interface Read {
  lastSeen?: number;
  readAs?: string;
}

export function GroupConversation({ platform, chatId, data, ...read }: { platform: string; chatId: string; data: ChatListData } & Read) {
  const group = data.list.data?.groups.find((one) => one.platform === platform && one.chatId === chatId);
  if (!group) {
    return (
      <NoConversation>
        {data.list.isPending ? (
          <div className="mx-auto w-full max-w-3xl p-6">
            <ListLoading count={3} />
          </div>
        ) : (
          <EmptyState pose="confused" title="This group is not here any more" description="No agent has talked in it lately, or it was left. Pick another from Groups." />
        )}
      </NoConversation>
    );
  }
  return <GroupView group={group} data={data} {...read} />;
}

type ViewProps = { group: ChatListGroup; data: ChatListData } & Read;

/** The group, drawn as soon as what this device keeps of each agent's side of it is on the page (`use-from-device.ts`). */
function GroupView(props: ViewProps) {
  const drawn = useFromDevice(props, props.group.sessions.map(({ sessionId }) => ({ sessionId })));
  return drawn ? <GroupHere {...drawn} /> : null;
}

function GroupHere({ group, data, lastSeen, readAs }: ViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const [pinned, togglePin] = usePinnedGroups();
  const key = groupKey(group);
  const isPinned = pinned.includes(key);
  const app = platformName(group.platform);
  const name = groupName(group);

  // Each agent's side of the group, asked again while one works there; the turn at work, from its live feed.
  const transcripts = useQueries({
    queries: group.sessions.map((session) => ({
      queryKey: ["transcript", session.sessionId],
      queryFn: () => api.transcript(session.sessionId),
      refetchOnMount: "always" as const,
      refetchInterval: group.working ? 3_000 : 15_000,
    })),
  });
  const lives = useQueries({
    queries: group.sessions.map((session) => ({
      queryKey: ["group-live", session.sessionId],
      queryFn: () => api.live(session.sessionId, 0),
      enabled: group.working,
      refetchInterval: group.working ? 1_500 : false,
    })),
  });
  const { whole, older } = useOlderTurns(key, group.sessions.map(({ sessionId }, at) => ({ place: { sessionId }, newest: transcripts[at]?.data })));
  // A tag in what was said there, read as the agent it tags: `<@1001…>` on Discord is `@Nexa` here (`readTags`).
  const untag = readTags(group.tags, data.nameOf);
  const turns: ChatTurn[] = whole.flatMap((side) => side?.turns ?? []).map((turn) => ({ ...turn, prompt: untag(turn.prompt), reply: untag(turn.reply) }));
  // What people said there, kept by each of our bots' connections: one line once, whichever kept it (`groupStream`).
  const said = whole.flatMap((side) => side?.messages ?? []).map((message) => ({ ...message, text: untag(message.text) }));
  const running = lives.flatMap((query) => (group.working && query.data?.turn?.status === "running" ? [{ ...query.data.turn, reply: untag(query.data.turn.reply ?? "") } as LiveTurn] : []));
  // Each agent's side begins at a time of its own: what is from before the last of them would stand there unanswered.
  const began = older.left ? older.from! : 0;
  const stream = groupStream(turns, running, said).filter((entry) => entry.at >= began);
  const loading = transcripts.some((query) => query.isPending);
  // Read since it was opened: until then it is as this page last had it (`use-stream-marks.ts`).
  const loaded = transcripts.every((query) => query.isFetchedAfterMount && query.isSuccess);

  const scroll = useStickyScroll({ container: scrollRef, content: streamRef, resetKey: key });
  const entries = stream.map((entry) => (entry.kind === "turn" ? turnMarked(entry.turn, entry.at, entry.live) : lineMarked(entry.at)));
  const { days, unread } = useStreamMarks(entries, lastSeen, { away: scroll.left, scope: key, loaded, readAs });
  const { from, rest } = useEndFirst(key, loading ? [] : stream);
  useGoingUp(older, { box: scrollRef, away: scroll.left, lastSeen, rest });
  const newFrom = (index: number) => (unread?.index === index ? unread.count : undefined);

  const copy = useCopyShown(group.sessions.map((session) => ["transcript", session.sessionId]));
  const agentsHere = group.agents.map(data.nameOf).join(", ");
  const people = group.people === 1 ? "1 person" : `${group.people} people`;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden" data-copy={copy ? "" : undefined}>
      <header className={HEADER}>
        <Link to="/chat" className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px] md:hidden" aria-label="Back to chats">
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
        <GroupAvatar name={name} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 pl-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 truncate font-display text-lg font-medium tracking-tight text-base-content">{name}</h2>
            <span className="hidden shrink-0 items-center gap-1.5 sm:flex">
              <PlatformTag platform={group.platform}>{`${app} ${roomWord(group.platform)}`}</PlatformTag>
              <PlatformTag>Read-only</PlatformTag>
            </span>
          </div>
          <p className="truncate text-xs text-base-content/65">
            <span className="sm:hidden">Read-only · {app} · </span>
            {copy ? <FromDevice copy={copy} /> : group.agents.length > 0 ? `Agents here: ${agentsHere}` : "No agent here yet"}
            {!copy && group.people > 0 ? ` · ${people}` : ""}
          </p>
        </div>
        <button type="button" aria-pressed={isPinned} className={cn(HEADER_BUTTON, isPinned && "bg-secondary/10 text-secondary")} aria-label={isPinned ? "Unpin from Chats" : "Pin to Chats"} onClick={() => togglePin(key)}>
          {isPinned ? <PinOff size={17} aria-hidden="true" /> : <Pin size={17} aria-hidden="true" />}
          <span className="max-sm:hidden">{isPinned ? "Unpin" : "Pin to Chats"}</span>
        </button>
      </header>

      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 sm:px-6">
        {/*
          One element from the first paint, loading or not: the sticky scroll watches it from mount. Drawn only once the
          transcript came, it was never watched, and a group with more than a screen of history opened at its oldest
          line (live on the box: a Discord channel at 09:20 when its last word was at 10:11).
        */}
        <div ref={streamRef} data-stream="" className={cn("mx-auto w-full max-w-3xl py-6", !loading && stream.length === 0 ? "my-auto" : BETWEEN_MESSAGES)}>
          {loading ? (
            <ListLoading count={3} />
          ) : stream.length === 0 ? (
            <EmptyState pose="sleeping" title="Nothing said here yet" description={`What people say in this ${roomWord(group.platform)} on ${app}, and what the agents answer, shows here.`} />
          ) : (
            <>
            <OlderLine older={older} />
            <KeepsPlace box={scrollRef} first={`${older.left} ${stream[from]?.key}`} onKept={scroll.kept}>
            <Messages last={lastSaid(stream, saidIn)}>
            {/* People on the left under their names: in a group on a chat app, none of it is the reader's own. */}
            {/* And a line where each day begins, in the reader's own time zone (`day-lines.ts`). */}
            {stream.map((entry, index) =>
              index < from ? null : (
                <Fragment key={entry.key}>
                  {days[index] ? <DayLine label={days[index]} /> : null}
                  {entry.kind === "message" ? (
                    <RoomLine message={entry.message} />
                  ) : entry.live ? (
                    <LiveTurnView turn={entry.turn as LiveTurn} sessionId={entry.turn.sessionId ?? ""} showPrompt={entry.showPrompt} asker={entry.turn.senderName ?? ""} unread={newFrom(index)} />
                  ) : (
                    <TurnView turn={entry.turn} sessionId={entry.turn.sessionId ?? ""} showPrompt={entry.showPrompt} asker={entry.turn.senderName ?? ""} unread={newFrom(index)} />
                  )}
                </Fragment>
              ),
            )}
            {stream.every((entry) => entry.kind === "message") && !older.left ? <p className="text-center text-xs text-base-content/65">No agent has said anything here yet.</p> : null}
            </Messages>
            </KeepsPlace>
            </>
          )}
        </div>
      </div>

      <ReadOnlyNote platform={group.platform} kind={roomWord(group.platform)} />
    </div>
  );
}
