/**
 * How much an agent's model reads at a time, where that figure comes from, and whether the agent fits in it.
 *
 * A figure that is a guess is said as one, with how to state it. And an agent whose instructions and tools leave the
 * model no room for a conversation is refused before its turns start: the person who wrote to it is told in
 * the chat, and whoever chose the model reads it here, with the numbers its last turn measured.
 */

import type { AgentSummary } from "@nouride/wire";
import { Details } from "@/commons/components/ui/Details";
import { windowCompact, windowRefusal } from "@/commons/lib/agents";

/** Where the window a turn is budgeted at comes from, as the daemon reports it. */
const WINDOW_SOURCE: Record<"pack" | "gateway" | "table" | "default", string> = {
  pack: "set for this agent",
  gateway: "as its provider says",
  table: "as Nouride knows this model",
  default: "a guess",
};

export function AgentWindow({ agent }: { agent: Pick<AgentSummary, "contextWindow" | "windowFit"> | undefined }) {
  const budgeted = agent?.contextWindow;
  const refusal = windowRefusal(agent?.windowFit);
  const compact = windowCompact(agent?.windowFit);
  if (!budgeted && !refusal && !compact) return null;
  return (
    <>
      {budgeted && (
        <div className={`space-y-1 font-mono text-xs ${budgeted.source === "default" ? "text-warning" : "text-base-content/65"}`}>
          <p>
            Reads up to {budgeted.tokens.toLocaleString("en-US")} tokens at a time ({WINDOW_SOURCE[budgeted.source]}) {/* plain-words-ok: tokens, the unit a model's reading is counted in */}
          </p>
          {budgeted.source === "default" ? (
            <Details>
              <p>Set context_window in the agent's pack, or have the gateway state it.</p>
            </Details>
          ) : null}
        </div>
      )}
      {refusal ? <p className="text-error text-xs">{refusal}</p> : null}
      {compact ? <p className="text-warning text-xs">{compact}</p> : null}
    </>
  );
}
