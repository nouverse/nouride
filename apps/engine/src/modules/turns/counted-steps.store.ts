/**
 * How many steps a turn took, as its own line counts them (`Steps.tsx` in the dashboard): a call, or a wait on a person.
 */

import type { SqliteDb } from "@nouride/runtime";
import type { TurnStep } from "./turns.store.ts";

export const isCounted = (step: Pick<TurnStep, "kind">): boolean => step.kind === "tool" || step.kind === "waiting";

/**
 * The steps a chat's turns took, and a turn recorded without its steps by its tool calls. A mission's page says it
 * beside its turns; tool calls alone said 8 above turns listed as 8 and 3.
 */
export function stepsTaken(db: SqliteDb, chat: { gatewayId: string; chatId: string }, stepsFor: (turnIds: string[]) => Map<string, TurnStep[]>): number {
  const rows = db
    .prepare<{ id: string; tool_calls: number }>("SELECT id, tool_calls FROM turn_records WHERE gateway_id = ? AND chat_id = ?")
    .all(chat.gatewayId, chat.chatId);
  const steps = stepsFor(rows.map((row) => row.id));
  return rows.reduce((sum, row) => sum + ((steps.get(row.id) ?? []).filter(isCounted).length || row.tool_calls), 0);
}
