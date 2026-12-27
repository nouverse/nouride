/**
 * Something a mission's agent wants a yes for before it does it: a command, a folder, a tool it is asked about. What
 * its agent says the command is for stands over the command itself, which is what is decided on. Every answer the card
 * has elsewhere is here too.
 */

import type { ApprovalDecision, ApprovalRequest } from "@nouride/wire";
import { ApprovalAnswers, Preview } from "@/commons/components/approvals/ApprovalParts";
import { Words } from "@/commons/components/ui/Words";
import { askedAs } from "@/commons/lib/asked-as";
import { commandFor, wantsSaid, whyAsked } from "../lib/follow-up";
import { AskCard } from "./AskCard";

export function WaitingYes({ request, agent, first, pending, now, onAnswer }: { request: ApprovalRequest; agent: string; /** The first of those that wait: where the strip on Progress leads. */ first: boolean; pending: boolean; now: number; onAnswer: (request: ApprovalRequest, decision: ApprovalDecision) => void }) {
  const { question, more, whole } = askedAs({ ...request, kind: request.preview?.kind });
  const why = whyAsked(more, request.preview);
  const title = question ?? commandFor(request);
  return (
    <AskCard agentId={request.agentId} said={wantsSaid({ ...request, kind: request.preview?.kind }, agent)} at={request.requestedAt} now={now} kind="yes" aim={first ? "yes" : undefined}>
      <div className="space-y-2">
        {title && <p className="text-base leading-[1.45] font-semibold [overflow-wrap:anywhere]">{title}</p>}
        {whole ? null : <Preview {...(request.preview ? { preview: request.preview } : {})} params={request.params} />}
        {why && (
          <p className="text-sm text-base-content/70 [overflow-wrap:anywhere]">
            <Words text={why} />
          </p>
        )}
      </div>
      <div className="mt-3.5">
        <ApprovalAnswers request={request} pending={pending} onAnswer={onAnswer} end />
      </div>
    </AskCard>
  );
}
