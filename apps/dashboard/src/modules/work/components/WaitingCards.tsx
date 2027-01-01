/**
 * What waits for the person, a card each, answered where it is read: a tool call an agent is blocked on (a yes, by
 * `yesTo`, or Deny) and a step of an automation that asks before it goes on (Continue, Stop). A mission that waits is a row of the
 * Missions card under them (`MissionsCard`), which opens its page: a mission's row holds no button.
 */

import type { ApprovalDecision, ApprovalRequest, WaitingStep } from "@nouride/wire";
import { ApprovalCard } from "@/commons/components/approvals/ApprovalCard";
import { WaitingStepCard } from "@/commons/components/jobs/WaitingStepCard";

export function WaitingCards({
  approvals,
  steps,
  nameOf,
  canAnswer,
  answering,
  onAnswer,
}: {
  approvals: readonly ApprovalRequest[];
  steps: readonly WaitingStep[];
  nameOf: (agentId: string) => string;
  canAnswer: boolean;
  /** An approval's answer is on its way. */
  answering: boolean;
  onAnswer: (request: ApprovalRequest, decision: ApprovalDecision) => void;
}) {
  if (approvals.length + steps.length === 0) return null;
  return (
    // A grid's column is as wide as its widest word unless its cards may be narrower: a path in one card pushed the next.
    <div data-overview="waiting" className="grid grid-cols-1 items-start gap-4 *:min-w-0 lg:grid-cols-2">
      {approvals.map((request) => (
        <ApprovalCard key={request.id} request={request} pending={answering} onAnswer={onAnswer} />
      ))}
      {steps.map((step) => (
        <WaitingStepCard key={step.runId} step={step} agent={nameOf(step.agentId)} canAnswer={canAnswer} />
      ))}
    </div>
  );
}
