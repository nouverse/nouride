/**
 * The fundamental UI building blocks of the Nouride dashboard.
 * Designed with Apple Human Interface Design principles:
 * - Frosted glass / translucent materials
 * - Tactile active states (active:scale-[0.98])
 * - Precise typography & hierarchy
 * - DaisyUI semantic theme colors
 */

import { Mascot, type Pose } from "@/commons/components/brand/Mascot";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertCircle, ChevronDown } from "lucide-react";
import { failureWords } from "@/commons/lib/api.client";
import { usePageTitle } from "@/commons/hooks/use-page-subject";
import { cn } from "@/commons/lib/utils";
import { Details } from "./Details";
import { AskAgentButton } from "@/commons/components/agents/AskAgentButton";
import type { PageAsk } from "@/commons/components/agents/page-asks";

export function PageHeader({
  title,
  description,
  actions,
  ask,
  pose,
  className,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** The page's "Ask Nouva" button, before its own actions: the page's job asked of the orchestrator in a chat. */
  ask?: PageAsk;
  /**
   * The cat beside the title, in the pose that is the page's own subject (a calendar on Schedule, a shield on Secrets).
   * Given while the page has something to show or does not know yet: once it knows it is empty, the same cat is the
   * empty list's, and a view has one. While it loads the cat is already there, so the title does not move when the
   * list comes. Not on a phone, where the title needs the width.
   */
  pose?: Pose | undefined;
  className?: string;
}) {
  // What the page is called, for the chat that floats over it: an agent asked from here is told which page is open.
  usePageTitle(title);
  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-4 pb-1", className)}>
      <div className="flex min-w-0 items-center gap-4">
        {pose && <Mascot pose={pose} decorative className="-my-2 w-16 max-sm:hidden" />}
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl text-base-content sm:text-3xl">{title}</h1>
          {description && (
            <p className="text-base-content/65 max-w-2xl text-sm leading-relaxed">{description}</p>
          )}
        </div>
      </div>
      {(actions || ask) && (
        <div className="flex flex-wrap items-center gap-2.5">
          {ask && <AskAgentButton task={ask.task} message={ask.message} variant="soft" />}
          {actions}
        </div>
      )}
    </header>
  );
}

export function Card({
  title,
  description,
  actions,
  children,
  className = "",
  bodyClassName,
  folded,
  long,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  /** Left out, the card is its header alone: no line under it, no empty body. */
  children?: ReactNode;
  className?: string;
  /** For a card whose body scrolls on its own under a header that stays put. */
  bodyClassName?: string;
  /**
   * A card that folds to its header (0.8.11): its title a button that opens and closes it, its body there only while it
   * is open. A mission's brief, closed until asked for.
   */
  folded?: { open: boolean; toggle: () => void };
  /** A card as long as its list: its shadow is a picture, `shadow-soft-long`, which a scroll does not pay for. */
  long?: boolean;
}) {
  const body = children !== undefined && (!folded || folded.open);
  return (
    <section
      className={cn(
        // The design rules' floating card: a hairline and a soft, wide shadow, 22px corners. No glass.
        "rounded-[22px] border border-base-content/[0.08] bg-base-100 transition-all duration-200",
        long ? "shadow-soft-long" : "shadow-soft",
        className
      )}
    >
      {(title ?? actions) && (
        <div className={cn("flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4", body && "border-b border-base-content/[0.08]")}>
          {/* A long path in the description breaks inside the card (`overflow-wrap: anywhere`): a brief's — "Named in its
              goal: /srv/nouride/.nouride/workspace/…/BRIEF.md" — ran past the card's edge and under its header's button on
              a phone (0.8.12). A folded card's title takes 16rem before its actions sit beside it, so on a phone the
              actions go under it rather than squeeze it to a column. */}
          {folded ? (
            <button type="button" className="group flex min-w-0 flex-[1_1_16rem] items-start gap-2.5 text-left" aria-expanded={folded.open} onClick={folded.toggle}>
              {/* The arrow in a round the height of the title's line (28px), so it is centred on the title with or
                  without a description under it: bare and 2px from the top, it floated above the title's own line. */}
              <span data-fold-arrow className="grid size-7 shrink-0 place-items-center rounded-full bg-base-content/[0.06] text-base-content/70 transition-colors group-hover:bg-base-content/[0.12]">
                <ChevronDown size={16} aria-hidden="true" className={cn("transition-transform", !folded.open && "-rotate-90")} />
              </span>
              <span className="space-y-0.5 min-w-0">
                {title && <h2 className="text-lg text-base-content [overflow-wrap:anywhere]">{title}</h2>}
                {description && <p className="text-base-content/65 text-sm [overflow-wrap:anywhere]">{description}</p>}
              </span>
            </button>
          ) : (
            <div className="space-y-0.5 min-w-0">
              {title && <h2 className="text-lg text-base-content [overflow-wrap:anywhere]">{title}</h2>}
              {description && <p className="text-base-content/65 text-sm [overflow-wrap:anywhere]">{description}</p>}
            </div>
          )}
          {/* Wraps rather than overflows: held at its full width, a search and a filter side by side ran past a phone's
              card edge (Missions). On a wide card they still sit beside the title, as before. */}
          {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {/* 16px on a phone, where a card inside the page's own 16px kept 72px of a 390px screen for its edges. */}
      {body && <div className={cn("p-4 sm:p-6", bodyClassName)}>{children}</div>}
    </section>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
  group = false,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
  /** Several controls under one name. A label hands a press anywhere in it to its first control: a press on a word among twenty switches ticked the first of them. */
  group?: boolean;
}) {
  const inner = (
    <>
      {/* Block, so a control narrower than the row starts below its label rather than beside it. */}
      <span className="text-base-content/85 block text-xs font-semibold uppercase tracking-wider font-mono">{label}</span>
      {children}
      {/* A full line of small words ran under the chat button that floats over the page's edge: it ends before it, by the button's reach into a card at that width. */}
      {hint && <span className="text-base-content/65 block text-xs leading-normal max-lg:under-chat-button:pr-12 lg:under-chat-button:pr-6">{hint}</span>}
    </>
  );
  if (group) {
    return (
      <div role="group" aria-label={label} className={cn("block space-y-1.5", className)}>
        {inner}
      </div>
    );
  }
  return <label className={cn("block space-y-1.5", className)}>{inner}</label>;
}

/**
 * A list with nothing in it, and what to do next. With a `pose` (0.8.24), the mascot in place of the icon: for the one
 * empty list a page is about, as the design rules allow one mascot a view. An empty card among others keeps its icon.
 */
export function EmptyState({
  icon: Icon,
  pose,
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
} & ({ icon: LucideIcon; pose?: undefined } | { pose: Pose; icon?: undefined })) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3.5 py-12 px-4 text-center", className)}>
      {pose ? (
        <Mascot pose={pose} decorative className="w-36 sm:w-40" />
      ) : Icon ? (
        <div className="bg-base-content/[0.05] text-base-content/65 grid size-12 place-items-center rounded-2xl border border-base-content/[0.06]">
          <Icon size={24} aria-hidden="true" />
        </div>
      ) : null}
      <div className="space-y-1 max-w-md">
        <p className="font-display text-lg font-medium text-base-content tracking-tight">{title}</p>
        {description && (
          <p className="text-base-content/65 text-sm leading-relaxed">{description}</p>
        )}
      </div>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

/**
 * A live state as a capsule with a dot: daisyUI's `status` in the theme's success, warning or error, and a
 * `halo` of the same colour (`styles/main.css`) where it is live.
 */
export function StatusDot({ status }: { status: string | null }) {
  const isConnected = status === "connected" || status === "running" || status === "ok";
  const isConnecting = status === "connecting" || status === "reconnecting";
  const isDead = status === "dead" || status === "error";

  const dotTone =
    status === null
      ? "bg-base-content/30"
      : isConnected
        ? "status-success halo"
        : isConnecting
          ? "status-warning halo animate-pulse"
          : isDead
            ? "status-error halo"
            : "bg-base-content/30";

  const badgeTone =
    status === null
      ? "bg-base-content/5 text-base-content/65"
      : isConnected
        ? "bg-success/10 text-success border border-success/20"
        : isConnecting
          ? "bg-warning/10 text-warning border border-warning/20"
          : isDead
            ? "bg-error/10 text-error border border-error/20"
            : "bg-base-content/5 text-base-content/65";

  return (
    <span className={cn("inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-xs font-medium", badgeTone)}>
      <span className={cn("status size-1.5 rounded-full shrink-0", dotTone)} />
      <span className="capitalize">{status ?? "not started"}</span>
    </span>
  );
}

/**
 * A clean inline error banner with Lucide status icon. `role="alert"`, so a reader announces it when it appears. What
 * it says is `failureWords`: a route's everyday words, and its own under Details (0.8.20); a route's error and what to
 * do about it where it gave no others.
 */
export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const { said: words, detail } = failureWords(error);
  const said = <span className="font-medium">{words}</span>;
  return (
    <div role="alert" className="alert alert-error bg-error/10 text-error border border-error/20 rounded-xl p-3 text-xs flex items-center gap-2">
      <AlertCircle size={15} className="shrink-0" />
      {detail ? (
        <div className="min-w-0 space-y-1">
          {said}
          <Details>
            {/* A line for the error and one for its note, as the CLI prints them; a long path still wraps. */}
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{detail}</p>
          </Details>
        </div>
      ) : (
        said
      )}
    </div>
  );
}
