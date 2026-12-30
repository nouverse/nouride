/**
 * Who may talk to the agents: who is asking, the answers, and what was answered before.
 *
 * Its own module rather than more lines in `api.ts`, for the reason that file's budget note gives: a
 * new endpoint group belongs in a module of its own.
 *
 * A different queue from `approvals`, and confusing the two cost an operator an hour: the bot told them
 * to approve a pairing code, the dashboard's approval list was empty because that list is for *tool*
 * calls, and the only way to answer was a CLI command nothing had mentioned. The code expired while they
 * looked. **Approvals** are on Home and Work — an agent is stopped mid-turn. **Access** is its own page — a
 * person is asking to be let in. Neither borrows the other's word.
 */

import { control, post, request } from "./api.client";
import type { AccessEvent, AccessImported, AccessListing, AccessMode, SenderAnswer, SenderAnswered } from "@nouride/wire";

const senderQuery = (gatewayId: string, senderId: string) =>
  `gateway=${encodeURIComponent(gatewayId)}&sender=${encodeURIComponent(senderId)}`;

export const accessApi = {
  /**
   * `find`: the approved whose id or name holds it, where more are approved than a listing holds. `on`: these
   * connections' rows only, for a page that shows one agent's and searches its own.
   */
  access: (find?: string, on?: readonly string[]) => {
    const params = new URLSearchParams();
    if (find) params.set("q", find);
    for (const id of on ?? []) params.append("on", id);
    const asked = params.toString();
    return request<AccessListing>(`${control}/access${asked ? `?${asked}` : ""}`);
  },
  /** Turn pairing on or off. Live — the next inbound message is judged by the new mode, no restart. */
  setAccessMode: (mode: AccessMode) => post<{ ok: true; mode: AccessMode }>(`${control}/access/mode`, { mode }),
  /** An admin's: it hands them every agent, and "who they are" can hand them somebody's memory. */
  approveSender: (code: string, who?: { as: string; name?: string }) =>
    post<{ ok: boolean; warning?: string; plain?: string }>(`${control}/access/approve?${new URLSearchParams({ code, ...who })}`),
  answerSender: (action: SenderAnswer, gatewayId: string, senderId: string) =>
    post<SenderAnswered>(`${control}/access/${action}?${senderQuery(gatewayId, senderId)}`),
  /** `on`: these connections' only. `cut`: older ones are there and were not sent. */
  accessHistory: (on: readonly string[] = []) => {
    const asked = new URLSearchParams(on.map((id) => ["on", id])).toString();
    return request<{ entries: AccessEvent[]; cut: boolean }>(`${control}/access/history${asked ? `?${asked}` : ""}`);
  },
  /** A whole list let in ahead, as it was written or pasted: the daemon reads its lines. `dryRun` counts and writes nothing. An admin's. */
  importSenders: (list: { gateway: string; text: string; dryRun: boolean }) => post<AccessImported>(`${control}/access/import`, list),
};
