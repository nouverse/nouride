/**
 * Somebody waiting to be let in, answered from the chat that is told of them: Let in and Ignore under the alert in
 * the operator's chat. The alert named a command for a terminal and a page of the dashboard, and the operator read it on a
 * phone, where neither is to hand: the person waited until they were back at a computer.
 *
 * Let in does what `nouride access approve <code>` does, no more: who they are under People is still the dashboard's
 * to say. An admin's alone, as it is there: letting somebody in hands them the agents on this install.
 *
 * Which request a message asks about is kept in memory, so a press after the request was answered somewhere else
 * says by name what became of it. After a restart it says only that the request waits no more.
 */

import { createLogger, type ButtonPress, type MessageButton, type PressAnswer } from "@nouride/shared";
import type { Notifier } from "@/commons/notify.ts";
import type { AccessPort, SenderRecord } from "./access.store.ts";

const log = createLogger("access.asks");

/** What a press carries: `pair:yes:<code>` or `pair:no:<code>`, the code as the store makes it. */
const PRESS = /^pair:(yes|no):([A-Z0-9-]{4,16})$/;

/** What the person who waited is told in the chat they wrote from, once they are let in: so they try again. */
const LET_IN_NOTICE = "You are approved. Go ahead, message me again.";

export function pairButtons(code: string): MessageButton[] {
  return [
    { label: "Let in", data: `pair:yes:${code}`, style: "positive" },
    { label: "Ignore", data: `pair:no:${code}`, style: "negative" },
  ];
}

/** What the operator is told of somebody waiting: with the terminal's command and the page only where no button goes. */
export function pairAlert(who: string, gatewayId: string, code: string, buttons: boolean): string {
  return buttons
    ? `${who} wants to talk to ${gatewayId}. Who they are under People is set on the dashboard's Access page.`
    : `${who} wants to talk to ${gatewayId}. Approve on the dashboard's Access page or with \`nouride access approve ${code}\`, or ignore them.`;
}

export interface PairAsksDeps {
  access: Pick<AccessPort, "approveByCode" | "resolve" | "get" | "pendingByCode">;
  notifier: Pick<Notifier, "toChat">;
  /** An admin by People: who may let somebody in. */
  isAdmin: (who: { gatewayId: string; senderId: string }) => boolean;
}

export class PairAsks {
  /** Who each code was made for, since this process began: for a press that comes after the request was answered. */
  private readonly asked = new Map<string, { gatewayId: string; senderId: string; name: string }>();

  constructor(private readonly deps: PairAsksDeps) {}

  owns(data: string): boolean {
    return data.startsWith("pair:");
  }

  /** The alert went out for this code: remembered, so a late press can say what became of the request. */
  asking(code: string, who: { gatewayId: string; senderId: string; name: string }): void {
    this.asked.set(code, who);
  }

  async press(press: ButtonPress): Promise<PressAnswer> {
    const match = PRESS.exec(press.data);
    if (!match) return { notice: "That button is not one I know any more." };
    if (!this.deps.isAdmin(press)) return { notice: "Only an admin can let somebody in." };
    const code = match[2]!;
    const by = `${press.gatewayId}:${press.senderId}`;
    const who = press.senderName || press.senderId;
    const waiting = this.deps.access.pendingByCode(code);
    if (!waiting) return this.late(code);
    const name = waiting.senderName ?? waiting.senderId;
    this.asked.delete(code);
    if (match[1] === "no") {
      if (!this.deps.access.resolve(waiting.gatewayId, waiting.senderId, "denied", by)) return this.late(code);
      log.info("a request to be let in ignored from a button", { gateway_id: waiting.gatewayId, sender: waiting.senderId, by });
      return { notice: "Ignored.", settled: `🚫 ${name} was not let in to ${waiting.gatewayId}. Ignored by ${who}.` };
    }
    const record = this.deps.access.approveByCode(code, by);
    if (!record) return this.late(code);
    log.info("somebody let in from a button", { gateway_id: record.gatewayId, sender: record.senderId, by });
    tellLetIn(this.deps.notifier, record);
    return { notice: "Let in.", settled: `✅ ${name} can talk to ${record.gatewayId} now. Let in by ${who}.` };
  }

  /** A press on a request that waits no more: what became of it, where this process still knows whose it was. */
  private late(code: string): PressAnswer {
    const whose = this.asked.get(code);
    const now = whose ? this.deps.access.get(whose.gatewayId, whose.senderId)?.status : undefined;
    this.asked.delete(code);
    if (whose && now && now !== "pending") return { notice: `${whose.name} is already ${now}.`, settled: `⌛ ${whose.name}: already ${now}.` };
    return { notice: "That request is no longer waiting.", settled: "⌛ No longer waiting: it was answered already, or its code ran out." };
  }
}

/** Told in the conversation they wrote from, so they know to try again and do not go on waiting. */
export function tellLetIn(notifier: Pick<Notifier, "toChat"> | undefined, record: Pick<SenderRecord, "gatewayId" | "chatId">): void {
  if (record.chatId) void notifier?.toChat({ gatewayId: record.gatewayId, chatId: record.chatId }, LET_IN_NOTICE);
}
