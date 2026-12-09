/**
 * What waits for the person, a card each, answered where it is read: a tool call an agent is blocked on (Allow once,
 * Deny), a step of an automation that asks before it goes on (Continue, Stop), and a mission's question (Answer). A
 * mission that waits for something else, its result to accept or a limit to lift, is a card that opens its page, where
 * that is decided with the work in view.
 */

import type { ApprovalDecision, ApprovalRequest, MissionAnswered, MissionView, WaitingStep } from "@nouride/wire";
import { ApprovalCard } from "@/commons/components/approvals/ApprovalCard";
import { WaitingLink } from "@/commons/components/approvals/WaitingLink";
import { WaitingStepCard } from "@/commons/components/jobs/WaitingStepCard";
import { missionName } from "@/commons/lib/mission-name";
import { asksWhileWorking, openQuestion, waitingLine } from "@/commons/lib/mission-waits";
import { MissionQuestionCard } from "./MissionQuestionCard";

/** The question a mission can be answered now: one it waits on, or one it asked and works on past. */
function answerable(mission: MissionView): MissionAnswered | null {
  return asksWhileWorking(mission) || (mission.status === "waiting" && mission.waitKind === "input") ? openQuestion(mission) : null;
}

export function WaitingCards({
  approvals,
  steps,
  missions,
  nameOf,
  canAnswer,
  answering,
  onAnswer,
}: {
  approvals: readonly ApprovalRequest[];
  steps: readonly WaitingStep[];
  missions: readonly MissionView[];
  nameOf: (agentId: string) => string;
  canAnswer: boolean;
  /** An approval's answer is on its way. */
  answering: boolean;
  onAnswer: (request: ApprovalRequest, decision: ApprovalDecision) => void;
}) {
  if (approvals.length + steps.length + missions.length === 0) return null;
  return (
    // A grid's column is as wide as its widest word unless its cards may be narrower: a path in one card pushed the next.
    <div data-overview="waiting" className="grid grid-cols-1 items-start gap-4 *:min-w-0 lg:grid-cols-2">
      {approvals.map((request) => (
        <ApprovalCard key={request.id} request={request} pending={answering} onAnswer={onAnswer} />
      ))}
      {steps.map((step) => (
        <WaitingStepCard key={step.runId} step={step} agent={nameOf(step.agentId)} canAnswer={canAnswer} />
      ))}
      {missions.map((mission) => {
        const question = answerable(mission);
        return question ? (
          <MissionQuestionCard key={mission.id} mission={mission} question={question} agent={nameOf(mission.agentId)} canAnswer={canAnswer} />
        ) : (
          <WaitingLink key={mission.id} to="/missions/$missionId" params={{ missionId: mission.id }} tag={`Mission · ${nameOf(mission.agentId)}`} title={missionName(mission)} full={mission.goal} line={waitingLine(mission)} />
        );
      })}
    </div>
  );
}
