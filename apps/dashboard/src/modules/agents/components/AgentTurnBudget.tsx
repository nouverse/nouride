/**
 * How long one agent may go without a step, or none of its own — which means it follows the daemon's.
 *
 * The same two states as `AgentToolBudget`, and the switch exists for the same reason: an agent with
 * no value of its own tracks the daemon's, while typing today's default into the field looks
 * identical and pins it for ever. The difference only surfaces months later, when somebody raises
 * the global and one agent quietly does not move.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { AgentSummary } from "@nouride/wire";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { useSaved } from "@/commons/hooks/use-saved";

export function AgentTurnBudget({ agent, editable }: { agent: AgentSummary; editable: boolean }) {
  const policy = useQuery({ queryKey: ["turn-seconds"], queryFn: api.turnSecondsPolicy, retry: false });
  const queryClient = useQueryClient();
  const saved = useSaved();

  const own = agent.maxTurnSeconds ?? null;
  const daemon = policy.data?.turnSeconds;

  const [overriding, setOverriding] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    setOverriding(null);
    setDraft(null);
  }, [own]);

  const save = useMutation({
    mutationFn: (value: number | null) => api.setAgentTurnSeconds(agent.id, value),
    onSuccess: async (result, value) => {
      await queryClient.invalidateQueries({ queryKey: ["status"] });
      saved(
        result,
        value === null
          ? `${agent.displayName || agent.id} follows the default again`
          : `${agent.displayName || agent.id} may go ${value}s without a step`,
        value === null
          ? `${daemon === undefined ? "It" : `Currently ${daemon}s, and it`} will track any change to that.`
          : "Live from this agent's next turn.",
      );
    },
  });

  const isOverriding = overriding ?? own !== null;
  const value = draft ?? String(own ?? daemon ?? "");
  const parsed = Number(value);
  const min = policy.data?.min ?? 30;
  const max = policy.data?.max ?? 3600;
  const outOfRange = !Number.isInteger(parsed) || parsed < min || parsed > max;

  const unchanged = isOverriding ? own === parsed : own === null;

  return (
    <Card
      title="Turn budget"
      description="How long this agent may go without a step while it answers a message. Work that is still taking steps is not cut, however long it takes."
    >
      <label className="flex items-center gap-3 cursor-pointer">
        <input
          type="checkbox"
          className="toggle toggle-sm toggle-primary"
          checked={isOverriding}
          disabled={!editable || save.isPending}
          onChange={(event) => {
            setOverriding(event.target.checked);
            setDraft(null);
          }}
        />
        <span className="text-sm">
          {isOverriding ? "This agent has its own clock" : "Follows the default"}
          {!isOverriding && daemon !== undefined && (
            <span className="text-base-content/65"> (currently {daemon}s, and it tracks changes to it)</span>
          )}
        </span>
      </label>

      {isOverriding && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label>
            <span className="text-xs opacity-70 mb-1 flex items-center gap-1.5">
              <Timer size={12} /> Seconds
            </span>
            <input
              type="number"
              className={`input input-sm w-36 tabular-nums ${outOfRange ? "input-error" : ""}`}
              min={min}
              max={max}
              value={value}
              disabled={!editable || save.isPending}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={!editable || save.isPending || unchanged || (isOverriding && outOfRange)}
          onClick={() => save.mutate(isOverriding ? parsed : null)}
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
        {!unchanged && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setOverriding(null);
              setDraft(null);
            }}
          >
            Cancel
          </button>
        )}
      </div>

      <p className="text-xs text-base-content/65 mt-3">
        Allowed {min}–{max} seconds. What only waits on something slow, a build or a long test, is better as a background
        job, which does not hold the chat.
      </p>
      <ErrorNote error={save.error} />
    </Card>
  );
}
