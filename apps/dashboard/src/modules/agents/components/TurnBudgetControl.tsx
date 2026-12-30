/**
 * How long a reply may go without a step, for every agent that does not say otherwise.
 *
 * The clock's half of `ToolBudgetControl`, and its own card rather than a second field on that one: how much a reply
 * may do and how long it may be silent are different questions in different units, and the fix for one is not the fix
 * for the other.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { api } from "@/commons/lib/api";
import { AdminsOnlyNote } from "@/commons/components/ui/AdminsOnlyNote";
import { isAdmin, useMe } from "@/commons/lib/session";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { useSaved } from "@/commons/hooks/use-saved";

export function TurnBudgetControl() {
  const me = useMe();
  const policy = useQuery({ queryKey: ["turn-seconds"], queryFn: api.turnSecondsPolicy, retry: false });
  const queryClient = useQueryClient();
  const saved = useSaved();

  const [draft, setDraft] = useState<string | null>(null);
  // Cleared whenever the daemon reports a different value — another operator's change, or our own.
  useEffect(() => {
    setDraft(null);
  }, [policy.data?.turnSeconds]);

  const save = useMutation({
    mutationFn: (value: number) => api.setTurnSeconds(value),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["turn-seconds"] });
      void queryClient.invalidateQueries({ queryKey: ["status"] });
      saved(
        result,
        `Turn budget set to ${result.turnSeconds}s`,
        "Live from the next turn.",
      );
    },
  });

  const data = policy.data;
  const current = data?.turnSeconds;
  const value = draft ?? (current === undefined ? "" : String(current));
  const parsed = Number(value);
  const writable = isAdmin(me.data ?? null) && (data?.editable ?? false);

  const outOfRange =
    value !== "" && (!Number.isInteger(parsed) || parsed < (data?.min ?? 30) || parsed > (data?.max ?? 3600));

  return (
    <Card
      title="Turn budget per reply"
      description="How long an agent may go without a step while it answers a message. Work that is still taking steps is not cut, however long it takes."
    >
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="text-xs opacity-70 mb-1 flex items-center gap-1.5">
            <Timer size={12} /> Seconds
          </span>
          <input
            type="number"
            className={`input input-sm w-36 tabular-nums ${outOfRange ? "input-error" : ""}`}
            min={data?.min}
            max={data?.max}
            value={value}
            disabled={!writable || policy.isLoading}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={!writable || save.isPending || outOfRange || value === "" || parsed === current}
          onClick={() => save.mutate(parsed)}
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
        {draft !== null && parsed !== current && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDraft(null)}>
            Cancel
          </button>
        )}
      </div>

      <p className="text-xs text-base-content/65 mt-3">
        Allowed {data?.min ?? 30}–{data?.max ?? 3600} seconds. What only waits on something slow, a build or a long test,
        is better as a background job, which does not hold the chat.
      </p>
      <p className="text-xs text-base-content/65 mt-2">
        Agents can override this in their own settings; ones that do not, follow this number.
      </p>
      <AdminsOnlyNote />
      <ErrorNote error={save.error ?? policy.error} />
    </Card>
  );
}
