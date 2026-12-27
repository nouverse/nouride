/**
 * The form that updates one bot in its chat app. It opens with what was last set there, or with its agent's own name,
 * headline and cat, and sends only what the app does not show already. What Nouride calls the agent is never written.
 *
 * Laid out by the section's own width (`@container/profile`): the picture beside the fields, or over them on a phone.
 */

import { useId, useRef, useState, type ReactNode } from "react";
import { notifyManager, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentSummary, ConnectionProfile, ProfileUpdate } from "@nouride/wire";
import type { Look } from "@/commons/cat/look";
import { drawnFrom, pictureJpeg } from "@/commons/cat/picture";
import { Details } from "@/commons/components/ui/Details";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useNow } from "@/commons/hooks/use-now";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { api } from "@/commons/lib/api";
import { cn } from "@/commons/lib/utils";
import { bioFault, changedFrom, lengthOf, nameFault, outcomesOf, stillWaiting, tidyBio, tidyName, updateSaid, type Outcomes } from "./bot-profile";
import { BotPicture } from "./BotPicture";

const LABEL = "font-mono text-xs font-medium uppercase tracking-wide text-base-content/65";

/** One of the two texts: what it holds, how much of what the app takes, and the way back to Nouride's own. */
function ProfileText({
  label,
  value,
  tidied,
  own,
  from,
  fault,
  max,
  app,
  lines,
  onChange,
}: {
  label: string;
  value: string;
  /** As it is sent and counted. */
  tidied: string;
  /** Nouride's own. Absent for an agent that has none, a headline nobody wrote. */
  own?: string | undefined;
  /** Where Nouride's own comes from, said while the field holds it. */
  from: string;
  fault: string | null;
  max: number;
  app: string;
  /** A text of several lines, and how many are shown. */
  lines?: number;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const field = useRef<(HTMLInputElement & HTMLTextAreaElement) | null>(null);
  const said = `${id}-said`;
  const shared = {
    id,
    ref: field,
    value,
    autoComplete: "off",
    "aria-invalid": fault !== null,
    "aria-describedby": said,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <div>
      <div className="mb-1 flex min-h-7 items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-base-content">
          {label}
        </label>
        {own !== undefined && tidied !== own && (
          <button
            type="button"
            className="min-h-11 rounded-full bg-secondary/10 px-3.5 text-[13px] font-semibold text-secondary outline-none transition-colors hover:bg-secondary/20 focus-visible:ring-2 focus-visible:ring-secondary/60 sm:min-h-7 sm:px-2.5"
            onClick={() => {
              onChange(own);
              field.current?.focus();
            }}
          >
            Use Nouride&apos;s
          </button>
        )}
      </div>
      {lines ? (
        <textarea {...shared} rows={lines} className={cn("textarea w-full resize-y text-[15px] max-sm:min-h-42", fault && "textarea-error")} />
      ) : (
        <input {...shared} type="text" className={cn("input h-11 w-full text-[15px]", fault && "input-error")} />
      )}
      <p id={said} className={cn("mt-1.5 flex justify-between gap-3.5 text-[13px] leading-snug", fault ? "text-error" : "text-base-content/65")}>
        <span>{fault ?? (tidied === own ? from : `Only for ${app}`)}</span>
        <span className="whitespace-nowrap font-mono">
          {lengthOf(tidied)}/{max}
        </span>
      </p>
    </div>
  );
}

/** The agent's cat as the bot's picture, or the picture the bot has kept. `used`: the box is ticked, and can be. */
function ProfilePicture({ look, agent, used, blocked, hint, onChange }: { look: Look; agent: string; used: boolean; blocked: boolean; hint: string; onChange: (use: boolean) => void }) {
  const said = useId();
  return (
    <fieldset className="min-w-0 @max-xl/profile:grid @max-xl/profile:grid-cols-[6rem_minmax(0,1fr)] @max-xl/profile:items-center @max-xl/profile:gap-x-4">
      <legend className={cn(LABEL, "mb-2.5")}>Picture</legend>
      <div aria-hidden="true" className={cn("transition-opacity", !used && "opacity-30")}>
        <BotPicture look={look} className="size-24 @xl/profile:size-36" />
      </div>
      <div>
        <label className={cn("flex min-h-11 items-center gap-2.5 text-sm font-semibold text-base-content @xl/profile:mt-3 sm:min-h-8", blocked ? "text-base-content/65" : "cursor-pointer")}>
          <input type="checkbox" className="checkbox checkbox-secondary checkbox-sm" checked={used} disabled={blocked} aria-describedby={said} onChange={(event) => onChange(event.target.checked)} />
          Use {agent}&apos;s cat
        </label>
        <p id={said} className="text-[13px] leading-snug text-base-content/65">
          {hint}
        </p>
      </div>
    </fieldset>
  );
}

/** What came of the last update. Beside the button on a phone, where the head of the form is off the screen by then. */
function Said({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="@max-xl/profile:order-2">
      {children}
    </div>
  );
}

export function BotProfileForm({ gatewayId, app, agent, look, profile }: { gatewayId: string; /** The chat app's name. */ app: string; agent: AgentSummary; look: Look; profile: ConnectionProfile }) {
  const queryClient = useQueryClient();
  const now = useNow(10_000);
  const called = agent.displayName || agent.id;
  const own = { name: tidyName(called), bio: agent.headline ? tidyBio(agent.headline) : undefined };
  const { last, limits } = profile;

  // The first time from Nouride, and from then on as they were last set here. With no headline to start from, the bio
  // is the one the bot has: an empty one would take it away.
  const [name, setName] = useState(last?.name ?? own.name);
  const [bio, setBio] = useState(last?.bio ?? own.bio ?? profile.now.bio);
  const [cat, setCat] = useState(!last || last.cat !== undefined);
  const [outcomes, setOutcomes] = useState<Outcomes>({});
  /** The cat the app took while this form was open, where the app does not say which picture its bot has. */
  const [put, setPut] = useState<string | null>(null);

  const drawn = drawnFrom(look);
  const picture = useQuery({ queryKey: ["bot-picture", drawn], queryFn: () => pictureJpeg(look), staleTime: Number.POSITIVE_INFINITY, retry: false, networkMode: "always" });
  const blocked = picture.data === null || picture.isError;
  const used = cat && !blocked;
  const there = last?.cat?.drawn === drawn || put === drawn;

  const text = { name: tidyName(name), bio: tidyBio(bio) };
  const faults = { name: nameFault(text.name, limits, app), bio: bioFault(text.bio, limits, app) };
  const changed = changedFrom(profile.now, { ...text, cat: used && !there });
  const waiting = stillWaiting(outcomes, now);
  const sending = changed.filter((field) => !waiting[field]);

  const key = ["gateway-profile", gatewayId];
  const update = useShownMutation({
    mutationFn: () => {
      const change: ProfileUpdate = {
        ...(sending.includes("name") ? { name: text.name } : {}),
        ...(sending.includes("bio") ? { bio: text.bio } : {}),
        ...(sending.includes("picture") && picture.data ? { picture: { jpeg: picture.data, drawn } } : {}),
        // The person's own choice, kept with the rest: not a browser's that could not give the cat.
        ...(cat ? {} : { keepPicture: true }),
      };
      return api.updateGatewayProfile(gatewayId, change);
    },
    // A read on its way would answer with what was there before.
    onMutate: () => queryClient.cancelQueries({ queryKey: key }),
    onSuccess: ({ fields, profile: after }) => {
      const at = Date.now();
      // Drawn together: beside a profile from before it, what came of an update would offer the same one again.
      notifyManager.batch(() => {
        if (after) queryClient.setQueryData(key, after);
        notifyManager.schedule(() => {
          setOutcomes((all) => ({ ...stillWaiting(all, at), ...outcomesOf(fields, at) }));
          if (fields.picture?.state === "taken" && after?.last?.cat?.drawn === undefined) setPut(drawn);
        });
      });
      if (!after) void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ["gateways"] });
    },
    // No answer from Nouride in time is not a change that was not made: what the bot has is looked at again.
    onError: () => void queryClient.invalidateQueries({ queryKey: key }),
  });
  const ready = sending.length > 0 && !faults.name && !faults.bio && (!sending.includes("picture") || Boolean(picture.data)) && !update.isPending;

  /** A field changed: what was said of the last update is over, but for a wait, which is not. */
  const edits =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      set(value);
      setOutcomes((all) => stillWaiting(all, Date.now()));
      if (update.isError) update.reset();
    };

  const said = updateSaid(outcomes, app, now);
  const hint = blocked
    ? `This browser does not hand over the pictures a page draws, so the cat cannot be sent from it. ${app} keeps its picture. Another browser can send it.`
    : !cat
      ? `Keeps the picture on ${app} now.`
      : there
        ? `Already the picture on ${app}.`
        : `Replaces the picture on ${app} now.`;

  return (
    <form
      className="flex flex-col"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) update.mutate();
      }}
    >
      <Said>
        {said && (
          <div className={cn("rounded-xl border px-3.5 py-2.5 text-sm text-base-content @max-xl/profile:mt-5 @xl/profile:mb-[1.125rem]", said.all ? "border-success/25 bg-success/10" : "border-warning/30 bg-warning/10")}>
            <p>{said.text}</p>
            {said.detail && (
              <Details className="mt-1.5">
                <p className="whitespace-pre-line [overflow-wrap:anywhere]">{said.detail}</p>
              </Details>
            )}
          </div>
        )}
      </Said>

      <div className="grid gap-[1.375rem] @xl/profile:grid-cols-[11rem_minmax(0,1fr)] @xl/profile:gap-8">
        <ProfilePicture look={look} agent={called} used={used} blocked={blocked} hint={hint} onChange={edits(setCat)} />
        <div className="grid min-w-0 content-start gap-[1.125rem]">
          <ProfileText label="Name" value={name} tidied={text.name} own={own.name} from={`From ${called}'s name in Nouride`} fault={faults.name} max={limits.name.max} app={app} onChange={edits(setName)} />
          <ProfileText label="Bio" value={bio} tidied={text.bio} own={own.bio} from={`From ${called}'s headline in Nouride`} fault={faults.bio} max={limits.bio.max} app={app} lines={3} onChange={edits(setBio)} />
          <div className="border-l-2 border-base-content/20 pl-3.5 text-sm text-base-content/65 [overflow-wrap:anywhere]">
            <p className={cn(LABEL, "mb-1")}>On {app} now</p>
            <p className="font-semibold text-base-content">{profile.now.name}</p>
            <p className="whitespace-pre-line">{profile.now.bio || "No bio"}</p>
          </div>
        </div>
      </div>

      <footer className="mt-[1.375rem] flex flex-col gap-3.5 border-t border-base-content/[0.08] pt-4 @max-xl/profile:order-3 @xl/profile:flex-row @xl/profile:items-center @xl/profile:justify-between @xl/profile:gap-6">
        <p className="max-w-xl text-[13px] leading-snug text-base-content/65">
          Changes {app} only. {called}&apos;s name and headline in Nouride stay as they are.
          {limits.nameWithPicture && ` ${app} takes the name and picture together: if it refuses one, neither changes.`}
        </p>
        <button type="submit" className="btn btn-primary min-h-11 shrink-0 px-5.5 disabled:bg-base-content/10 disabled:text-base-content/65 @max-xl/profile:w-full" disabled={!ready}>
          {update.isPending && <span className="loading loading-spinner loading-xs" />}
          {changed.length === 0 ? "Up to date" : `Update ${app}`}
        </button>
      </footer>
      <div className="@max-xl/profile:order-2">
        <ErrorNote error={update.error} />
      </div>
    </form>
  );
}
