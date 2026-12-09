/**
 * Which tools one agent has, switched here and saved to its `[tools] enabled` — the line its preset
 * wrote when it was created. Admin only, as the route is: a tool switched on is a capability granted.
 *
 * An agent open to everyone holds none of them: it answers strangers, so Nouride gives it a few tools of its own
 * whatever this list says. The switches are shown locked while it is open, with why and the way to its Access tab,
 * and what they hold is kept for when it is closed.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { api } from "@/commons/lib/api";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { ToolPicker } from "./ToolPicker";

export function AgentTools({ agentId, tools, fresh = [], every = false, admin, open = false }: { agentId: string; tools: readonly string[]; /** Tools a later update added that this agent's list was never shown with. */ fresh?: readonly string[]; every?: boolean; admin: boolean; open?: boolean }) {
  const queryClient = useQueryClient();
  const presets = useQuery({ queryKey: ["agent-presets"], queryFn: api.agentPresets, staleTime: 5 * 60 * 1000 });
  const listed = new Set((presets.data?.groups ?? []).flatMap((group) => group.tools));
  // Only what a switch can show: a name this daemon does not offer (a tool of a build it is not) has none.
  const current = tools.filter((tool) => listed.has(tool));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Every tool is the star (`*`): today's tools and those a later update adds. Ticked, the boxes below are all on and
  // locked; unticked, they are the agent's list (on the star, every one of today's), picked one by one, saved as a list.
  const [everyPicked, setEveryPicked] = useState(every);
  useEffect(() => {
    setPicked(new Set(current));
    setEveryPicked(every);
  }, [presets.data, tools.join(","), every]);
  const dirty = everyPicked !== every || (!everyPicked && (picked.size !== current.length || current.some((tool) => !picked.has(tool))));

  const save = useShownMutation({
    mutationFn: () => api.setAgentTools(agentId, everyPicked ? ["*"] : [...picked]),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["status"] }),
  });

  return (
    <Card title="Tools" description="What this agent can use. It still checks with you before anything risky.">
      {presets.error ? <ErrorNote error={presets.error} /> : null}
      {open ? (
        <p className="mb-4 flex items-start gap-2 rounded-xl border border-base-content/10 bg-base-200/60 p-3 text-xs leading-relaxed" data-tools-locked>
          <Lock size={14} className="mt-0.5 shrink-0 text-base-content/60" aria-hidden="true" />
          <span>
            <span className="font-semibold">Switched off while this agent is open to everyone.</span> It answers people you do not know, so it can only search and read what you opened to everyone under Knowledge, read a file someone sends
            it, and send a file from that knowledge. What is picked below is kept, and used again once you close it on its{" "}
            <Link to="/agents/$agentId/access" params={{ agentId }} className="link">
              Access tab
            </Link>
            .
          </span>
        </p>
      ) : null}
      {presets.data ? (
        <>
          <label className="mb-4 flex cursor-pointer items-start gap-2 text-sm" data-every-tool>
            <input type="checkbox" className="checkbox checkbox-primary checkbox-sm mt-0.5" checked={everyPicked} disabled={!admin || open || save.isPending} onChange={(event) => setEveryPicked(event.target.checked)} />
            <span>
              <span className="font-semibold">Every tool</span>
              <span className="text-base-content/70">, including the ones a later update adds. Untick it to pick them one by one.</span>
            </span>
          </label>
          <ToolPicker groups={presets.data.groups} hints={presets.data.hints} fresh={fresh} selected={everyPicked ? listed : picked} disabled={!admin || open || everyPicked || save.isPending} onChange={setPicked} />
        </>
      ) : null}
      <ErrorNote error={save.error} />
      <div className="mt-4 flex items-center gap-3">
        <button type="button" className="btn btn-primary btn-sm rounded-xl" disabled={!admin || open || !dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <span className="loading loading-spinner loading-xs" /> : null} Save tools
        </button>
        {!admin ? <span className="text-base-content/65 text-xs">Only an admin can change an agent's tools.</span> : null}
      </div>
    </Card>
  );
}
