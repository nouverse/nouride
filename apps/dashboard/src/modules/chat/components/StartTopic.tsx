/**
 * Starting a topic: its name, a tag and which of the room's agents are in it. Started from a message, that message is
 * put in the new topic's box, to read and send: nothing is asked of an agent from here.
 */

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Hash, Plus } from "lucide-react";
import { AgentMultiSelect } from "@/commons/components/agents/AgentMultiSelect";
import { DialogSheet } from "@/commons/components/ui/DialogSheet";
import { useToast } from "@/commons/components/ui/toast";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { callOf, preview, type SaidMessage } from "@/commons/lib/said";
import { cn } from "@/commons/lib/utils";
import { suggestName, TAG_MAX, TITLE_MAX } from "../lib/topics";

export interface TopicStart {
  parentId: string;
  /** The message it is started from, and who said it. */
  from?: { said: SaidMessage; who: string };
}

interface StartTopicProps {
  start: TopicStart | null;
  members: string[];
  tags: string[];
  onClose: () => void;
  /** Made: what its box should hold when it opens. */
  onMade: (chatId: string, from: TopicStart["from"]) => void;
}

type FormProps = Omit<StartTopicProps, "start"> & { start: TopicStart };

export function StartTopicDialog({ start, ...rest }: StartTopicProps) {
  return (
    <DialogSheet value={start} label="Start topic" field onClose={rest.onClose}>
      {(shown) => <StartTopicForm start={shown} {...rest} />}
    </DialogSheet>
  );
}

function StartTopicForm({ start, members, tags, onClose, onMade }: FormProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { picks } = useAgentPicks();
  const [name, setName] = useState(() => (start.from ? suggestName(callOf(start.from.said)) : ""));
  const [tag, setTag] = useState("");
  const [agentIds, setAgentIds] = useState(members);

  const create = useShownMutation({
    mutationFn: () => api.createRoom({ agentIds, title: name.trim(), topic: { of: start.parentId, ...(tag.trim() ? { tag: tag.trim() } : {}) } }),
    onSuccess: async ({ room }) => {
      onMade(room.chatId, start.from);
      onClose();
      await queryClient.invalidateQueries({ queryKey: ["chat-list"] });
      void navigate({ to: "/chat/room/$chatId", params: { chatId: room.chatId } });
    },
    onError: (error: unknown) => toast.error("Could not create the topic", error),
  });

  const isReady = name.trim() !== "" && agentIds.length > 0;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (isReady) create.mutate();
      }}
    >
      {start.from ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">From message</span>
          <div className="rounded-[14px] bg-base-200/70 p-3">
            <p className="line-clamp-3 border-l-4 border-secondary pl-3 text-sm text-base-content/80 [overflow-wrap:anywhere]">
              {start.from.who}: {preview(callOf(start.from.said))}
            </p>
          </div>
        </div>
      ) : null}

      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Topic name
        <span className="input w-full gap-2 rounded-[14px]">
          <Hash size={16} className="shrink-0 text-secondary" aria-hidden="true" />
          <input className="min-w-0 grow font-medium" value={name} maxLength={TITLE_MAX} placeholder="What it is about" onChange={(event) => setName(event.target.value)} />
        </span>
      </label>

      <TagPicker tags={tags} value={tag} onChange={setTag} />

      <div className="flex min-w-0 flex-col gap-1.5">
        <span className="text-sm font-semibold">Agents in this topic</span>
        <AgentMultiSelect label="Agents in this topic" picks={picks} selected={agentIds} onChange={setAgentIds} none="Nobody yet. Add at least one agent." />
      </div>

      <button type="submit" className="btn btn-primary w-full gap-2 rounded-[14px]" disabled={!isReady || create.isPending}>
        {create.isPending ? <span className="loading loading-spinner loading-xs" /> : <Hash size={16} aria-hidden="true" />}
        Create topic
      </button>
    </form>
  );
}

const CHIP = "inline-flex min-h-9 items-center gap-1 rounded-full border px-3.5 text-[13px] font-semibold transition-colors";

function TagPicker({ tags, value, onChange }: { tags: string[]; value: string; onChange: (tag: string) => void }) {
  const [isTyping, setIsTyping] = useState(false);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">Tag</span>
      <div role="group" aria-label="Tag" className="flex flex-wrap gap-1.5">
        {tags.map((tag) => {
          const isOn = tag === value;
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={isOn}
              className={cn(CHIP, isOn ? "border-transparent bg-neutral text-neutral-content" : "border-base-content/15 hover:bg-base-content/[0.05]")}
              onClick={() => {
                setIsTyping(false);
                onChange(isOn ? "" : tag);
              }}
            >
              {tag}
            </button>
          );
        })}
        {isTyping ? (
          <input autoFocus className="input h-9 w-36 rounded-full text-[13px]" aria-label="New tag" placeholder="New tag" maxLength={TAG_MAX} value={value} onChange={(event) => onChange(event.target.value)} />
        ) : (
          <button
            type="button"
            className={cn(CHIP, "border-dashed border-base-content/25 hover:bg-base-content/[0.05]")}
            onClick={() => {
              onChange("");
              setIsTyping(true);
            }}
          >
            <Plus size={14} aria-hidden="true" /> New tag
          </button>
        )}
      </div>
    </div>
  );
}
