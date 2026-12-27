/**
 * A question that waits for a person's yes, as an app is told it: enough to say what is asked and why, in the words the
 * person sees it in.
 */

import { type ApprovalRequest, commandAsked, previewHeadline } from "@nouride/shared";

export interface AppApproval {
  id: string;
  agent: string;
  tool: string;
  /** The command, the file or what else is asked for; absent where the tool's name says it all. */
  what?: string;
  why?: string;
  asked: string;
}

export function approvalAsked(request: ApprovalRequest): AppApproval {
  const what = commandAsked(request) ?? (request.preview ? previewHeadline(request.preview) : "");
  return {
    id: request.id,
    agent: request.agentId,
    tool: request.tool,
    ...(what ? { what } : {}),
    ...(request.reason ? { why: request.reason } : {}),
    asked: new Date(request.requestedAt).toISOString(),
  };
}
