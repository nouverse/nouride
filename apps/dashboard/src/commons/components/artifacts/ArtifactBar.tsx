/**
 * An artifact's bar, thin, over the page: its name, and what a person does with it. Beside a chat: Desktop/Phone, Edit
 * words, Share, Full screen and Close. Full screen: "← Chat" to the conversation it came from, the same, the way back
 * beside the chat, and, while the page's chat is closed, the button that opens it again (`PageChat`); on a phone what
 * does not fit is behind "⋯". No button changes the page by itself: Share writes its ask in the chat's box, to send.
 */

import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Maximize2, MessageCircle, Minimize2, MoreHorizontal, Pencil, Share2, X } from "lucide-react";
import { cn } from "@/commons/lib/utils";
import { besideValue, type ArtifactAt } from "./beside";

const PILL = "btn btn-sm min-h-11 rounded-full border border-base-content/10 bg-base-100 font-medium sm:min-h-8";
const ROUND = "btn btn-sm btn-square min-h-11 min-w-11 rounded-xl border border-base-content/10 bg-base-100 sm:min-h-8 sm:min-w-8";

export interface BarActions {
  phone: boolean;
  setPhone: (phone: boolean) => void;
  /** Edit words, or what ends the edit session ("Done", "Discard") while it is open; absent for someone who only reads. */
  edit?: { label: string; onPress: () => void; disabled?: boolean; editing: boolean };
  /** Asks the agent to share the page; absent where the page came from no conversation. */
  share?: () => void;
}

/** Desktop and Phone, one pressed. */
function Widths({ phone, setPhone }: Pick<BarActions, "phone" | "setPhone">) {
  const seg = (on: boolean) => cn("rounded-full px-3 py-1 text-sm font-medium transition-colors", on ? "bg-base-300 text-base-content" : "text-base-content/65 hover:text-base-content");
  return (
    <div className="flex rounded-full border border-base-content/10 bg-base-100 p-0.5" role="group" aria-label="Width">
      <button type="button" className={seg(!phone)} aria-pressed={!phone} onClick={() => setPhone(false)} data-width="desktop">
        Desktop
      </button>
      <button type="button" className={seg(phone)} aria-pressed={phone} onClick={() => setPhone(true)} data-width="phone">
        Phone
      </button>
    </div>
  );
}

function Actions({ edit, share }: Pick<BarActions, "edit" | "share">) {
  return (
    <>
      {edit ? (
        <button type="button" className={PILL} onClick={edit.onPress} disabled={edit.disabled} {...(edit.editing ? { "data-edit-done": "" } : { "data-edit": "" })}>
          {edit.editing ? null : <Pencil size={14} aria-hidden="true" />} {edit.label}
        </button>
      ) : null}
      {share ? (
        <button type="button" className={PILL} onClick={share} data-share>
          <Share2 size={14} aria-hidden="true" /> Share
        </button>
      ) : null}
    </>
  );
}

/** The bar beside a chat: the page's name and where it is, and its buttons. */
export function BesideBar({ at, title, actions, from, onClose }: { at: ArtifactAt; title: string; actions: BarActions; from?: string; onClose: () => void }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-base-content/[0.08] bg-base-200 px-3 py-2" data-artifact-bar="beside">
      <div className="mr-auto min-w-0">
        <p className="truncate text-sm font-semibold text-base-content">{title}</p>
        <p className="truncate font-mono text-xs text-base-content/65">
          {at.agentId} · {at.path.replace(/\/index\.html$/, "")}
        </p>
      </div>
      <Widths phone={actions.phone} setPhone={actions.setPhone} />
      <Actions edit={actions.edit} share={actions.share} />
      <Link to="/artifacts/$agentId/$" params={{ agentId: at.agentId, _splat: at.path }} search={from ? { from } : {}} className={ROUND} aria-label="Full screen" title="Full screen" data-full-screen>
        <Maximize2 size={14} aria-hidden="true" />
      </Link>
      <button type="button" className={ROUND} onClick={onClose} aria-label="Close" title="Close" data-close>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * The page's chat, closed: the button that opens it floating again, with a dot where its agent waits for a yes there
 * or a turn of it ended since it was closed (`useUnseen`).
 */
export interface ClosedChat {
  who: string;
  unseen: "waits" | "ended" | null;
  onOpen: () => void;
}

function OpenChat({ who, unseen, onOpen }: ClosedChat) {
  return (
    <button type="button" className={cn(ROUND, "relative text-secondary")} onClick={onOpen} aria-label={`Open the chat with ${who}`} title="Open the chat" data-page-chat-button={unseen ?? ""}>
      <MessageCircle size={16} aria-hidden="true" />
      {unseen ? <span role="img" aria-label={unseen === "waits" ? "Waits for your yes" : "New reply"} className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-accent ring-2 ring-base-200" /> : null}
    </button>
  );
}

/** The bar full screen: back to the chat it came from, the page's name and when it changed, and its buttons. */
export function FullBar({ at, title, line, actions, from, chat }: { at: ArtifactAt; title: string; line: ReactNode; actions: BarActions; from?: string; chat?: ClosedChat }) {
  const [more, setMore] = useState(false);
  const back = from ? (
    <Link to="/chat/$sessionId" params={{ sessionId: from }} className={PILL} data-to-chat>
      <ArrowLeft size={14} aria-hidden="true" /> Chat
    </Link>
  ) : (
    <button type="button" className={PILL} onClick={() => window.history.back()} data-back>
      <ArrowLeft size={14} aria-hidden="true" /> Back
    </button>
  );
  return (
    <div className="relative flex shrink-0 items-center gap-2 border-b border-base-content/[0.08] bg-base-200 px-3 py-2" data-artifact-bar="full">
      {back}
      <div className="mr-auto min-w-0">
        <p className="truncate text-sm font-semibold text-base-content">{title}</p>
        <p className="truncate text-xs text-base-content/65" data-changed-line>
          {line}
        </p>
      </div>
      <div className="flex items-center gap-2 max-md:hidden">
        <Widths phone={actions.phone} setPhone={actions.setPhone} />
        <Actions edit={actions.edit} share={actions.share} />
        {from ? (
          <Link to="/chat/$sessionId" params={{ sessionId: from }} search={{ artifact: besideValue(at) }} className={ROUND} aria-label="Leave full screen" title="Leave full screen" data-leave-full>
            <Minimize2 size={14} aria-hidden="true" />
          </Link>
        ) : null}
      </div>
      {chat ? <OpenChat {...chat} /> : null}
      <button type="button" className={cn(ROUND, "md:hidden")} aria-expanded={more} aria-label="More" title="Width, Edit words, Share" onClick={() => setMore((was) => !was)} data-more>
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
      {more ? (
        <div className="absolute right-3 top-full z-20 mt-1 flex flex-col items-stretch gap-2 rounded-2xl border border-base-content/10 bg-base-100 p-3 shadow-soft md:hidden" data-more-menu>
          <Widths phone={actions.phone} setPhone={actions.setPhone} />
          {/* An action closes the menu, the width stays a toggle: left open, the menu stood over the page's top while the
              agent shared it, and over the words being edited. */}
          <Actions
            {...(actions.edit ? { edit: { ...actions.edit, onPress: () => (setMore(false), actions.edit!.onPress()) } } : {})}
            {...(actions.share ? { share: () => (setMore(false), actions.share!()) } : {})}
          />
        </div>
      ) : null}
    </div>
  );
}
