/**
 * Asking an agent about its mission, from the mission's page: a chat with it in a panel at the side of the window, a
 * sheet on a phone. What the chat is about stands at its head for as long as it is open, how far the mission is
 * included. Nothing in the work changes by a question; what the person wants of the mission, its agent passes to it.
 *
 * It is one chat for each mission and person (`MissionDetail.asks`), among their chats with that agent: opened again it
 * goes on where it was, here or on the Chats page. Nothing is asked of the daemon until it is opened.
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { MissionDetail } from "@nouride/wire";
import { Conversation } from "@/commons/components/chat/Conversation";
import { ICON_BUTTON } from "@/commons/components/floating-chat/FloatingPanel";
import { Drawer } from "@/commons/components/ui/Drawer";
import { SHEET_GRAB, Sheet } from "@/commons/components/ui/Sheet";
import { useChatAgents } from "@/commons/hooks/use-chat-agents";
import { useWide } from "@/commons/hooks/use-wide";
import { missionName } from "@/commons/lib/mission-name";
import { cn } from "@/commons/lib/utils";
import { useReadMissionAgain } from "../hooks/use-mission";
import { openingOf } from "../lib/ask";
import { standingLine } from "../lib/mission";
import { MissionFace } from "./MissionFace";

type Asks = NonNullable<MissionDetail["asks"]>;

interface AskPanelProps {
  detail: MissionDetail;
  asks: Asks;
  /** How many yeses of its agent's wait for the reader, as the page's own badge says it. */
  yeses: number;
  open: boolean;
  onClose: () => void;
}

export function AskPanel({ open, onClose, ...about }: AskPanelProps) {
  const wide = useWide();
  const { agentId } = about.detail.mission;
  const chat = useChatAgents();
  /** The conversation the first message here began, until the record names it. Kept while the panel is closed. */
  const [begun, setBegun] = useState<string>();
  if (begun !== undefined && about.asks.sessionId === begun) setBegun(undefined);
  const label = `Chat with ${chat.nameOf(agentId)}`;
  const asking = <Asking {...about} chat={chat} label={label} sessionId={about.asks.sessionId ?? begun} focusBox={wide} onBegun={setBegun} onClose={onClose} />;
  if (!wide) {
    // Its head is under a strip of the page, which a tap there goes back to.
    return (
      <Sheet open={open} onClose={onClose} label={label} head={false} lazy className="h-[calc(100dvh-4rem)] max-h-none bg-base-100 pb-0">
        {asking}
      </Sheet>
    );
  }
  // Over the whole window, and drawn while it is closed too, as the sheet is: the drawer moves itself in and out.
  return createPortal(
    <div className={cn("fixed inset-0 z-40", !open && "pointer-events-none")}>
      <Drawer open={open} onClose={onClose} side="right" label={label} dialog lazy className="w-[26.25rem]">
        {asking}
      </Drawer>
    </div>,
    document.body,
  );
}

function Asking({
  detail,
  asks,
  yeses,
  chat,
  label,
  sessionId,
  focusBox,
  onBegun,
  onClose,
}: Omit<AskPanelProps, "open"> & { chat: ReturnType<typeof useChatAgents>; label: string; sessionId: string | undefined; /** The box takes the focus: from a tablet's width up, where it brings no keyboard over what was said. */ focusBox: boolean; onBegun: (sessionId: string) => void }) {
  const { mission, plan } = detail;
  const readAgain = useReadMissionAgain(mission.id);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusBox) root.current?.querySelector<HTMLTextAreaElement>("textarea:not(:disabled)")?.focus();
  }, [focusBox]);
  const opening = openingOf(detail);

  const head = (
    // On a phone a swipe down on it puts the sheet away, as on the sheet's own line.
    <header {...{ [SHEET_GRAB]: "" }} className="shrink-0 touch-none space-y-3 border-b border-base-content/[0.08] py-3 pr-2.5 pl-4">
      <div className="flex items-center gap-3">
        <MissionFace agentId={mission.agentId} size="sm" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-display text-lg leading-tight font-medium tracking-tight">{label}</h2>
          <p className="text-[13px] text-base-content/65">In your chats, about this mission</p>
        </div>
        <button type="button" className={ICON_BUTTON} aria-label="Close" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="mr-1.5 rounded-[14px] border border-secondary/30 bg-secondary/[0.08] px-3.5 py-2.5" data-attached>
        <p className="text-xs text-base-content/70">Attached</p>
        <p className="line-clamp-2 text-sm font-bold text-base-content [overflow-wrap:anywhere]">{missionName(mission)}</p>
        <p className="text-xs text-base-content/70">{standingLine(mission, plan, yeses)}</p>
      </div>
    </header>
  );

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col" data-ask-panel={sessionId ? "begun" : "new"}>
      <Conversation
        {...(sessionId ? { sessionId } : {})}
        agent={mission.agentId}
        agents={chat}
        narrow
        about={{
          chatId: asks.chatId,
          placeholder: `Ask ${chat.nameOf(mission.agentId)} about this mission`,
          opening: (say) => (
            <div className="space-y-3 py-4" data-ask-opening>
              <p className="text-[13px] leading-relaxed text-base-content/70">{opening.hint}</p>
              <div className="flex flex-wrap gap-2">
                {opening.questions.map((question) => (
                  <button key={question} type="button" className="btn h-11 rounded-full border-base-content/15 bg-base-100 px-4 text-sm font-medium" onClick={() => say(question)}>
                    {question}
                  </button>
                ))}
              </div>
            </div>
          ),
        }}
        onSession={(id) => {
          onBegun(id);
          readAgain();
        }}
        header={() => head}
      />
    </div>
  );
}
