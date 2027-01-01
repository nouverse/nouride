/**
 * A question that waits for a person's yes, as an app is told it: enough to say what is asked and why, in the words the
 * person sees it in.
 */

import { askedAtEveryLevel } from "@nouride/policy";
import { adminOnly, type ApprovalRequest, askedAbout, asksInWords } from "@nouride/shared";
import { isDirectChat } from "@/modules/gateways/app.ts";

/** Said on a call that waits for one, to a client that hears how its calls go. */
export const WAITS_FOR_A_YES = "Waiting for its owner's yes.";

export interface AppApproval {
  id: string;
  agent: string;
  tool: string;
  /** The command, the file or what else is asked for; absent where the tool's name says it all. */
  what?: string;
  /** The question whole, where the call does not say what a yes gives: a folder, a setting, a copy of what is another's. */
  question?: string;
  why?: string;
  asked: string;
  /** No app answers it, whatever else it may do: a person does. */
  only_they_answer?: true;
}

/**
 * What only an admin answers, or a person at every level of approvals: the questions no setting answers for anybody
 * either. And what an app asked for by itself, which would be the app's own yes.
 */
export const theirsAlone = (request: ApprovalRequest): boolean => adminOnly(request) || askedAtEveryLevel(request.hardlineClass) || isDirectChat(request.chatId);

export function approvalAsked(request: ApprovalRequest): AppApproval {
  const what = askedAbout(request);
  return {
    id: request.id,
    agent: request.agentId,
    tool: request.tool,
    ...(what ? { what } : {}),
    ...(request.reason ? { [asksInWords(request) ? "question" : "why"]: request.reason } : {}),
    asked: new Date(request.requestedAt).toISOString(),
    ...(theirsAlone(request) ? { only_they_answer: true as const } : {}),
  };
}
