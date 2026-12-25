/**
 * The pane: what a person opens from a conversation to look at beside it. From a laptop's width up it is a column at
 * the conversation's right, the line between them setting how wide the chat stands (`SideDivider`); below that it is
 * the whole screen, with the way back to the chat in its bar and the conversation's chat over it (`PageChat`).
 *
 * It knows nothing of what it shows. The page that holds it gives it **kinds**, each a component that draws one thing
 * of that kind by its id and hands the pane four things (`PaneFrame`): its title, its pages, the body for the page
 * that is open, and its own buttons. The pane draws the bar they stand in (the title, ‹ 1 / n › through the pages, the
 * kind's buttons, close), and says "Changed by … just now" when what is open was written again. And it says what it
 * has open to its conversation, for the agent to be told with the next message written there (`open.ts`).
 */

import { createContext, useContext, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, FileQuestion, MessageCircle, X } from "lucide-react";
import { EmptyState } from "@/commons/components/ui/ui";
import { useWide } from "@/commons/hooks/use-wide";
import { canWrite, useMe } from "@/commons/lib/session";
import { cn } from "@/commons/lib/utils";
import { paneValue, type PaneOpen } from "./address";
import { PlayedAtContext, usePaneReport } from "./open";
import { PageChat, type ChatFoot } from "./PageChat";
import { usePageChatState, useUnseen } from "./use-page-chat";

/** A kind of thing the pane shows: it draws one by its id, inside a `PaneFrame`. */
export type PaneKind = ComponentType<{ id: string }>;

/** Beside the conversation, or the whole screen. */
export type PaneMode = "beside" | "full";

interface PaneHeld {
  open: PaneOpen;
  mode: PaneMode;
  /** The conversation it was opened from. */
  from: string;
  onOpen: (open: PaneOpen) => void;
  onClose: () => void;
  /** To that conversation, to write there: its box where the pane stands beside it, the chat over the whole screen. */
  toChat?: (() => void) | undefined;
}

const PaneContext = createContext<PaneHeld | null>(null);

/** What the pane holds, for the kind drawn in it: how it stands, the conversation, and the ways to another page and out. */
export function usePane(): PaneHeld {
  const held = useContext(PaneContext);
  if (!held) throw new Error("a pane's kind is drawn inside the pane");
  return held;
}

/** How long "just now" is said of a change. */
const JUST_NOW_MS = 60_000;

/** Whether `at` was within the last minute, drawn again once it no longer is. */
function useJustNow(at: number | null | undefined): boolean {
  const [, drawAgain] = useState(0);
  const left = at ? at + JUST_NOW_MS - Date.now() : 0;
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => drawAgain((was) => was + 1), left);
    return () => clearTimeout(timer);
  }, [left, at]);
  return left > 0;
}

/** A button of the pane's bar, the pane's own and a kind's alike: an icon alone, or a word. */
export const PANE_ROUND = "btn btn-sm btn-square min-h-11 min-w-11 rounded-xl border border-base-content/10 bg-base-100 sm:min-h-8 sm:min-w-8";
export const PANE_PILL = "btn btn-sm min-h-11 rounded-full border border-base-content/10 bg-base-100 font-medium sm:min-h-8";

/** ‹ 1 / n ›: a step to the page before and the one after, where what is open has more than one. */
export function PanePager({ pages, at, onAt }: { pages: readonly string[]; at: string; onAt: (page: string) => void }) {
  const index = pages.indexOf(at);
  if (pages.length < 2 || index < 0) return null;
  const step = (to: number, label: string, Icon: typeof ChevronLeft, data: "data-pane-prev" | "data-pane-next") => (
    <button type="button" className="btn btn-ghost btn-sm btn-square min-h-11 min-w-9 rounded-full sm:min-h-7 sm:min-w-7" disabled={to < 0 || to >= pages.length} onClick={() => onAt(pages[to]!)} aria-label={label} title={label} {...{ [data]: "" }}>
      <Icon size={15} aria-hidden="true" />
    </button>
  );
  return (
    <div className="flex shrink-0 items-center rounded-full border border-base-content/10 bg-base-100 p-0.5" role="group" aria-label="Pages" data-pane-pager>
      {step(index - 1, "Previous", ChevronLeft, "data-pane-prev")}
      <span className="px-1 text-xs font-semibold tabular-nums text-base-content/80" aria-live="polite" data-pane-at>
        {index + 1} / {pages.length}
      </span>
      {step(index + 1, "Next", ChevronRight, "data-pane-next")}
    </div>
  );
}

export interface PaneFrameProps {
  title: string;
  /** Under the title: whose it is, what it is. */
  line?: ReactNode;
  /** Every page of what is open, each an id of its kind, the open one among them. */
  pages?: readonly string[];
  /** The kind's own buttons, in the bar. */
  buttons?: ReactNode;
  /** Who wrote what is open again while it was open, and when. */
  changed?: { by: string; at: number } | null;
  /** Whose conversation it was opened from: who the chat over the whole screen asks. Without it, no chat is drawn there. */
  chat?: { agentId: string; who: string };
  /** Marks on the pane's own element, for what reads the page (`data-…`). */
  tag?: Record<`data-${string}`, string>;
  children: ReactNode;
}

/** What a kind draws itself in: the pane's bar over its body, beside the conversation or the whole screen. */
export function PaneFrame({ title, line, pages, buttons, changed, chat, tag, children }: PaneFrameProps) {
  const pane = usePane();
  const justNow = useJustNow(changed?.at);
  const said = changed && justNow ? `Changed by ${changed.by} just now` : line;
  const name = (
    <>
      <p className="truncate text-sm font-semibold text-base-content" data-pane-title>{title}</p>
      {said ? (
        <p className="truncate text-xs text-base-content/65" data-pane-line={changed && justNow ? "changed" : ""}>
          {said}
        </p>
      ) : null}
    </>
  );
  const pager = pages ? <PanePager pages={pages} at={pane.open.id} onAt={(id) => pane.onOpen({ kind: pane.open.kind, id })} /> : null;
  if (pane.mode === "full") return <Full pane={pane} title={title} name={name} pager={pager} buttons={buttons} chat={chat} tag={tag}>{children}</Full>;
  return (
    <div className="flex h-full min-h-0 flex-col border-l border-base-content/[0.08] bg-base-100" data-pane="beside" data-pane-kind={pane.open.kind} {...tag}>
      <div className="@container/bar flex shrink-0 flex-wrap items-center gap-2 border-b border-base-content/[0.08] bg-base-200 px-3 py-2" data-pane-bar="beside">
        <div className="min-w-0 flex-1 basis-40" data-bar-name>{name}</div>
        {pager}
        {buttons}
        <button type="button" className={PANE_ROUND} onClick={pane.onClose} aria-label="Close" title="Close" data-close>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  );
}

/**
 * The pane as the whole screen: its bar with the way back to the chat, and the conversation's chat over what is open,
 * for whoever may write there. On a phone the chat's field lies along the window's foot, so the body ends above it.
 */
function Full({ pane, title, name, pager, buttons, chat, tag, children }: { pane: PaneHeld; title: string; name: ReactNode; pager: ReactNode; buttons: ReactNode; chat: PaneFrameProps["chat"]; tag: PaneFrameProps["tag"]; children: ReactNode }) {
  const wide = useWide();
  const me = useMe();
  const chatted = Boolean(chat) && canWrite(me.data ?? null);
  const [chatState, setChatState] = usePageChatState();
  const [foot, setFoot] = useState<ChatFoot | null>(null);
  const unseen = useUnseen(pane.from, chatted && chatState === "closed");
  const under = chatted && chatState === "minimized" && foot && !foot.card ? foot.height : 0;
  return (
    <div className="flex h-dvh min-h-0 w-full flex-col bg-base-100" data-pane="full" data-pane-kind={pane.open.kind} {...tag}>
      <div className="@container/bar flex shrink-0 flex-wrap items-center gap-2 border-b border-base-content/[0.08] bg-base-200 px-3 py-2" data-pane-bar="full">
        <button type="button" className={wide ? PANE_PILL : PANE_ROUND} onClick={pane.onClose} aria-label={wide ? undefined : "Back to the chat"} title={wide ? undefined : "Back to the chat"} data-to-chat>
          <ArrowLeft size={wide ? 14 : 16} aria-hidden="true" /> {wide ? "Chat" : null}
        </button>
        <div className="min-w-0 flex-1 basis-32" data-bar-name>{name}</div>
        {pager}
        {buttons}
        {chatted && chatState === "closed" && chat ? (
          <button type="button" className={cn(PANE_ROUND, "relative text-secondary")} onClick={() => setChatState("floating")} aria-label={`Open the chat with ${chat.who}`} title="Open the chat" data-page-chat-button={unseen ?? ""}>
            <MessageCircle size={16} aria-hidden="true" />
            {unseen ? <span role="img" aria-label={unseen === "waits" ? "Waits for your yes" : "New reply"} className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-accent ring-2 ring-base-200" /> : null}
          </button>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 max-lg:flex-col" data-side-row="">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...(under > 0 ? { style: { paddingBottom: under } } : {})} data-pane-room={under}>
          <PaneContext.Provider value={{ ...pane, toChat: chatted ? () => setChatState("floating") : undefined }}>{children}</PaneContext.Provider>
        </div>
        {chatted && chat ? <PageChat from={pane.from} agentId={chat.agentId} who={chat.who} title={title} shown={chatState} onState={setChatState} onCovers={setFoot} /> : null}
      </div>
    </div>
  );
}

/**
 * The pane with one thing open in it. `kinds`: what the page that holds it can show. A kind this dashboard does not
 * know (an address written by a newer one) opens as a pane that says so, with the way out.
 */
export function Pane({ open, kinds, mode, from, onOpen, onClose, onChat }: { open: PaneOpen; kinds: Readonly<Record<string, PaneKind>>; mode: PaneMode; from: string; onOpen: (open: PaneOpen) => void; onClose: () => void; /** Where the conversation stands beside it: to its box. */ onChat?: () => void }) {
  const Kind = Object.hasOwn(kinds, open.kind) ? kinds[open.kind] : undefined;
  // Only what it draws: of a kind it does not know, it has nothing open to tell of.
  const playedAt = usePaneReport(from, Kind ? open : null);
  return (
    <PaneContext.Provider value={{ open, mode, from, onOpen, onClose, toChat: onChat }}>
      {Kind ? (
        <PlayedAtContext.Provider value={playedAt}>
          <Kind key={paneValue(open)} id={open.id} />
        </PlayedAtContext.Provider>
      ) : (
        <PaneFrame title="Not something this page opens">
          <EmptyState icon={FileQuestion} title="Nothing to show here" description="This address names a kind of thing this dashboard does not open beside a chat." className="py-8" />
        </PaneFrame>
      )}
    </PaneContext.Provider>
  );
}
