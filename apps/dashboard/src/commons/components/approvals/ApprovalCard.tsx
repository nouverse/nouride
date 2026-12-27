/**
 * The prompt a human decides from, in a browser.
 * Styled with Apple HIG: clear visual hierarchy, soft translucent backgrounds,
 * distinct addition/deletion highlighting, and tactile buttons.
 */

import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { Mascot } from "@/commons/components/brand/Mascot";
import { Tag } from "@/commons/components/ui/Tag";
import { Words } from "@/commons/components/ui/Words";
import type { ApprovalDecision, ApprovalRequest } from "@nouride/wire";
import { askedAs } from "@/commons/lib/asked-as";
import { ApprovalAnswers, Preview } from "./ApprovalParts";

/** An agent's name, from the list every page already holds; its id until that list is in. */
function useAgentName(id: string): string {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, staleTime: 30_000 });
  return status.data?.agents.find((agent) => agent.id === id)?.displayName || id;
}

export function ApprovalCard({
  request,
  onAnswer,
  pending,
  mascot = false,
}: {
  request: ApprovalRequest;
  onAnswer: (request: ApprovalRequest, decision: ApprovalDecision) => void;
  pending: boolean;
  /** The pointing cat beside it: on Home, where the first thing that needs you is pointed at. */
  mascot?: boolean;
}) {
  const agent = useAgentName(request.agentId);
  const { question, more, whole } = askedAs({ ...request, kind: request.preview?.kind });
  const { app } = request;
  const tool = <span className="font-mono text-base">{request.tool}</span>;
  return (
    <div className="flex w-full flex-col gap-3 rounded-[22px] border border-base-content/[0.08] bg-base-100 p-4 shadow-soft sm:p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Tag tone="needs">Needs you</Tag>
            {request.queued && <Tag>Not in the chat yet</Tag>}
          </div>
          {/* Both wrap inside a path: a phone's width holds less than one, and its end ran out of the card. */}
          <p className="font-display text-lg leading-snug font-medium text-base-content [overflow-wrap:anywhere]">
            {question ?? (app?.itself ? <>{app.name}, a connected app, asks to use {tool} as {agent}</> : <>{agent} asks to use {tool}</>)}
          </p>
          {more && <p className="text-sm text-base-content/70 [overflow-wrap:anywhere]"><Words text={more} /></p>}
          {/* The app is named once: by the question itself where it says who asks, and here where it does not. */}
          {app && (question || !app.itself) && (
            <p className="text-sm text-base-content/70 [overflow-wrap:anywhere]">
              Asked {app.itself ? "by" : "for"} {app.name}, a connected app.
            </p>
          )}
          {/* A chat is asked one question at a time, and every pending one is listed here: without this, the ones
              still waiting their turn there read as prompts lost on the way. */}
          {request.queued && (
            <p className="text-xs text-base-content/65">Waiting behind another question in its chat, so it has not been asked there yet. You can answer it here.</p>
          )}
        </div>
        {mascot && <Mascot pose="pointing" decorative className="w-16 max-sm:hidden" />}
      </div>

      {whole ? null : <Preview {...(request.preview ? { preview: request.preview } : {})} params={request.params} />}

      <ApprovalAnswers request={request} pending={pending} onAnswer={onAnswer} />
    </div>
  );
}
