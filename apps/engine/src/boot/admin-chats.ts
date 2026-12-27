/**
 * Where a question only an admin answers is put in front of each admin (0.8.10, `ApprovalPrompts.adminChats`): their own
 * chat (`person-chat.ts`). One chat an admin.
 */

import type { GlobalConfig } from "@nouride/shared";
import { LOCAL_GATEWAY_ID } from "@/modules/gateways/local.ts";
import { accountsOf } from "./morning-lines.ts";
import { type PersonChat, personChat, type PersonChatSources } from "./person-chat.ts";

export function adminChatsOf(
  params: PersonChatSources & {
    config: () => Pick<GlobalConfig, "people">;
    /** An admin by People: their dashboard account holds the admin role (`Pipeline.isAdmin`). */
    isAdmin: (who: { gatewayId: string; senderId: string }) => boolean;
  },
): () => PersonChat[] {
  return () =>
    params
      .config()
      .people.filter((person) => accountsOf(person).some((one) => one.platform === "web" && params.isAdmin({ gatewayId: LOCAL_GATEWAY_ID, senderId: one.account })))
      .flatMap((person) => personChat(params, person) ?? []);
}
