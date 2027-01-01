/**
 * A connection's bot as people meet it in its chat app: its name, its bio and its picture. A line on the connection's
 * card that says when they were last updated from here, and opens to the form that updates them (`BotProfileForm`).
 */

import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import type { AgentSummary, GatewayInstance } from "@nouride/wire";
import { Bone, Loading } from "@/commons/components/ui/Skeleton";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useAgentFace } from "@/commons/hooks/use-agent-face";
import { useNow } from "@/commons/hooks/use-now";
import { api } from "@/commons/lib/api";
import { cn } from "@/commons/lib/utils";
import { showsError } from "@/commons/lib/held-read";
import { justUpdated, updatedWhen } from "./bot-profile";
import { BotPicture } from "./BotPicture";
import { BotProfileForm } from "./BotProfileForm";

/** The form on its way: the picture, and a field beside it for each of the two texts. */
function ProfileLoading() {
  return (
    <Loading inside="flex flex-wrap gap-x-8 gap-y-5">
      <Bone className="size-24 shrink-0 @xl/profile:size-36" />
      <div className="min-w-48 flex-1 space-y-4">
        <Bone className="w-16" />
        <Bone className="h-10 rounded-xl" />
        <Bone className="w-12" />
        <Bone className="h-20 rounded-xl" />
      </div>
    </Loading>
  );
}

export function BotProfile({ gateway, agentId, app, open, onToggle }: { gateway: GatewayInstance; agentId: string; /** The chat app's name. */ app: string; open: boolean; onToggle: () => void }) {
  const body = useId();
  const now = useNow(30_000);
  const look = useAgentFace(agentId)?.look;
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const agent: AgentSummary | undefined = status.data?.agents.find((one) => one.id === agentId);
  // Asked of the chat app itself, so only while somebody looks; a "Try again" below rather than tries nobody sees.
  const profile = useQuery({ queryKey: ["gateway-profile", gateway.id], queryFn: () => api.gatewayProfile(gateway.id), enabled: open, retry: false, staleTime: 30_000 });
  const at = profile.data ? profile.data.last?.at : gateway.profile?.updatedAt;

  return (
    <section aria-label={`${app} profile`} className="@container/profile mt-3.5 overflow-hidden rounded-xl border border-base-content/[0.08] bg-base-200/40">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={body}
        onClick={onToggle}
        className="flex min-h-16 w-full flex-wrap items-center gap-x-3.5 rounded-xl py-3 pr-4 pl-3.5 text-left outline-none transition-colors hover:bg-base-content/[0.03] focus-visible:ring-2 focus-visible:ring-secondary/60 focus-visible:ring-inset"
      >
        {look ? <BotPicture look={look} className="size-10" /> : <span className="size-10 shrink-0 rounded-full bg-base-content/[0.08]" />}
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-base-content">Profile</span>
          <span className="block text-[13px] leading-snug text-base-content/65">The name, bio and picture people see on {app}</span>
        </span>
        <span className={cn("text-[13px] @max-xl/profile:order-last @max-xl/profile:w-full @max-xl/profile:pl-[3.375rem]", justUpdated(at, now) ? "text-success" : "text-base-content/65")}>{updatedWhen(at, now)}</span>
        <ChevronDown size={18} aria-hidden="true" className={cn("shrink-0 text-base-content/65 transition-transform", open && "rotate-180")} />
      </button>
      {/* Kept once it was opened, out of sight: what was typed is still there when it is opened again. */}
      {(open || profile.data) && (
        <div id={body} hidden={!open} className="border-t border-base-content/[0.08] px-3.5 py-[1.125rem] @xl/profile:px-5 @xl/profile:pt-[1.375rem]">
          {profile.data && agent && look ? (
            <BotProfileForm key={profile.data.bot} gatewayId={gateway.id} app={app} agent={agent} look={look} profile={profile.data} />
          ) : showsError(profile) ? (
            <div className="space-y-3">
              <ErrorNote error={profile.error} />
              <button type="button" className="btn btn-sm min-h-11 sm:min-h-8" disabled={profile.isFetching} onClick={() => void profile.refetch()}>
                Try again
              </button>
            </div>
          ) : (
            <ProfileLoading />
          )}
        </div>
      )}
    </section>
  );
}
