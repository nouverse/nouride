/**
 * The chat of the conversation a page came from, over the page full screen (`ArtifactView`): the Chats page's own
 * conversation (its turns, steps, approvals, files and stop), in a panel with four states (`use-page-chat.ts`). It was
 * a field at the page's foot that said one line of the answer and asked a yes on a card of its own; the person asked
 * for the chat itself, floating, to be minimized, expanded and closed, and moved along the foot.
 *
 * Floating and minimized stand at the foot where the place puts them (`foot-place.ts`, one with the dashboard's own
 * floating chat) and are moved by a grip, from a tablet's width up; on a phone they are the window's width, a panel
 * along its foot and not a sheet: nothing shades the page, which stays in reach above it. Expanded is a column docked
 * on the side the panel stood nearer, from a laptop's width up, the page drawn in the rest (`ArtifactView` lays the two
 * out in a row), floating and docked one element whose classes change, so the conversation is not drawn again from
 * nothing between them; below a laptop's width it is the phone's one sheet (`Sheet`), the height of the screen, which a
 * swipe down on its head floats again.
 *
 * Each message carries the page it is written from, as the floating chat's do: the agent is told which page is open.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { Maximize2, Minimize2, Minus, X } from "lucide-react";
import type { OpenPage } from "@nouride/wire";
import type { Look } from "@/commons/cat/look";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { Conversation, STATUS_TONES, type ConversationNow } from "@/commons/components/chat/Conversation";
import { ICON_BUTTON } from "@/commons/components/floating-chat/FloatingPanel";
import { footLeft, sideOf, useFootPlace } from "@/commons/components/floating-chat/foot-place";
import { MoveGrip } from "@/commons/components/floating-chat/MoveGrip";
import { SHEET_GRAB, Sheet } from "@/commons/components/ui/Sheet";
import { useChatAgents } from "@/commons/hooks/use-chat-agents";
import { useLaptop, useWide } from "@/commons/hooks/use-wide";
import { useChatDraft } from "@/commons/lib/chat-draft";
import { cn } from "@/commons/lib/utils";
import { PageChatMini } from "./PageChatMini";
import { SideDivider } from "./SideDivider";
import { sideWidthStyle, useSideWidth } from "./side-width";
import type { PageChatState } from "./use-page-chat";

/** The panel's width floating, and the field's minimized, as CSS: for where the place puts its left edge. */
const PANEL_WIDTH = "min(36rem, 100vw - 2rem)";
const FOOT = "fixed bottom-4 z-30 w-[min(36rem,calc(100vw-2rem))]";
const PHONE_FOOT = "fixed inset-x-0 bottom-0 z-30";

export function PageChat({ from, agentId, who, title, shown, onState }: { from: string; agentId: string; who: string; title: string; shown: PageChatState; onState: (next: PageChatState) => void }) {
  const router = useRouter();
  const chat = useChatAgents();
  const foot = useFootPlace();
  /** Docked, as wide as the line beside it sets: one width with the chat beside a page on Chats (`side-width.ts`). */
  const sized = useSideWidth(sideOf(foot.place));
  const wide = useWide();
  const laptop = useLaptop();
  const panel = useRef<HTMLElement>(null);
  /** What Share put in this conversation's box (`chat-draft.ts`). */
  const draft = useChatDraft(from);
  /** What is written and not sent, kept across the states: the field minimized and the panel's box are one. */
  const box = useRef("");
  const page = (): OpenPage => ({ path: `${router.basepath.replace(/\/+$/, "")}${router.state.location.pathname}${router.state.location.searchStr}`, title });
  const grip = wide ? <MoveGrip grip={foot.grip} moving={foot.moving} /> : undefined;
  const place = { "data-foot-place": foot.place ?? "middle", style: { left: footLeft(foot.place ?? 0.5, PANEL_WIDTH) } };

  // Opened from a button that is gone with the state it was in (the bar's, the field's): the focus comes into the panel.
  useEffect(() => {
    if (shown === "floating" || shown === "expanded") if (!document.activeElement || document.activeElement === document.body) panel.current?.focus();
  }, [shown]);

  if (shown === "closed") return null;
  if (shown === "minimized") {
    return (
      <div className={cn("pointer-events-none", wide ? FOOT : `${PHONE_FOOT} px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]`)} data-page-chat="minimized" {...(wide ? place : {})}>
        <PageChatMini from={from} agentId={agentId} who={who} box={box} page={page} grip={grip} onOpen={() => onState("floating")} onClose={() => onState("closed")} />
      </div>
    );
  }

  const floating = shown === "floating";
  const docked = !floating && laptop;
  const conversation = (
    <Conversation
      sessionId={from}
      agent={agentId}
      agents={chat}
      readAs={`agent:${agentId}`}
      narrow
      box={box}
      draft={draft}
      onSession={() => {}}
      page={page}
      header={(now) => <Head now={now} look={chat.looks.get(now.agentId)} expanded={!floating} grip={floating ? grip : undefined} grab={!floating && !laptop} onState={onState} />}
    />
  );
  if (!floating && !laptop) {
    return (
      <Sheet open onClose={() => onState("floating")} label={`Chat with ${who}`} head={false} className="h-dvh max-h-dvh bg-base-100 pb-0">
        <div className="flex min-h-0 flex-1 flex-col" data-page-chat="expanded">
          {conversation}
        </div>
      </Sheet>
    );
  }
  const left = sideOf(foot.place) === "left";
  // One shape for floating and docked: the line only joins it docked, and the section stays the same element.
  return (
    <>
    {docked ? <SideDivider sized={sized} className={left ? "-order-1" : undefined} /> : null}
    <section
      ref={panel}
      tabIndex={-1}
      aria-label={`Chat with ${who}`}
      data-page-chat={docked ? `expanded-${sideOf(foot.place)}` : shown}
      {...(floating && wide ? place : {})}
      {...(docked ? { "data-side-chat": "", style: sideWidthStyle(sized.width, "25rem") } : {})}
      className={cn(
        "flex min-h-0 flex-col overflow-hidden bg-base-100 outline-none",
        floating && wide && `${FOOT} h-[min(34rem,calc(100dvh-6rem))] rounded-[22px] border border-base-content/[0.08] shadow-soft animate-enter`,
        floating && !wide && `${PHONE_FOOT} h-[min(28rem,50dvh)] border-t border-base-content/[0.08] shadow-soft animate-enter`,
        docked && cn("shrink-0 border-base-content/[0.08]", left ? "order-first border-r" : "border-l"),
      )}
    >
      {conversation}
    </section>
    </>
  );
}

/** The panel's bar: the grip, who it is with and what they are doing, and the three ways to another state. */
function Head({ now, look, expanded, grip, grab, onState }: { now: ConversationNow; look: Look | undefined; expanded: boolean; grip: ReactNode; grab: boolean; onState: (next: PageChatState) => void }) {
  // In the sheet, a swipe down on it floats the chat again, as on the sheet's grab line.
  return (
    <header {...(grab ? { [SHEET_GRAB]: "" } : {})} className={cn("flex h-14 shrink-0 items-center gap-1 border-b border-base-content/[0.08] px-2", grab && "touch-none")}>
      {grip}
      <div className="flex min-w-0 flex-1 items-center gap-2.5 px-1.5">
        {look ? <AgentAvatar look={look} name={now.agentName} size="xs" /> : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-base font-medium tracking-tight text-base-content">{now.agentName}</span>
          {now.status.words ? <span className={cn("block truncate text-xs font-semibold", STATUS_TONES[now.status.tone])}>{now.status.words}</span> : null}
        </span>
      </div>
      <button type="button" className={ICON_BUTTON} aria-label="Minimize the chat" title="Minimize" onClick={() => onState("minimized")} data-page-chat-minimize>
        <Minus size={18} aria-hidden="true" />
      </button>
      {expanded ? (
        <button type="button" className={ICON_BUTTON} aria-label="Float the chat over the page" title="Float" onClick={() => onState("floating")} data-page-chat-float>
          <Minimize2 size={16} aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className={ICON_BUTTON} aria-label="Expand the chat" title="Expand" onClick={() => onState("expanded")} data-page-chat-expand>
          <Maximize2 size={16} aria-hidden="true" />
        </button>
      )}
      <button type="button" className={ICON_BUTTON} aria-label="Close the chat" title="Close: it opens again from the bar" onClick={() => onState("closed")} data-page-chat-close>
        <X size={17} aria-hidden="true" />
      </button>
    </header>
  );
}
