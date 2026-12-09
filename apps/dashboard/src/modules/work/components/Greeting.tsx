/**
 * The top of Work's overview, in Home's voice: the cat pointing at what waits, how many things do as a sentence, what
 * is moving meanwhile in one more, and the way to hand the orchestrator a task. With nothing waiting it is the cat
 * with its stamp and "Nothing is waiting for you", the words and the pose an empty Work always had, over what is
 * still moving below.
 *
 * It is the page's header, and its button is the page's own ask, as every page's header has one (`page-asks.ts`): it
 * opens the chat that floats over the page on the orchestrator, the task's first words already in the box, so the
 * person stays on the page where the work they hand over will show. Where the install has one agent and names no
 * orchestrator, that agent is who is asked. Not for a viewer, who sends nothing.
 */

import { useQuery } from "@tanstack/react-query";
import { MessageSquarePlus } from "lucide-react";
import type { ReactNode } from "react";
import type { PageAsk } from "@/commons/components/agents/page-asks";
import { Mascot } from "@/commons/components/brand/Mascot";
import { api } from "@/commons/lib/api";
import { openFloatingChat } from "@/commons/lib/floating-chat";
import { canWrite, useMe } from "@/commons/lib/session";
import { waitingTitle } from "../lib/greeting";

export function AskTask({ ask }: { ask: PageAsk }) {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, staleTime: 30_000 });
  const me = useMe();
  const agents = status.data?.agents ?? [];
  const asked = agents.find((agent) => agent.id === status.data?.orchestrator) ?? (agents.length === 1 ? agents[0] : undefined);
  if (!asked || !canWrite(me.data ?? null)) return null;
  const words = `Ask ${asked.displayName || asked.id} ${ask.task}`;
  return (
    <button
      type="button"
      data-ask-task={asked.id}
      title={words}
      className="btn gap-2 rounded-full border-0 bg-secondary/10 text-secondary hover:bg-secondary/20 max-sm:min-h-11"
      onClick={() => openFloatingChat({ agent: asked.id, draft: ask.message })}
    >
      <MessageSquarePlus size={16} aria-hidden="true" />
      {words}
    </button>
  );
}

export function Greeting({ waiting, line, ask }: { waiting: number; /** What is moving meanwhile (`busyLine`). */ line: string; ask: ReactNode }) {
  return (
    <header data-overview="greeting" className="hero-soft flex flex-wrap items-center gap-x-5 gap-y-3 overflow-hidden rounded-[22px] border border-base-content/[0.08] p-4 shadow-soft sm:gap-x-6 sm:p-6">
      <Mascot pose={waiting > 0 ? "pointing" : "approved"} decorative className="-my-1 w-20 sm:w-28" />
      <div className="min-w-0 flex-1 basis-64 space-y-1.5">
        <h2 className="text-2xl leading-tight text-base-content [overflow-wrap:anywhere] sm:text-3xl">{waitingTitle(waiting)}</h2>
        {line ? <p className="text-sm text-base-content/70 sm:text-base">{line}</p> : null}
      </div>
      {ask}
    </header>
  );
}
