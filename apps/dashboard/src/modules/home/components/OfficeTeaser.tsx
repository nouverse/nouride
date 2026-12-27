/**
 * Your agents on Home: the Office, small (in place of a grid of agent cards
 * that filled the page), with each agent beside it as a chip, its cat, its name and a dot for what it is doing. Who is
 * working, waiting for you, idle, asleep or unavailable, at a glance, and the whole office a click away. Drawn still, once per
 * status: the Office page is where the cats walk.
 */

import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Bot } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, useEffect } from "react";
import type { AgentSummary } from "@nouride/wire";
import { Card, EmptyState } from "@/commons/components/ui/ui";
import { looksOf } from "@/commons/cat/look";
import { AGENT_STATES, statesOf, STATE_WORDS, type AgentState } from "@/commons/components/agents/agent-status-badge";
import { layoutOffice, scaleFor } from "@/commons/office/lib/layout";
import { OfficeScene } from "@/commons/office/lib/scene";
import { roster } from "@/commons/office/lib/roster";
import { cannotWork, statusOf, waitsForYou } from "@/commons/office/lib/status";
import { useOfficeTheme } from "@/commons/office/lib/hooks";
import { orchestratorFirst } from "@/commons/lib/agents";
import { AgentChips } from "./YourAgents";

/**
 * "2 working · 1 waiting for you · 3 idle": each of the pill's states that someone is in, in the pill's order and its
 * words. One that cannot work is counted as that, not among the asleep its cat lies beside. One at work with something
 * waiting for you is in both counts, as it is under both tabs on the Agents page (`statesOf`).
 */
export function officeCounts(states: readonly AgentState[]): string {
  return AGENT_STATES.map((state) => [states.filter((s) => s === state).length, STATE_WORDS[state].toLowerCase()] as const)
    .filter(([count]) => count > 0)
    .map(([count, words]) => `${count} ${words}`)
    .join(" · ");
}

export function OfficeTeaser({ agents: everyone, orchestrator }: { agents: AgentSummary[]; orchestrator: string | null }) {
  const { here: agents } = useMemo(() => roster(everyone, orchestrator), [everyone, orchestrator]);
  const looks = useMemo(() => looksOf(everyone), [everyone]);
  const theme = useOfficeTheme();
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<OfficeScene | null>(null);
  const homes = useRef<Map<string, number>>(new Map());
  // The box only exists once there are agents, which is after the first render while the status loads: a ref read once
  // at mount found nothing, never measured, and drew the office at its 1 000 px guess, twice a phone's width, over the
  // cards below it. Kept in state, so it is measured whenever it appears; 0 until then draws nothing too big.
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  const layout = useMemo(
    () => layoutOffice(agents.map((agent) => ({ id: agent.id, status: statusOf(agent), lead: agent.id === orchestrator })), homes.current, 0, false),
    [agents, orchestrator],
  );
  const scale = Math.min(scaleFor(boxWidth, layout.width), 2);

  useEffect(() => {
    if (!box) return;
    setBoxWidth(box.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setBoxWidth(entry?.contentRect.width ?? box.clientWidth));
    observer.observe(box);
    return () => observer.disconnect();
  }, [box]);

  useLayoutEffect(() => {
    if (!canvas.current) return;
    scene.current ??= new OfficeScene(canvas.current);
    const now = performance.now();
    // Still: a cat is simply in its new place, as with reduced motion.
    scene.current.update(
      layout,
      agents.map((agent) => ({ id: agent.id, status: statusOf(agent), unavailable: cannotWork(agent), needs: waitsForYou(agent), look: looks.get(agent.id)! })),
      now,
      true,
    );
    homes.current = layout.homes;
    scene.current.draw(now, theme, false);
  }, [layout, agents, looks, theme]);

  const counts = officeCounts(everyone.flatMap(statesOf));
  return (
    <Card
      title="Your agents"
      description={counts || "Your agents at work."}
      actions={
        <Link to="/agents" className="btn btn-ghost btn-xs gap-1 font-medium text-secondary hover:bg-secondary/10">
          Open the Office <ArrowUpRight size={13} />
        </Link>
      }
    >
      {everyone.length === 0 ? (
        <EmptyState icon={Bot} title="No agents yet" />
      ) : (
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div ref={setBox} className="min-w-0 lg:w-1/2 lg:shrink-0">
            <Link to="/agents" aria-label={`Open the Office: ${counts}`} className="block w-fit">
              <canvas
                ref={canvas}
                width={layout.width}
                height={layout.height}
                className="block rounded-2xl border border-base-content/10"
                style={{ width: layout.width * scale, height: layout.height * scale, imageRendering: "pixelated" }}
                aria-hidden="true"
                data-office-teaser
              />
            </Link>
          </div>
          <AgentChips agents={orchestratorFirst(everyone, orchestrator)} orchestrator={orchestrator} looks={looks} />
        </div>
      )}
    </Card>
  );
}
