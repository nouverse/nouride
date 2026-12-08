/**
 * A mission's question among what waits on Work's overview: who asks, which mission it is from, the question in the
 * agent's own words, and the answer given here, as the Missions board's card takes one. It used to be a line that
 * opened the mission's page, where the question was read a second time before it could be answered.
 *
 * The question keeps its lines: a mission lists its options under it, a line each. Whoever may not change the mission
 * reads the question and opens it, with no answer to give.
 */

import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { MissionAnswered, MissionView } from "@nouride/wire";
import { Tag } from "@/commons/components/ui/Tag";
import { useMissionAct } from "@/commons/hooks/use-mission-act";
import { missionName } from "@/commons/lib/mission-name";
import { asksWhileWorking } from "@/commons/lib/mission-waits";

export function MissionQuestionCard({ mission, question, agent, canAnswer }: { mission: MissionView; question: MissionAnswered; /** The asking agent's name. */ agent: string; canAnswer: boolean }) {
  const act = useMissionAct(mission.id);
  const [answering, setAnswering] = useState(false);
  const [answer, setAnswer] = useState("");
  return (
    <div data-question={mission.id} className="flex w-full min-w-0 flex-col gap-3 rounded-[22px] border border-base-content/[0.08] bg-base-100 p-4 shadow-soft sm:p-5">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-base-content/70">
        <Tag tone="needs">A question</Tag>
        <span className="font-semibold text-base-content">{agent}</span>
        <span className="min-w-0 [overflow-wrap:anywhere]" title={mission.goal}>
          from the mission {missionName(mission)}
        </span>
      </p>
      <blockquote className="text-[15px] leading-snug font-medium whitespace-pre-line text-base-content [overflow-wrap:anywhere]">“{question.question.trim()}”</blockquote>
      {asksWhileWorking(mission) ? <p className="text-xs text-base-content/65">It works on meanwhile. Your answer reaches it while it works.</p> : null}

      {answering ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!answer.trim()) return;
            act.mutate({ verb: "answer", text: answer.trim() }, { onSuccess: () => (setAnswering(false), setAnswer("")) });
          }}
        >
          <textarea className="textarea textarea-sm w-full rounded-xl" rows={2} aria-label="Your answer" value={answer} onChange={(event) => setAnswer(event.target.value)} autoFocus />
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary btn-sm min-h-11 rounded-xl sm:min-h-8" disabled={act.isPending || !answer.trim()}>
              Send
            </button>
            <button type="button" className="btn btn-ghost btn-sm min-h-11 rounded-xl sm:min-h-8" onClick={() => setAnswering(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {canAnswer ? (
            <button type="button" className="btn btn-primary btn-sm max-sm:flex-1" onClick={() => setAnswering(true)}>
              Answer
            </button>
          ) : null}
          <Link to="/missions/$missionId" params={{ missionId: mission.id }} className="btn btn-sm btn-ghost border border-base-content/10">
            Open the mission
          </Link>
        </div>
      )}
    </div>
  );
}
