/**
 * The bar over a conversation with one agent: its cat, its name, what it is doing now, the model and effort this
 * conversation is answered with (`ChatChoice`), its History, a new chat with it, and a menu with what is done to this
 * conversation as a whole. On a phone a way back to the list comes first, and the
 * buttons keep their icons only, each a finger's size and named for whoever cannot see it.
 *
 * A private chat on a chat app says where it lives and that it is read here, in the words beside the name.
 */

import { Link } from "@tanstack/react-router";
import { ChevronLeft, Ellipsis, History, NotebookPen, Plus, Trash2 } from "lucide-react";
import type { Look } from "@/commons/cat/look";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { STATUS_TONES } from "@/commons/components/chat/Conversation";
import { PlatformTag } from "@/commons/components/chat/PlatformBadge";
import { useConfirm } from "@/commons/components/ui/confirm";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { platformName } from "@/commons/lib/platform";
import { cn } from "@/commons/lib/utils";
import { DELETE_CONVERSATION } from "../lib/history";
import { ActivePageItems } from "./ActivePage";
import { ChatChoice, type FirstChoice } from "@/commons/components/chat/ChatChoice";

/** A header's button: a word beside its icon from a phone's width up, the icon alone on a phone. */
export const HEADER_BUTTON = "btn btn-ghost h-11 min-h-11 gap-1.5 rounded-[14px] px-3 text-[13px] font-semibold text-base-content/80 hover:bg-base-content/[0.06] max-sm:w-11 max-sm:px-0 sm:h-9 sm:min-h-9";
/**
 * Narrower than a phone's header is wide for its words: the header's own width decides (`@container/head`), not the
 * window's. Beside a page on a laptop the chat is a phone's width in a wide window, and its buttons kept their words,
 * pushed the agent's name out and ran off its edge.
 */
const NARROW_HIDDEN = "max-sm:hidden @max-2xl/head:hidden";
const NARROW_SQUARE = "@max-2xl/head:w-11 @max-2xl/head:px-0";
/**
 * The pills beside the name (the chat's app, Read-only) by the same rule, and the words that stand for them under
 * the name where they are put away. They went by the window's width: beside a page, in a header 400 px wide, the
 * pills stayed, kept their width, and took the agent's name out of a read-only chat's header.
 */
const WIDE_ONLY = "hidden shrink-0 items-center gap-1.5 @2xl/head:flex";
const NARROW_ONLY = "@2xl/head:hidden";

export function AgentHeader({
  agentId,
  name,
  look,
  status,
  sessionId,
  readOnly,
  gone,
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
  status: { words: string; more?: string; tone: keyof typeof STATUS_TONES };
  sessionId: string | undefined;
  /** A private chat on a chat app: read here, answered there. */
  readOnly?: { platform: string };
  /** The agent was deleted: its chats are read, and no new one is begun. */
  gone?: boolean;
  /** History's drawer, drawn by the conversation's pane under this bar; its toggle is here. */
  history: { open: boolean; toggle: () => void };
  /** The work notes drawer's toggle; absent where there are none to show. */
  notes?: { open: boolean; count: number; toggle: () => void };
  /**
   * A new conversation's pick of a model and an effort, kept by its page until the first message. Absent where the
   * reader cannot write here: an account that only reads, a chat that lives on a chat app.
   */
  choice?: { first: FirstChoice; onFirst: (next: FirstChoice) => void };
  onDelete: () => void;
  deleting: boolean;
}) {
  const { ask, dialog } = useConfirm();

  return (
    <header className="@container/head z-20 flex h-[4.25rem] shrink-0 items-center gap-1.5 border-b border-base-content/[0.08] bg-base-100/80 px-2 backdrop-blur-xl sm:gap-2.5 sm:px-5">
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
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pl-1">
        <div className="flex min-w-0 items-center gap-2">
          {/* Cut short on a narrow phone, where the buttons take the row: whole on a pointer's rest. */}
          <h2 className="min-w-0 truncate font-display text-lg font-medium tracking-tight text-base-content" title={name}>
            {gone ? (
              name
            ) : (
              <Link to="/agents" search={{ agent: agentId }} className="rounded-md hover:underline" data-agent-link="name">
                {name}
              </Link>
            )}
          </h2>
          {gone ? (
            <span className={WIDE_ONLY} data-header-tags="">
              <PlatformTag>Read-only</PlatformTag>
            </span>
          ) : readOnly ? (
            <span className={WIDE_ONLY} data-header-tags="">
              <PlatformTag platform={readOnly.platform}>{`${platformName(readOnly.platform)} chat`}</PlatformTag>
              <PlatformTag>Read-only</PlatformTag>
            </span>
          ) : null}
        </div>
        <p className={cn("truncate text-xs font-semibold", STATUS_TONES[status.tone])} title={`${status.words}${status.more ?? ""}`}>
          {gone ? <span className={NARROW_ONLY}>Read-only · </span> : readOnly ? <span className={NARROW_ONLY} data-header-said="">Read-only · {platformName(readOnly.platform)}</span> : null}
          <span className={readOnly && !gone ? "@max-2xl/head:hidden" : undefined}>
            {status.words}
            {status.more ? <span className="max-sm:hidden">{status.more}</span> : null}
          </span>
        </p>
      </div>

      {choice && !readOnly && !gone ? <ChatChoice agentId={agentId} name={name} sessionId={sessionId} first={choice.first} onFirst={choice.onFirst} buttonClassName={cn(HEADER_BUTTON, NARROW_SQUARE)} /> : null}
      <button type="button" className={cn(HEADER_BUTTON, NARROW_SQUARE, history.open && "bg-secondary/10 text-secondary")} aria-expanded={history.open} aria-label={`${name}'s conversations`} onClick={history.toggle}>
        <History size={17} aria-hidden="true" />
        <span className={NARROW_HIDDEN}>History</span>
      </button>
      {gone ? null : (
        <Link to="/chat" search={{ agent: agentId }} className={cn(HEADER_BUTTON, NARROW_SQUARE)} aria-label={`New chat with ${name}`}>
          <Plus size={17} aria-hidden="true" />
          <span className={NARROW_HIDDEN}>New chat</span>
        </Link>
      )}
      {notes || sessionId ? (
        <DropdownMenu
          trigger={<Ellipsis size={17} aria-hidden="true" />}
          triggerClassName={cn(HEADER_BUTTON, "w-11 px-0 sm:w-9")}
          ariaLabel="More for this conversation"
          width={240}
          menuClassName="rounded-2xl border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft"
        >
          {(close) => (
            <>
              {sessionId ? <ActivePageItems sessionId={sessionId} agentId={agentId} close={close} /> : null}
              {notes ? (
                <li>
                  <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" onClick={() => { close(); notes.toggle(); }}>
                    <NotebookPen size={16} aria-hidden="true" />
                    {notes.open ? "Hide work notes" : notes.count > 0 ? `Work notes · ${notes.count} ${notes.count === 1 ? "task" : "tasks"}` : "Work notes"}
                  </button>
                </li>
              ) : null}
              {sessionId ? (
                <li>
                  <button
                    type="button"
                    className="min-h-11 gap-3 rounded-xl text-sm text-error"
                    disabled={deleting}
                    onClick={async () => {
                      close();
                      const confirmed = await ask(DELETE_CONVERSATION);
                      if (confirmed) onDelete();
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" /> Delete conversation
                  </button>
                </li>
              ) : null}
            </>
          )}
        </DropdownMenu>
      ) : null}

      {dialog}
    </header>
  );
}
