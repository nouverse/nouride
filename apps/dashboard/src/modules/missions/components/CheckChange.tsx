/**
 * A check its agent wants another put in place of: why, the one there is and the one it proposes, each whole, and the
 * reader's yes or no to it. No box for words: anything else is a note, told in the box under this card.
 */

import type { MissionAnswered, MissionCheckChange, MissionView } from "@nouride/wire";
import { Markdown } from "@/commons/components/ui/Markdown";
import { questionParts } from "@/commons/lib/question";
import { meanwhile, wantsCheck } from "../lib/follow-up";
import { AskCard } from "./AskCard";

/** The check there is over the one to put in its place. */
export function TwoChecks({ change }: { change: MissionCheckChange }) {
  return (
    <dl className="space-y-1 rounded-xl border border-base-content/10 bg-base-200/80 p-3 font-mono text-xs leading-relaxed" data-two-checks>
      {(["old", "new"] as const).map((which) => (
        <div key={which} className="flex gap-3">
          <dt className="shrink-0 text-base-content/65">{which}</dt>
          <dd className="min-w-0 whitespace-pre-wrap text-base-content/95 [overflow-wrap:anywhere]">{change[which]}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CheckChange({ mission, asked, change, agent, pending, now, onAnswer }: { mission: MissionView; asked: MissionAnswered; change: MissionCheckChange; agent: string; pending: boolean; now: number; onAnswer: (word: "Agree" | "Refuse") => void }) {
  const { first, rest } = questionParts(asked.question);
  return (
    <AskCard agentId={mission.agentId} said={wantsCheck(agent)} at={asked.at} now={now} kind="yes" aim="question">
      <div className="space-y-2">
        <p className="text-base leading-[1.45] font-semibold [overflow-wrap:anywhere]">{first}</p>
        {rest && (
          <div className="text-base-content/85">
            <Markdown source={rest} />
          </div>
        )}
        <TwoChecks change={change} />
      </div>
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] text-base-content/70">{meanwhile(mission, asked, agent)}</p>
        <div className="ml-auto flex gap-2">
          <button type="button" className="btn btn-ghost h-11 border border-base-content/10 px-5 text-sm hover:border-error/30 hover:bg-error/10 hover:text-error" disabled={pending} onClick={() => onAnswer("Refuse")}>
            Refuse
          </button>
          <button type="button" className="btn btn-primary h-11 px-5 text-sm" disabled={pending} onClick={() => onAnswer("Agree")}>
            Agree
          </button>
        </div>
      </div>
    </AskCard>
  );
}
