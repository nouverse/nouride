/**
 * `approvals`: what waits for the yes of the connection's person, and answering it in their place.
 *
 * The one permission that says yes for somebody, so it is granted on its own and stays narrow. An app sees the
 * questions its person would see on their Approvals page, of the agents it has. It allows one call or denies it, and
 * never "always". What only an admin answers, or is asked of a person at every level of approvals, it may show and not
 * answer: those are the questions no setting answers for anybody either. Nor what an app asked for by itself, which
 * would be the app's own yes.
 */

import { askedAtEveryLevel } from "@nouride/policy";
import { adminOnly, type ApprovalRequest, isAppChat } from "@nouride/shared";
import { connectionOf, isDirectChat } from "@/modules/gateways/app.ts";
import { approvalAsked } from "./approval-asked.ts";
import { type AppCaller, asText, firstOf, personTools, type PersonToolSources } from "./person-tools.ts";
import { answered, refused, type ToolGroup } from "./tool-group.ts";

/** The questions of a connection's agents that are its person's to answer (`boot/app-work.ts`). */
export interface AppApprovals {
  /** Those that wait now, the oldest first. */
  pending(caller: AppCaller): ApprovalRequest[];
  /** Answered as that person, through the app; false for one that no longer waits. */
  answer(caller: AppCaller, request: ApprovalRequest, allow: boolean): boolean;
  /** Somebody reads what is asked here: a question is worth asking (`ApprovalReach`). */
  watched(): void;
}

const theirsAlone = (request: ApprovalRequest): boolean => adminOnly(request) || askedAtEveryLevel(request.hardlineClass) || isDirectChat(request.chatId);

export function approvalTools(approvals: AppApprovals, from: PersonToolSources): ToolGroup {
  const row = (caller: AppCaller) => (request: ApprovalRequest) => ({
    ...approvalAsked(request),
    ...(isAppChat({ gatewayId: request.gateway }) && !isDirectChat(request.chatId) && connectionOf(request.chatId) === caller.connection ? { conversation: request.chatId } : {}),
    ...(theirsAlone(request) ? { only_they_answer: true } : {}),
  });
  return personTools(
    [
      {
        scope: "approvals",
        without: "see or answer approvals",
        name: "approvals_list",
        description:
          "What waits for the yes of the person you act for: what each agent wants to do, and why. `conversation` names the one of yours it was asked in. " +
          "`only_they_answer`: you may show it to them and not answer it.",
        parameters: { type: "object", properties: {} },
        readOnly: true,
        run: (caller) => {
          approvals.watched();
          const { rows, more } = firstOf(approvals.pending(caller), row(caller));
          return answered({ approvals: rows, ...(more ? { more } : {}) });
        },
      },
      {
        scope: "approvals",
        without: "see or answer approvals",
        name: "approval_answer",
        description: "Answer one in their place, only as they told you to: `allow` lets that one call run, `deny` refuses it. The agent goes on from there.",
        parameters: {
          type: "object",
          properties: { approval: { type: "string", description: "Its `id`, as approvals_list gives it." }, answer: { type: "string", enum: ["allow", "deny"], description: "What they said." } },
          required: ["approval", "answer"],
        },
        run: (caller, args) => {
          if (args.answer !== "allow" && args.answer !== "deny") return refused("`answer` is `allow` or `deny`.");
          const request = approvals.pending(caller).find(({ id }) => id === asText(args.approval));
          if (!request) return refused("Nothing with that id waits for an answer. approvals_list has what does.");
          if (theirsAlone(request)) return refused("Only a person answers this one: in their chat, or on the Approvals page.");
          const allow = args.answer === "allow";
          if (!approvals.answer(caller, request, allow)) return refused("It was answered already, or its time ran out.");
          return answered({ approval: request.id, agent: request.agentId, answered: allow ? "allowed once" : "denied" });
        },
      },
    ],
    from,
    { approvals: "what waits for a yes, and answering it for its person (`approval_answer`)" },
    {
      scope: "approvals",
      tell: (caller, happened) => {
        const request = happened.kind === "question" ? approvals.pending(caller).find(({ id }) => id === happened.id) : undefined;
        // One a call of its own waits on is that call's to say.
        if (!request || (isDirectChat(request.chatId) && connectionOf(request.chatId) === caller.connection)) return null;
        return { level: "notice", data: { event: "approval", text: `${from.agents.get(request.agentId)?.config.displayName || request.agentId} waits for its owner's yes.`, approval: row(caller)(request) } };
      },
    },
  );
}
