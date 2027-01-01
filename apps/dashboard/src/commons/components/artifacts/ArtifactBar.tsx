/**
 * An artifact's buttons, in one order: Preview and Edit (two modes of the page, Preview the one it opens in),
 * Desktop/Phone, Zoom (out, the level, in: an HTML page's, `use-frame-zoom.ts`), Ask, Sources, Share, Download, its
 * folder (an admin's), Reload, then Full screen. Beside a chat they
 * stand in the pane's bar (`BesideButtons`, the pane's own title, its pages and Close around them); full screen they are the artifact's own
 * bar: "← Chat" to the conversation it came from, ‹ 1 / n › through its pages, the same, the way back beside the chat, and, while the page's chat is closed,
 * the button that opens it again (`PageChat`). On a phone the bar is one row, so the page keeps a short phone's height:
 * the way back is its arrow, the modes their icons, and Zoom, Ask, Sources, Share, Download, the folder and Reload are lines of one More; the
 * width switch is not drawn, the window is the phone's width, and an artifact of several pages has them in a row of
 * their own under the bar. Each button is drawn only where the page gives it (a page that is not HTML has no width to
 * switch and nothing to reload, and only one that is not has a file to download); no button changes the page by itself.
 *
 * The bar is one row: its own width decides what its buttons draw (`@container/bar`), not the window's, since a chat
 * and a panel beside the page take theirs from it. Under 56rem Desktop, Phone, Sources and Share are their icons (a
 * count stays), under 42rem Preview and Edit too; each keeps its word as its name and its title. Beside a chat the
 * page's name gives way first, and under the width all icons need the bar wraps and cuts nothing.
 */

import type { ReactNode } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowLeft, Database, Download, Ellipsis, Maximize2, MessageCircle, MessageSquarePlus, Minimize2, Monitor, MousePointer2, Play, RotateCw, Share2, Smartphone, ZoomIn, ZoomOut } from "lucide-react";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { useWide } from "@/commons/hooks/use-wide";
import { cn } from "@/commons/lib/utils";
import { ArtifactFolder } from "./ArtifactFolder";
import { paneValue } from "@/commons/components/pane/address";
import { artifactId, type ArtifactAt } from "./beside";

const PILL = "btn btn-sm min-h-11 rounded-full border border-base-content/10 bg-base-100 font-medium sm:min-h-8";
const ROUND = "btn btn-sm btn-square min-h-11 min-w-11 rounded-xl border border-base-content/10 bg-base-100 sm:min-h-8 sm:min-w-8";
/** A button's word in a bar too narrow for it: read, not drawn. The modes keep theirs longest. */
const WORD = "@max-4xl/bar:sr-only";
const MODE_WORD = "@max-2xl/bar:sr-only";
/** An icon that stands for a word the bar has no room for. */
const FOR_WORD = "hidden @max-4xl/bar:block";

export interface BarActions {
  /** Desktop and Phone: an HTML page's, laid out by the width of its frame. */
  width?: { phone: boolean; setPhone: (phone: boolean) => void };
  /** How large an HTML page is drawn, in percent; a step that is absent is past the last level that way. */
  zoom?: { level: number; onOut?: () => void; onIn?: () => void; onReset: () => void };
  /** Preview and Edit; absent for someone who only reads, and for a page with nothing to edit by hand. */
  mode?: {
    editing: boolean;
    onSelect: (editing: boolean) => void;
    /** Edit waits, and why: said as its title. */
    editOff?: string | true;
    /** Preview waits (changes not saved), and why. */
    previewOff?: string;
  };
  /** The page as a whole collected for the chat's box, where no element of it is picked: `off` is why it waits. */
  ask?: { onPress: () => void; off?: string };
  /** The data files behind the page: the panel's button, with how many; absent where the page has none to show. */
  sources?: { count: number; open: boolean; onPress: () => void };
  /** Share's panel button, saying how it stands by its links that open: "Share", "Shared · 2". */
  share?: { live: number; open: boolean; onPress: () => void };
  /** Its folder in the agent's Workspace: an admin's. */
  folder?: boolean;
  /** The page's own file to keep, by an address that gives it: a page that is not HTML. */
  download?: { href: string; name: string };
  /** The page loaded again as its file has it now; `off` is why it waits (words not saved). */
  reload?: { onPress: () => void; off?: string };
}

/** The page loaded again: a page whose own script stopped, or one changed outside the agent's turn. */
function Reload({ reload }: { reload: NonNullable<BarActions["reload"]> }) {
  return (
    <button type="button" className={ROUND} onClick={reload.onPress} disabled={Boolean(reload.off)} aria-label="Reload the artifact" title={reload.off ?? "Reload the artifact"} data-artifact-reload>
      <RotateCw size={14} aria-hidden="true" />
    </button>
  );
}

/** Desktop and Phone, one pressed. */
function Widths({ phone, setPhone }: NonNullable<BarActions["width"]>) {
  const seg = (on: boolean) => cn("inline-flex min-h-7 items-center rounded-full px-3 py-1 text-sm font-medium transition-colors", on ? "bg-base-300 text-base-content" : "text-base-content/65 hover:text-base-content");
  return (
    <div className="flex rounded-full border border-base-content/10 bg-base-100 p-0.5" role="group" aria-label="Width">
      <button type="button" className={seg(!phone)} aria-pressed={!phone} onClick={() => setPhone(false)} title="Desktop" data-width="desktop">
        <Monitor size={16} className={FOR_WORD} aria-hidden="true" />
        <span className={WORD}>Desktop</span>
      </button>
      <button type="button" className={seg(phone)} aria-pressed={phone} onClick={() => setPhone(true)} title="Phone" data-width="phone">
        <Smartphone size={16} className={FOR_WORD} aria-hidden="true" />
        <span className={WORD}>Phone</span>
      </button>
    </div>
  );
}

/** Zoom out, the level, zoom in; the level pressed is 100% again. `roomy`: a finger's size, as a line of a phone's More. */
function Zoom({ zoom, roomy = false }: { zoom: NonNullable<BarActions["zoom"]>; roomy?: boolean }) {
  const size = roomy ? "min-h-11 min-w-11" : "min-h-7 min-w-7";
  const step = cn("inline-flex items-center justify-center rounded-full text-base-content/65 transition-colors hover:text-base-content disabled:opacity-40 disabled:hover:text-base-content/65", size);
  return (
    <div className="flex items-center rounded-full border border-base-content/10 bg-base-100 p-0.5" role="group" aria-label="Zoom" data-zoom={zoom.level}>
      <button type="button" className={step} onClick={zoom.onOut} disabled={!zoom.onOut} aria-label="Zoom out" title="Zoom out" data-zoom-out>
        <ZoomOut size={14} aria-hidden="true" />
      </button>
      <button type="button" className={cn("w-12 rounded-full text-center text-sm font-medium tabular-nums text-base-content transition-colors hover:bg-base-300", roomy ? "min-h-11" : "min-h-7")} onClick={zoom.onReset} aria-label={`Zoom ${zoom.level}%`} title="Back to 100%" data-zoom-level>
        {zoom.level}%
      </button>
      <button type="button" className={step} onClick={zoom.onIn} disabled={!zoom.onIn} aria-label="Zoom in" title="Zoom in" data-zoom-in>
        <ZoomIn size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Preview and Edit, one pressed: two modes of the page, not two buttons. */
function Modes({ mode }: { mode: NonNullable<BarActions["mode"]> }) {
  const seg = (on: boolean) => cn("inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium transition-colors disabled:opacity-50 sm:min-h-8", on ? "bg-base-300 text-base-content" : "text-base-content/65 hover:text-base-content");
  const editWhy = typeof mode.editOff === "string" ? mode.editOff : undefined;
  return (
    <div className="flex rounded-full border border-base-content/10 bg-base-100 p-0.5" role="group" aria-label="Mode" data-modes>
      <button type="button" className={seg(!mode.editing)} aria-pressed={!mode.editing} disabled={mode.editing && Boolean(mode.previewOff)} title={(mode.editing && mode.previewOff) || "Preview"} onClick={() => mode.editing && mode.onSelect(false)} data-mode="preview">
        <Play size={14} aria-hidden="true" />
        <span className={MODE_WORD}>Preview</span>
      </button>
      <button type="button" className={seg(mode.editing)} aria-pressed={mode.editing} disabled={!mode.editing && Boolean(mode.editOff)} title={(!mode.editing && editWhy) || "Edit"} onClick={() => !mode.editing && mode.onSelect(true)} data-mode="edit">
        <MousePointer2 size={14} aria-hidden="true" />
        <span className={MODE_WORD}>Edit</span>
      </button>
    </div>
  );
}

/** Ask, then Sources and Share, the buttons of the panels beside the page, then Download. */
function Panels({ ask, sources, share, download }: Pick<BarActions, "ask" | "sources" | "share" | "download">) {
  const pill = (open: boolean) => cn(PILL, open && "bg-base-300");
  const word = WORD;
  return (
    <>
      {ask ? (
        <button type="button" className={PILL} onClick={ask.onPress} disabled={Boolean(ask.off)} title={ask.off ?? "Ask about this page"} data-ask-page>
          <MessageSquarePlus size={14} aria-hidden="true" />
          <span className={word}>Ask</span>
        </button>
      ) : null}
      {sources ? (
        <button type="button" className={pill(sources.open)} aria-pressed={sources.open} onClick={sources.onPress} title="Sources" data-sources>
          <Database size={14} aria-hidden="true" />
          <span className={word}>{sources.count > 0 ? "Sources · " : "Sources"}</span>
          {sources.count > 0 ? sources.count : null}
        </button>
      ) : null}
      {share ? (
        <button type="button" className={pill(share.open)} aria-pressed={share.open} onClick={share.onPress} title={share.live > 0 ? "Shared" : "Share"} data-share>
          <Share2 size={14} aria-hidden="true" />
          <span className={word}>{share.live > 0 ? "Shared · " : "Share"}</span>
          {share.live > 0 ? share.live : null}
        </button>
      ) : null}
      {download ? (
        <a href={download.href} download={download.name} className={PILL} title="Download" data-artifact-download>
          <Download size={14} aria-hidden="true" />
          <span className={word}>Download</span>
        </a>
      ) : null}
    </>
  );
}

/** The artifact's buttons in the pane's bar, beside a chat: the pane draws the page's name before them and Close after. */
export function BesideButtons({ at, actions, from }: { at: ArtifactAt; actions: BarActions; from?: string }) {
  return (
    <>
      {actions.mode ? <Modes mode={actions.mode} /> : null}
      {actions.width ? <Widths {...actions.width} /> : null}
      {actions.zoom ? <Zoom zoom={actions.zoom} /> : null}
      <Panels ask={actions.ask} sources={actions.sources} share={actions.share} download={actions.download} />
      {actions.folder ? <ArtifactFolder at={at} className={ROUND} /> : null}
      {actions.reload ? <Reload reload={actions.reload} /> : null}
      <Link to="/artifacts/$agentId/$" params={{ agentId: at.agentId, _splat: at.path }} search={from ? { from } : {}} className={ROUND} aria-label="Full screen" title="Full screen" data-full-screen>
        <Maximize2 size={14} aria-hidden="true" />
      </Link>
    </>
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

const LINE = "min-h-11 gap-3 rounded-xl text-sm";

/**
 * A phone's More: Zoom, Ask, Sources, Share, Download, the folder and Reload, the bar's buttons it has no room for,
 * each a line with its word. Zoom's line stays open while it is pressed: the page behind it is seen at each level.
 * It is no button itself, so it is a `menu-title` to the menu, which then gives it no hover or pressed look (a touch
 * screen keeps a hover after a press: the whole line stayed lit), and the menu is as wide as that line needs.
 */
function PhoneMore({ at, actions }: { at: ArtifactAt; actions: BarActions }) {
  const { zoom, ask, sources, share, download, reload } = actions;
  return (
    <DropdownMenu trigger={<Ellipsis size={16} aria-hidden="true" />} triggerClassName={ROUND} ariaLabel="More" width={256} menuClassName="rounded-2xl border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft">
      {(close) => {
        const line = (word: ReactNode, Icon: typeof Database, onPress: () => void, data: "data-ask-page" | "data-sources" | "data-share" | "data-artifact-reload", off?: string) => (
          <li>
            <button
              type="button"
              role="menuitem"
              className={LINE}
              disabled={Boolean(off)}
              title={off}
              {...{ [data]: "" }}
              onClick={() => {
                close();
                onPress();
              }}
            >
              <Icon size={14} aria-hidden="true" />
              {word}
            </button>
          </li>
        );
        return (
          <>
            {zoom ? (
              <li>
                <div className={cn(LINE, "menu-title flex items-center justify-between py-0 pr-1 pl-3 font-normal text-base-content")} data-zoom-line>
                  <span className="flex items-center gap-3">
                    <ZoomIn size={14} aria-hidden="true" />
                    Zoom
                  </span>
                  <Zoom zoom={zoom} roomy />
                </div>
              </li>
            ) : null}
            {ask ? line("Ask about this page", MessageSquarePlus, ask.onPress, "data-ask-page", ask.off) : null}
            {sources ? line(sources.count > 0 ? `Sources · ${sources.count}` : "Sources", Database, sources.onPress, "data-sources") : null}
            {share ? line(share.live > 0 ? `Shared · ${share.live}` : "Share", Share2, share.onPress, "data-share") : null}
            {download ? (
              <li>
                <a href={download.href} download={download.name} role="menuitem" className={LINE} onClick={close} data-artifact-download>
                  <Download size={14} aria-hidden="true" />
                  Download
                </a>
              </li>
            ) : null}
            {actions.folder ? (
              <li>
                <ArtifactFolder at={at} className={LINE} role="menuitem">
                  Open its folder
                </ArtifactFolder>
              </li>
            ) : null}
            {reload ? line("Reload", RotateCw, reload.onPress, "data-artifact-reload", reload.off) : null}
          </>
        );
      }}
    </DropdownMenu>
  );
}

/** The bar full screen: back to the chat it came from, the page's name and when it changed, its artifact's pages (`pager`), and its buttons. */
export function FullBar({ at, title, line, actions, from, chat, pager }: { at: ArtifactAt; title: string; line: ReactNode; actions: BarActions; from?: string; chat?: ClosedChat; pager?: ReactNode }) {
  const wide = useWide();
  const backWord = from ? "Chat" : "Back";
  const router = useRouter();
  // The page it was opened from, where this window has one; Home for an address opened by itself.
  const goBack = () => (router.history.canGoBack() ? router.history.back() : void router.navigate({ to: "/" }));
  const backInside = wide ? (
    <>
      <ArrowLeft size={14} aria-hidden="true" /> {backWord}
    </>
  ) : (
    <ArrowLeft size={16} aria-hidden="true" />
  );
  const backClass = wide ? PILL : ROUND;
  const backLabel = wide ? undefined : from ? "Back to the chat" : "Back";
  const back = from ? (
    <Link to="/chat/$sessionId" params={{ sessionId: from }} className={backClass} aria-label={backLabel} title={backLabel} data-to-chat>
      {backInside}
    </Link>
  ) : (
    <button type="button" className={backClass} onClick={goBack} aria-label={backLabel} title={backLabel} data-back>
      {backInside}
    </button>
  );
  return (
    <div className="shrink-0 border-b border-base-content/[0.08] bg-base-200" data-artifact-bar="full">
      <div className="@container/bar flex items-center gap-2 px-3 py-2">
        {back}
        <div className="mr-auto min-w-0">
          <p className="truncate text-sm font-semibold text-base-content">{title}</p>
          <p className="truncate text-xs text-base-content/65" data-changed-line>
            {line}
          </p>
        </div>
        {wide ? (
          <div className="flex items-center gap-2">
            {pager}
            {actions.mode ? <Modes mode={actions.mode} /> : null}
            {actions.width ? <Widths {...actions.width} /> : null}
            {actions.zoom ? <Zoom zoom={actions.zoom} /> : null}
            <Panels ask={actions.ask} sources={actions.sources} share={actions.share} download={actions.download} />
            {actions.folder ? <ArtifactFolder at={at} className={ROUND} /> : null}
            {actions.reload ? <Reload reload={actions.reload} /> : null}
            {from ? (
              <Link to="/chat/$sessionId" params={{ sessionId: from }} search={{ pane: paneValue({ kind: "artifact", id: artifactId(at) }) }} className={ROUND} aria-label="Leave full screen" title="Leave full screen" data-leave-full>
                <Minimize2 size={14} aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        ) : actions.mode ? (
          <Modes mode={actions.mode} />
        ) : null}
        {chat ? <OpenChat {...chat} /> : null}
        {wide ? null : <PhoneMore at={at} actions={actions} />}
      </div>
      {/* A phone's bar has no room for the pages beside its buttons: they stand under it, where the artifact has several. */}
      {!wide && pager ? <div className="flex justify-center px-3 pb-2" data-bar-pages>{pager}</div> : null}
    </div>
  );
}
