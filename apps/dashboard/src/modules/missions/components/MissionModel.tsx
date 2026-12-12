/**
 * What a mission works on, under its name, and a way to pick another while it is a draft or open: for that mission
 * alone, from its next turn. An agent a coding CLI answers picks among the models its CLI offers; one on a model takes
 * a name from its provider's list or one typed, as a chat's picker does (`ChatChoice`). What it takes by itself, the
 * agent's stronger model or its own, is first, as the way back.
 *
 * A stronger model costs more, which is why the line is here at all; a pick is said as one ("chosen for this mission"),
 * so nobody reads it as the agent's own.
 */

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MissionView } from "@nouride/wire";
import { Combobox } from "@/commons/components/ui/Combobox";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { useToast } from "@/commons/components/ui/toast";
import { ErrorNote, Field } from "@/commons/components/ui/ui";
import { useWide } from "@/commons/hooks/use-wide";
import { api } from "@/commons/lib/api";
import { chatModels } from "@/commons/lib/model-kind";
import { worksOnSaid } from "../lib/mission";

const ENDED: readonly MissionView["status"][] = ["done", "failed", "stopped"];

export function MissionModel({ mission, writable }: { mission: Pick<MissionView, "id" | "agentId" | "status" | "startedAt" | "worksOn">; writable: boolean }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();
  const wide = useWide();
  const on = mission.worksOn;
  // A coding CLI's offered models are its chats' (`/chat/choices`); a provider's list is asked for once it is open.
  // Asked at once for one a coding CLI answers: its line names the model as the CLI does, as the picker lists it.
  const choices = useQuery({ queryKey: ["chat-choices", `agent:${mission.agentId}`], queryFn: () => api.chatChoices({ agent: mission.agentId }), enabled: open || Boolean(on?.cli), retry: false, staleTime: 30_000 });
  const cli = choices.data?.cli;
  const named = (value: string) => cli?.models.find((entry) => entry.value === value)?.name;
  const said = worksOnSaid(mission, named);
  const listed = useQuery({ queryKey: ["chat-models", mission.agentId], queryFn: () => api.chatModels(mission.agentId), enabled: open && choices.data !== undefined && !cli, staleTime: 5 * 60 * 1000, retry: false });
  const pick = useMutation({
    mutationFn: (model: string | null) => api.pickMissionModel(mission.id, model),
    onSuccess: (answer) => {
      toast.success("Model changed", answer.plain);
      setOpen(false);
      setTyped(null);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["missions"] }),
  });
  if (!said || !on) return null;

  // What it takes by itself: the one the line names until a person picks, then the one the daemon says it would take.
  const own = on.chosen ? on.own : on.model;
  const ownName = own ?? (on.cli ? `${on.cli}'s default` : `${mission.agentId}'s own`);
  const choose = (value: string) => {
    const name = value.trim();
    pick.mutate(name === "" || name === own ? null : name);
  };
  const noList = cli !== undefined && cli.models.length === 0;

  return (
    <div className="text-xs leading-relaxed text-base-content/70 [overflow-wrap:anywhere]">
      <span data-works-on>{said}</span>
      {/* Nothing on an ended mission: its line is not drawn, and a pick would change nothing. */}
      {!ENDED.includes(mission.status) && writable && (
        <>
          {" "}
          <button ref={anchor} type="button" className="link link-primary" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((was) => !was)} data-model-change>
            Change
          </button>
          <PopoverSheet open={open} onClose={() => { setOpen(false); setTyped(null); }} anchor={anchor} label="The model this mission works on" title="Its model" width={360}>
            <form className="flex flex-col gap-4 p-4" onSubmit={(event) => { event.preventDefault(); if (typed !== null) choose(typed); }}>
              <p className="text-xs text-base-content/65">
                For this mission only{mission.startedAt === null ? ", from its first turn" : ". From its next turn: the one at work ends on the model it began on"}. Its agent's chats and other missions keep theirs.
              </p>
              <Field label="Model" hint={noList ? `${cli?.name ?? "Its coding app"} lists its models after its first answer: a name typed is taken as it is.` : cli ? `One ${cli.name} offers.` : "Pick one from the list, or type a model's name and press Enter."}>
                <Combobox options={cli ? cli.models.map((entry) => entry.value) : chatModels(listed.data?.models ?? [])} describe={named} loading={choices.isLoading || listed.isLoading} value={typed ?? on.model ?? ""} onChange={setTyped} onPick={choose} disabled={pick.isPending} placeholder={ownName} listOnPress={wide} />
              </Field>
              {on.chosen && (
                <button type="button" className="btn btn-ghost btn-sm -mt-2 justify-start rounded-xl px-2 text-secondary" disabled={pick.isPending} onClick={() => pick.mutate(null)} data-model-own>
                  Back to what it takes by itself ({named(ownName) ?? ownName})
                </button>
              )}
              <ErrorNote error={pick.error} />
            </form>
          </PopoverSheet>
        </>
      )}
    </div>
  );
}
