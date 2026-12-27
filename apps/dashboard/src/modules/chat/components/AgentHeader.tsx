/**
 * The bar over a conversation with one agent: its cat, its name, what it is doing now, the model and effort this
 * conversation is answered with (`ChatChoice`) and the artifacts it made (`ChatArtifacts`), its History, a new chat with
 * it, and a menu with what is done to this conversation as a whole. On a phone a way back to the list comes first, and
 * the bar keeps only the agent, its artifacts, its CLI's use once it is high, and More, whose sheet holds the rest
 * (`ConversationMore`); each button a finger's size and named for whoever cannot see it. A bar too narrow in a wide
 * window (the chat beside what is open) keeps its agent's name and state whole the same way: its buttons lose their
 * words, then History and a new chat go to More (`useBarFit`). Where even that is too narrow, the state's pill is cut
 * short in its own place and covers nothing.
 *
 * A private chat on a chat app says where it lives and that it is read here, in the words beside the name.
 */

import { useRef } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, History, Plus } from "lucide-react";
import type { Look } from "@/commons/cat/look";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { ChatStatus } from "@/commons/components/chat/ChatStatus";
import type { ConversationNow } from "@/commons/components/chat/Conversation";
import { PlatformTag } from "@/commons/components/chat/PlatformBadge";
import { platformName } from "@/commons/lib/platform";
import { cn } from "@/commons/lib/utils";
import { useWide } from "@/commons/hooks/use-wide";
import { useBarFit } from "../hooks/use-bar-fit";
import { ChatArtifacts } from "./ChatArtifacts";
import { ConversationMore } from "./ConversationMore";
import { ChatChoice, type FirstChoice } from "@/commons/components/chat/ChatChoice";
import { LimitRing } from "@/commons/components/chat/LimitRing";

/** A conversation's bar: an agent's, a room's, a group's. */
export const HEADER = "z-20 flex h-[4.25rem] shrink-0 items-center gap-1.5 border-b border-base-content/[0.08] bg-base-100/80 px-2 backdrop-blur-xl sm:gap-2.5 sm:px-5";
/** A header's button: a word beside its icon from a phone's width up, the icon alone on a phone. */
export const HEADER_BUTTON = "btn btn-ghost h-11 min-h-11 gap-1.5 rounded-[14px] px-3 text-[13px] font-semibold text-base-content/80 hover:bg-base-content/[0.06] max-sm:w-11 max-sm:px-0 sm:h-9 sm:min-h-9";
/** The words of the bar's buttons, and the buttons without them, once the bar has no room for both (`useBarFit`). */
const WORD = "max-sm:hidden bar-icons:hidden";
const SQUARE = "bar-icons:w-11 bar-icons:px-0 sm:bar-packed:w-9";
/**
 * The pills beside the name (the chat's app, Read-only) by the same rule, and the words that stand for them under
 * the name where they are put away: beside it, they keep their width and would take the name's.
 */
const TAGS = "flex shrink-0 items-center gap-1.5 max-sm:hidden bar-icons:hidden";
const TAGS_SAID = "sm:hidden bar-icons:inline";

export function AgentHeader({
  agentId,
  name,
  look,
  status,
  sessionId,
  title,
  readOnly,
  gone,
  starts,
  history,
  notes,
  choice,
  onDelete,
  deleting,
}: {
  agentId: string;
  name: string;
  look: Look | undefined;
  /** What it is doing, and a longer tail of it for where there is room ("in the background"). */
  status: ConversationNow["status"];
  sessionId: string | undefined;
  /** What the conversation is called, where that is the reader's to change (`ConversationMore`). */
  title?: string;
  /** A private chat on a chat app: read here, answered there. */
  readOnly?: { platform: string };
  /** The agent was deleted: its chats are read, and no new one is begun. */
  gone?: boolean;
  /** Whether a new chat with it is offered: not where it was deleted, nor to an account that only looks. */
  starts: boolean;
  /** History's drawer, drawn by the conversation's pane under this bar; its toggle is here. */
  history: { open: boolean; toggle: () => void };
  /** The work notes drawer's toggle; absent where there are none to show. */
  notes?: { open: boolean; count: number; toggle: () => void };
  /**
   * A new conversation's pick of a model and an effort, kept by its page until the first message. Absent where the
   * reader cannot write here: an account that only reads, a chat that lives on a chat app.
   */
  choice?: { first: FirstChoice; onFirst: (next: FirstChoice) => void };
  /** Absent for an account that only looks. */
  onDelete?: (() => void) | undefined;
  deleting: boolean;
}) {
  // A phone's bar keeps the way back, the agent, its artifacts and More, which holds the rest (`ConversationMore`).
  const wide = useWide();
  const head = useRef<HTMLElement>(null);
  /** A wide window's bar with no room for all of it: History and a new chat are rows of More. */
  const packed = useBarFit(head) === "packed" && wide;

  return (
    <header ref={head} className={cn(HEADER, "sm:data-[fit=packed]:gap-1.5 sm:data-[fit=packed]:px-3")}>
      <Link to="/chat" className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px] md:hidden" aria-label="Back to chats">
        <ChevronLeft size={22} aria-hidden="true" />
      </Link>
      {/* Its cat and its name lead to it on the Agents page, opened there: what it is, with its page one press on.
          A deleted agent has no page to lead to. The cat's link is the name's twice over, so it is the name's alone
          to a keyboard and a screen reader. */}
      {look ? (
        gone ? (
          <AgentAvatar look={look} name={name} size="sm" />
        ) : (
          <Link to="/agents" search={{ agent: agentId }} tabIndex={-1} aria-hidden="true" className="shrink-0 rounded-2xl transition-opacity hover:opacity-80" data-agent-link="face">
            <AgentAvatar look={look} name={name} size="sm" />
          </Link>
        )
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pl-1 bar-packed:pl-0">
        <div className="flex min-w-0 items-center gap-2">
          {/* Cut short only where the bar has put away all it can: whole on a pointer's rest. */}
          <h2 className="min-w-0 truncate font-display text-lg font-medium tracking-tight text-base-content" title={name} data-fit-whole="">
            {gone ? (
              name
            ) : (
              <Link to="/agents" search={{ agent: agentId }} className="rounded-md hover:underline" data-agent-link="name">
                {name}
              </Link>
            )}
          </h2>
          {gone ? (
            <span className={TAGS} data-header-tags="">
              <PlatformTag>Read-only</PlatformTag>
            </span>
          ) : readOnly ? (
            <span className={TAGS} data-header-tags="">
              <PlatformTag platform={readOnly.platform}>{`${platformName(readOnly.platform)} chat`}</PlatformTag>
              <PlatformTag>Read-only</PlatformTag>
            </span>
          ) : null}
        </div>
        <p className="flex min-w-0 items-center gap-1 text-xs font-semibold text-base-content/65">
          {gone ? <span className={TAGS_SAID}>Read-only · </span> : readOnly ? <span className={cn(TAGS_SAID, "truncate")} data-header-said="">Read-only · {platformName(readOnly.platform)}</span> : null}
          <ChatStatus status={status} className={readOnly && !gone ? "bar-icons:hidden" : undefined} />
        </p>
      </div>

      {/* A phone's More has the ring as a row whatever it is at, so there a packed bar goes without it. */}
      {!gone ? <LimitRing agentId={agentId} name={name} buttonClassName={cn(HEADER_BUTTON, SQUARE, !wide && "bar-packed:hidden")} onlyHigh={!wide} /> : null}
      {sessionId ? <ChatArtifacts sessionId={sessionId} agentId={agentId} name={name} buttonClassName={cn(HEADER_BUTTON, SQUARE)} wordClassName={WORD} /> : null}
      {wide && choice && !readOnly && !gone ? <ChatChoice agentId={agentId} name={name} sessionId={sessionId} first={choice.first} onFirst={choice.onFirst} buttonClassName={cn(HEADER_BUTTON, SQUARE)} /> : null}
      {wide ? (
        <>
          <button type="button" className={cn(HEADER_BUTTON, "bar-packed:hidden", SQUARE, history.open && "bg-secondary/10 text-secondary")} aria-expanded={history.open} aria-label={`${name}'s conversations`} onClick={history.toggle}>
            <History size={17} aria-hidden="true" />
            <span className={WORD}>History</span>
          </button>
          {starts ? (
            <Link to="/chat" search={{ agent: agentId }} className={cn(HEADER_BUTTON, "bar-packed:hidden", SQUARE)} aria-label={`New chat with ${name}`}>
              <Plus size={17} aria-hidden="true" />
              <span className={WORD}>New chat</span>
            </Link>
          ) : null}
        </>
      ) : null}
      <ConversationMore
        agentId={agentId}
        name={name}
        sessionId={sessionId}
        {...(title !== undefined ? { title } : {})}
        readOnly={Boolean(readOnly)}
        gone={gone}
        starts={starts}
        history={history}
        packed={packed}
        {...(notes ? { notes } : {})}
        {...(choice ? { choice } : {})}
        onDelete={onDelete}
        deleting={deleting}
        buttonClassName={HEADER_BUTTON}
      />
    </header>
  );
}
