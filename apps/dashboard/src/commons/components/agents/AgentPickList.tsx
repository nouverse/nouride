/**
 * An agent picked from a list that is already open: a field to type a name or a role into over the agents, each with its
 * face, its name, what it is (the orchestrator, open to everyone) and its headline. The list a chat is started from, on
 * the Chats page and in the floating chat: each drew the rows itself with nothing to type into, so with a dozen agents
 * the one wanted was found by reading down the list.
 *
 * The same field and the same faces as the dropdown every form picks an agent with (`AgentSelect`), where the list is
 * drawn in place because the panel around it is already the thing that opened. On a phone the field is not given the
 * focus: the keyboard would cover half the list before anything was typed.
 */

import { useEffect, useRef, useState } from "react";
import type { AgentSummary } from "@nouride/wire";
import type { Look } from "@/commons/cat/look";
import { nextRow } from "@/commons/components/ui/SearchSelect";
import { useWide } from "@/commons/hooks/use-wide";
import { foundByWords } from "@/commons/lib/agent-words";
import { cn } from "@/commons/lib/utils";
import { AgentAvatar } from "./AgentAvatar";
import { agentTag } from "./AgentName";
import { composing } from "@/commons/lib/enter-sends";

type Listed = Pick<AgentSummary, "id" | "displayName" | "headline" | "access">;

export function AgentPickList({
  agents,
  looks,
  orchestrator,
  current,
  onPick,
  className,
}: {
  /** The agents to offer, in the order to list them. */
  agents: readonly Listed[];
  looks: ReadonlyMap<string, Look>;
  orchestrator: string | null;
  /** The agent the place is on now, marked in the list. */
  current?: string;
  onPick: (agentId: string) => void;
  className?: string;
}) {
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const wide = useWide();
  useEffect(() => {
    if (wide) field.current?.focus();
  }, [wide]);

  const query = typed.trim();
  const nameOf = (agent: Listed) => agent.displayName || agent.id;
  const rows = foundByWords(query, agents, (agent) => `${nameOf(agent)} ${agent.id} ${agent.headline ?? ""}`);

  return (
    <div className={cn("flex min-h-0 flex-col", className)} data-agent-pick-list>
      <input
        ref={field}
        aria-label="Find an agent"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="Find an agent"
        className="input input-sm mb-1 h-10 w-full shrink-0 rounded-xl text-base sm:text-sm"
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (composing(event)) return;
          if (event.key === "Enter") {
            event.preventDefault();
            const row = rows[active];
            if (row) onPick(row.id);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setActive((at) => nextRow(rows.map(nameOf), at, event.key));
          }
        }}
      />
      <ul role="listbox" aria-label="Agents" className="flex min-h-0 list-none flex-col gap-0.5 overflow-y-auto overscroll-contain">
        {rows.length === 0 ? <li className="px-3 py-2 text-sm text-base-content/65">No agent matches “{query}”</li> : null}
        {rows.map((agent, index) => {
          const name = nameOf(agent);
          const look = looks.get(agent.id);
          return (
            <li key={agent.id} role="option" aria-selected={agent.id === current}>
              <button
                type="button"
                aria-current={agent.id === current ? "true" : undefined}
                className={cn(
                  "flex min-h-12 w-full items-center gap-3 rounded-xl px-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-secondary/60",
                  agent.id === current ? "bg-secondary/10" : index === active && query ? "bg-base-content/[0.05]" : "hover:bg-base-content/[0.05]",
                )}
                onMouseEnter={() => setActive(index)}
                onClick={() => onPick(agent.id)}
              >
                {look ? <AgentAvatar look={look} name={name} size="xs" /> : null}
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold">{name}</span>
                    {agentTag(agent, orchestrator)}
                  </span>
                  {agent.headline ? <span className="block truncate text-xs text-base-content/65">{agent.headline}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
