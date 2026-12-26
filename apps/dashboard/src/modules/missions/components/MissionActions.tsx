/**
 * What can be said about a mission and to it now, beside its name. Ask comes first, in every state: a chat with its
 * agent about it, which changes nothing in it. Then Tell while its agent reads what it is told, and Pause, Resume,
 * Continue, Accept and Stop, each only when it applies (`actionsFor`), then Delete once it has ended, or while it is
 * still a draft, which goes at once. The one it waits for is the page's one button; the rest are words, so that five of
 * them stand on a phone. Answer is not here: it is under the question it answers. One that ended short has Continue while
 * its folder is kept. One that is done has Reopen there, a word like the others: nothing is left to go on with, and
 * "Continue" as the page's one button read as if something were. Both ask what is still missing before they open it again.
 *
 * Stop, Accept as it is and Delete ask first, since what they end does not come back; Pause does not, since Resume takes
 * it back. On a mission the reader only reads there is Ask alone: it is another person's to stop, continue and accept.
 */

import type { ReactNode } from "react";
import type { MissionVerb, MissionView } from "@nouride/wire";
import { ApiError } from "@/commons/lib/api.client";
import { useConfirm } from "@/commons/components/ui/confirm";
import { useToast } from "@/commons/components/ui/toast";
import { readsOnly } from "@/commons/lib/by-person";
import { isDraft } from "@/commons/lib/mission-waits";
import { cn } from "@/commons/lib/utils";
import { actionsFor, shortId } from "../lib/mission";

/** A word among the others, and what it may look like: the one the mission waits for, one that is the reader's, one that ends something. */
const LOOK = {
  plain: "btn-ghost px-2.5",
  // First or last in the row, its own edge is what lines up with the page's, not its word.
  main: "btn-primary mx-1.5 px-5 first:ml-2.5 @4xl/mission:first:ml-1.5 @4xl/mission:last:mr-2.5",
  mine: "btn-ghost px-2.5 text-secondary",
  ends: "btn-ghost px-2.5 text-error hover:bg-error/10",
} as const;

export function MissionActions({
  mission,
  agent,
  writable,
  pending,
  onAct,
  onAsk,
  onTell,
  onAgain,
  onDelete,
}: {
  mission: MissionView;
  /** The name its agent goes by. */
  agent: string;
  writable: boolean;
  pending: boolean;
  onAct: (verb: MissionVerb) => void;
  /** The chat with its agent about it. Absent where nobody answers there, or the reader sends nothing. */
  onAsk?: (() => void) | undefined;
  /** Its box for a note, wherever the reader is on the page. Absent where nothing would read one. */
  onTell?: (() => void) | undefined;
  /** The same box for what is still missing, on one that ended. Absent where it cannot go on. */
  onAgain?: (() => void) | undefined;
  /** Rejects with the daemon's refusal; a 409 with a note is the one `force` gets past — work nobody committed. */
  onDelete: (force: boolean) => Promise<unknown>;
}) {
  const { ask, dialog } = useConfirm();
  const toast = useToast();

  async function deleteIt(): Promise<void> {
    const yes = await ask({
      title: `Delete mission ${shortId(mission.id)}?`,
      body: "Its record, its conversation and checklist, and the folder Nouride made for it go, and do not come back. A folder you named and its branch stay.",
      confirmLabel: "Delete it",
    });
    if (!yes) return;
    try {
      await onDelete(false);
    } catch (error) {
      // Work nobody kept is the one refusal force gets past: a 409 with a note, the CLI's `--force` hint, beside the
      // page's own words since 0.8.20.
      if (!(error instanceof ApiError && error.status === 409 && (error.note ?? error.server?.note))) {
        toast.error("Could not delete it", error);
        return;
      }
      // Its everyday words say what is lost; an older server's are the CLI's, and the page says it after them.
      const body = error.server ? error.message : `${error.message} Deleted anyway, it is lost.`;
      const anyway = await ask({ title: "Delete it with that work?", body, confirmLabel: "Delete anyway" });
      if (anyway) await onDelete(true).catch((again: unknown) => toast.error("Could not delete it", again));
    }
  }

  /** A draft has run nothing: deleted, it is gone at once with its folder and brief, and is in no list after. */
  async function dropDraft(): Promise<void> {
    const yes = await ask({ title: `Delete draft ${shortId(mission.id)}?`, body: "Nothing has run. Its brief and the folder Nouride made for it go with it, and it does not come back.", confirmLabel: "Delete it" });
    if (yes) await onDelete(false).catch((error: unknown) => toast.error("Could not delete it", error));
  }

  async function acceptAsItIs(): Promise<void> {
    const yes = await ask({
      title: `Accept mission ${shortId(mission.id)} as it is?`,
      body: "It ends as done now, without its checks passing, and its record says so. Its folder and branch stay as they are.",
      confirmLabel: "Accept it",
    });
    if (yes) onAct("accept");
  }

  async function stop(): Promise<void> {
    const yes = await ask({ title: `Stop mission ${shortId(mission.id)}?`, body: "Its turn at work is cut off and it ends as stopped. What it wrote in its folder stays; it does not start again.", confirmLabel: "Stop it" });
    if (yes) onAct("stop");
  }

  const theirs = !readsOnly(mission);
  if (!theirs && !onAsk) return null;
  const actions = theirs ? actionsFor(mission) : [];
  const draft = theirs && isDraft(mission);
  const word = (label: string, press: () => void, look: keyof typeof LOOK = "plain", title?: string): ReactNode => (
    <button type="button" className={cn("btn h-11 text-sm font-semibold", LOOK[look])} disabled={!writable || pending} onClick={press} title={title}>
      {label}
    </button>
  );
  return (
    <>
      {dialog}
      {/* At the page's own edge: a word's room to be pressed runs past it, so the words line up with what is under them. */}
      <div className={cn("flex flex-wrap items-center gap-y-1 @4xl/mission:-mr-2.5 @4xl/mission:shrink-0 @4xl/mission:flex-nowrap", !onAsk && "-ml-2.5 @4xl/mission:ml-0")} data-actions>
        {onAsk && (
          <button type="button" className="btn h-11 rounded-full border-secondary/45 bg-transparent px-4 text-sm font-semibold text-secondary hover:bg-secondary/10" onClick={onAsk} aria-label={`Ask ${agent} about this mission`} data-ask-agent>
            <span>
              Ask {agent}
              <span className="@max-2xl/mission:hidden"> about this mission</span>
            </span>
          </button>
        )}
        {theirs && onTell && word(`Tell ${agent}`, onTell, "mine")}
        {theirs && onAgain && (mission.seen === "done" ? word("Reopen", onAgain, "plain", "Say what is still missing, and it goes on from here.") : word("Continue", onAgain, "main"))}
        {actions.includes("accept") && word(draft ? "Start it" : "Accept", () => onAct("accept"), "main")}
        {actions.includes("continue") && !draft && word("Continue", () => onAct("continue"), actions.includes("accept") ? "plain" : "main")}
        {actions.includes("startAnyway") && word("Start it anyway", () => onAct("continue"), "main")}
        {actions.includes("resume") && word("Resume", () => onAct("continue"), "main")}
        {actions.includes("pause") && word("Pause", () => onAct("pause"), "plain", "Hold it where it is. Its work is kept, and Resume goes on.")}
        {actions.includes("acceptAsIs") && word("Accept as it is", () => void acceptAsItIs())}
        {actions.includes("stop") && !draft && word("Stop", () => void stop(), "ends")}
        {draft && word("Delete", () => void dropDraft(), "ends")}
        {actions.includes("delete") && word("Delete", () => void deleteIt(), "ends")}
      </div>
    </>
  );
}
