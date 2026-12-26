/**
 * The list's +: start a chat with an agent, or make a room. A chat with an agent is a new conversation with it — the
 * agent's row already carries on its newest one — so its picker lists every agent, the orchestrator first, under a
 * field to type a name into (`AgentPickList`). Not there for an account that only looks: the daemon refuses it both.
 */

import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { MessageSquarePlus, Plus, Users } from "lucide-react";
import { AgentPickList } from "@/commons/components/agents/AgentPickList";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { orchestratorFirst } from "@/commons/lib/agents";
import { canWrite, useMe } from "@/commons/lib/session";
import type { ChatListData } from "../hooks/use-chat-list";
import { NewRoomDialog } from "./NewRoom";

export function StartMenu({ data }: { data: ChatListData }) {
  const navigate = useNavigate();
  const anchor = useRef<HTMLSpanElement>(null);
  const [picking, setPicking] = useState(false);
  const [making, setMaking] = useState(false);
  const agents = orchestratorFirst(data.agents, data.orchestrator);
  if (!canWrite(useMe().data ?? null)) return null;

  return (
    <span ref={anchor} className="inline-flex">
      <DropdownMenu
        trigger={<Plus size={18} aria-hidden="true" />}
        triggerClassName="btn btn-ghost btn-square size-11 rounded-[14px] bg-base-content/[0.05] text-base-content hover:bg-base-content/[0.09] sm:size-10"
        ariaLabel="Start a chat or a room"
        width={260}
        menuClassName="rounded-2xl border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft"
      >
        {(close) => (
          <>
            <li>
              <button type="button" className="min-h-11 gap-3 rounded-xl text-sm font-semibold" onClick={() => { close(); setPicking(true); }}>
                <MessageSquarePlus size={17} aria-hidden="true" /> Chat with an agent
              </button>
            </li>
            <li>
              <button type="button" className="min-h-11 gap-3 rounded-xl text-sm font-semibold" onClick={() => { close(); setMaking(true); }}>
                <Users size={17} aria-hidden="true" /> New room
              </button>
            </li>
          </>
        )}
      </DropdownMenu>

      <PopoverSheet open={picking} onClose={() => setPicking(false)} anchor={anchor} label="Chat with an agent" width={320}>
        <p className="px-4 pt-3 pb-1 font-display text-base font-medium max-md:hidden">Chat with an agent</p>
        <AgentPickList
          className="p-1.5"
          agents={agents}
          looks={data.looks}
          orchestrator={data.orchestrator}
          onPick={(agentId) => {
            setPicking(false);
            void navigate({ to: "/chat", search: { agent: agentId } });
          }}
        />
      </PopoverSheet>

      <NewRoomDialog open={making} onClose={() => setMaking(false)} />
    </span>
  );
}
