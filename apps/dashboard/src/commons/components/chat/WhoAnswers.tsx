/**
 * Who answers a message that tags nobody in one room: a tag is needed, or one of the agents answers, or the room says
 * nothing of its own. The room's own setting, the one `/mention` writes from the chat, so what is picked here is what
 * `/mention` says there, and the other way round. Picked on the Groups page and in the settings of a room made in the
 * dashboard, by this one control.
 *
 * Picked by an admin, and said in words to anyone else. In a room made in the dashboard the agents to pick from are
 * the ones in it: the router answers such a room by its members.
 */

import { useMutation } from "@tanstack/react-query";
import type { GroupRecord, UntaggedAnswer } from "@nouride/wire";
import { AgentFace, findAgents } from "@/commons/components/agents/AgentSelect";
import { SearchSelect } from "@/commons/components/ui/SearchSelect";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { useSaved } from "@/commons/hooks/use-saved";
import { api } from "@/commons/lib/api";
import { agentChoice, choiceSaid, choiceSent, DEFAULT, pickedOf, REQUIRED } from "@/commons/lib/who-answers";

export function WhoAnswers({
  room,
  agents,
  orchestrator,
  editable,
  onChanged,
  small = false,
  className,
}: {
  room: Pick<GroupRecord, "gatewayId" | "chatId" | "name" | "dashboard" | "agents"> & UntaggedAnswer;
  agents: readonly { id: string; name: string }[];
  orchestrator: string | null;
  editable: boolean;
  onChanged: () => void;
  /** As tall as a table's row has room for, from a tablet's width up. */
  small?: boolean;
  className?: string;
}) {
  const nameOf = (id: string) => agents.find((agent) => agent.id === id)?.name ?? id;
  const saved = useSaved();
  const { pickOf } = useAgentPicks();
  /** Who answers now, by the router's own answer. */
  const now = room.untagged ? `${nameOf(room.untagged)} answers` : "Nobody answers";
  const set = useMutation({
    mutationFn: (next: string) => api.setGroupMention({ gatewayId: room.gatewayId, chatId: room.chatId, ...choiceSent(next) }),
    onSuccess: (answer, next) => {
      saved(answer, choiceSaid(next, room.name ?? "this room", nameOf));
      onChanged();
    },
  });

  if (!editable) return <span className="text-sm text-base-content/80">{room.mention?.requireTag ? "A tag is needed" : now}</span>;

  const picked = pickedOf(room);
  // A room made in the dashboard is answered by its members: nobody else can be named there.
  const offered = room.dashboard ? agents.filter((agent) => room.agents.includes(agent.id)) : agents;
  return (
    <div className="space-y-1">
      <SearchSelect
        label="Who answers a message that tags nobody"
        options={[
          { value: DEFAULT, label: "Default" },
          { value: REQUIRED, label: "A tag is needed" },
          ...offered.map((agent) => {
            const pick = pickOf(agent.id);
            return { value: agentChoice(agent.id), label: agent.name, lead: <AgentFace pick={pick} />, ...(pick.about ? { about: pick.about } : {}), ...(agent.id === orchestrator ? { detail: "Orchestrator" } : {}) };
          }),
        ]}
        searchLabel="Find an agent"
        find={findAgents}
        noMatch={(typed) => `No agent matches “${typed}”`}
        value={picked}
        onChange={(next) => {
          if (next !== picked) set.mutate(next);
        }}
        placeholder="Nobody answers"
        align="start"
        small={small}
        className={className}
        disabled={set.isPending}
      />
      {/* The default is whatever the connection and the server say: said, so "Default" is not a guess. */}
      {picked === DEFAULT ? <p className="text-xs text-base-content/65">Now: {room.untagged ? `${nameOf(room.untagged)} answers` : "nobody answers"} without a tag</p> : null}
      <ErrorNote error={set.error} />
    </div>
  );
}
