/**
 * What a mission works on, under its name, and a way to pick another while it is a draft or open: a model and an
 * effort, for that mission alone, from its next turn. An agent a coding CLI answers picks among the models and the
 * levels its CLI offers; one on a model takes a name from its provider's list or one typed, as a chat's picker does
 * (`ChatChoice`). What it takes by itself, the agent's stronger model and that model's effort, is the way back of each.
 *
 * A stronger model and a higher effort cost more, which is why the line is here at all; a pick is said as one
 * ("chosen for this mission"), so nobody reads it as the agent's own.
 */

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MissionView } from "@nouride/wire";
import { ModelEffort } from "@/commons/components/models/ModelEffort";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { useToast } from "@/commons/components/ui/toast";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useModelChoices } from "@/commons/hooks/use-model-choices";
import { api } from "@/commons/lib/api";
import { worksOnSaid } from "../lib/mission";
import { useCalled } from "./MissionFace";

const ENDED: readonly MissionView["status"][] = ["done", "failed", "stopped"];

export function MissionModel({ mission, writable }: { mission: Pick<MissionView, "id" | "agentId" | "status" | "startedAt" | "worksOn">; writable: boolean }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();
  const on = mission.worksOn;
  // Asked at once for one a coding CLI answers: its line names the model as the CLI does, as the picker lists it.
  const offered = useModelChoices(mission.agentId, { enabled: open || Boolean(on?.cli), listed: open });
  const cli = offered.cli;
  const agent = useCalled()(mission.agentId).name;
  const said = worksOnSaid(mission, agent, offered.named);
  // Each pick goes out as it is made, and the panel stays for the other one: a model and its effort are two presses.
  const pick = useMutation({
    mutationFn: (choice: { model?: string | null; effort?: string | null }) => api.chooseForMission(mission.id, choice),
    onSuccess: (answer) => {
      toast.success("For this mission", answer.plain);
      setTyped(null);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["missions"] }),
  });
  if (!said || !on) return null;

  // What it takes by itself: the one the line names until a person picks, then the one the daemon says it would take.
  const own = on.chosen ? on.own : on.model;
  const ownName = own ?? (on.cli ? `${on.cli}'s default` : `${agent}'s own`);
  const ownEffort = on.effortChosen ? on.ownEffort : on.effort;
  const choose = (value: string) => {
    const name = value.trim();
    pick.mutate({ model: name === "" || name === own ? null : name });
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
          <PopoverSheet open={open} onClose={() => { setOpen(false); setTyped(null); }} anchor={anchor} label="The model this mission works on" title="Its model and effort" width={360}>
            <form className="flex flex-col gap-4 p-4" onSubmit={(event) => { event.preventDefault(); if (typed !== null) choose(typed); }}>
              <p className="text-xs text-base-content/65">
                For this mission only{mission.startedAt === null ? ", from its first turn" : ". From its next turn: the one at work ends on what it began with"}. Its agent's chats and other missions keep theirs.
              </p>
              <ModelEffort
                label="Model"
                hint={noList ? `${cli?.name ?? "Its coding app"} did not say which models it offers: a name typed is taken as it is.` : cli ? `One ${cli.name} offers.` : "Pick one from the list, or type a model's name and press Enter."}
                model={{ value: typed ?? on.model ?? "", onChange: setTyped, onPick: choose, options: offered.models, describe: offered.named, loading: offered.loading, placeholder: ownName }}
                effort={offered.view ? { value: on.effortChosen ? (on.effort ?? "") : "", onChange: (level) => pick.mutate({ effort: level || null }), levels: offered.efforts, follow: ownEffort ? `Its own (${ownEffort})` : "Its own", hint: "How long the model thinks before it answers. Longer costs more." } : undefined}
                under={
                  on.chosen ? (
                    <button type="button" className="btn btn-ghost btn-sm -mt-1 justify-start rounded-xl px-2 text-secondary" disabled={pick.isPending} onClick={() => pick.mutate({ model: null })} data-model-own>
                      Back to what it takes by itself ({offered.named(ownName) ?? ownName})
                    </button>
                  ) : null
                }
                disabled={pick.isPending}
              />
              <ErrorNote error={pick.error} />
            </form>
          </PopoverSheet>
        </>
      )}
    </div>
  );
}
