/**
 * What a mission told its chat, drawn as the card it is: a mark for how it stands, its name, that in words, what it says
 * under it (its question, its result, what a draft is about), and Open. It stands where its agent's messages do, since it
 * is one: the work itself is on its page, which Open brings beside the chat where there is room (`OpenPaneContext`).
 *
 * Only a mission's last word wears its mark's colour, and one that asks its person for something only while it still
 * does (`mission-cards.ts`): the ones over it are what was said then, and stay, in grey.
 */

import { useContext } from "react";
import { Link } from "@tanstack/react-router";
import { CircleCheck, CircleDashed, CircleSlash, CircleX, Hand, Hourglass, Play, type LucideIcon } from "lucide-react";
import type { MissionCard, MissionMark } from "@nouride/wire";
import { OPEN } from "@/commons/components/artifacts/ArtifactCard";
import { OpenPaneContext } from "@/commons/components/pane/open";
import { Markdown } from "@/commons/components/ui/Markdown";
import { cn } from "@/commons/lib/utils";
import { AgentReply } from "./AgentReply";
import { MISSION_KIND } from "./mission-cards";

const MARKS: Record<MissionMark, { Icon: LucideIcon; tone: string }> = {
  draft: { Icon: CircleDashed, tone: "bg-secondary/15 text-secondary" },
  working: { Icon: Play, tone: "bg-primary/12 text-primary" },
  needs_you: { Icon: Hand, tone: "bg-warning/15 text-warning" },
  held: { Icon: Hourglass, tone: "bg-base-content/[0.08] text-base-content/70" },
  done: { Icon: CircleCheck, tone: "bg-success/15 text-success" },
  failed: { Icon: CircleX, tone: "bg-error/15 text-error" },
  stopped: { Icon: CircleSlash, tone: "bg-base-content/[0.08] text-base-content/70" },
};
/** One that something newer was said over. */
const PASSED = "bg-base-content/[0.06] text-base-content/65";

export function MissionNotice({ missionId, card, agentId, inForce, motion = "" }: { missionId: string; card: MissionCard; /** Whose mission it is. */ agentId: string | undefined; /** Still how it stands. */ inForce: boolean; motion?: string }) {
  const openBeside = useContext(OpenPaneContext);
  const { Icon, tone } = MARKS[card.mark];
  return (
    <AgentReply agentId={agentId} motion={motion}>
      <div className="w-full min-w-0 max-w-md overflow-hidden rounded-2xl border border-base-content/[0.12] bg-base-100" data-mission-card={missionId} data-mark={card.mark} data-in-force={inForce ? "" : undefined}>
        <div className="flex min-w-0 items-center gap-3 px-3 py-2.5">
          <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-[10px]", inForce ? tone : PASSED)}>
            <Icon size={16} />
          </span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <span className="line-clamp-2 text-sm font-semibold text-base-content">{card.title}</span>
            <span className="block text-xs text-base-content/65">{card.state}</span>
          </span>
          {openBeside ? (
            <button type="button" className={OPEN} aria-label={`Open ${card.title}`} onClick={() => openBeside({ kind: MISSION_KIND, id: missionId })} data-mission-open>
              Open
            </button>
          ) : (
            <Link to="/missions/$missionId" params={{ missionId }} className={OPEN} aria-label={`Open ${card.title}`} data-mission-open>
              Open
            </Link>
          )}
        </div>
        {card.words ? (
          <div className="border-t border-base-content/[0.08] px-3.5 py-3 text-base-content/85">
            <Markdown source={card.words} />
          </div>
        ) : null}
      </div>
    </AgentReply>
  );
}
