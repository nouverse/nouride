/** Community becoming Pro: how far it is, or what it stopped at. The daemon does it, so the page can be left. */

import { RotateCw } from "lucide-react";
import type { LicenseChange } from "@nouride/wire";
import { ErrorNote } from "@/commons/components/ui/ui";
import { Details } from "@/commons/components/ui/Details";
import { ProgressBar } from "@/commons/components/ui/ProgressBar";
import type { LicenseActions } from "../use-license";
import { failedSaid } from "../words";
import { Panel, WriteTo } from "./Panel";

type Step = Exclude<LicenseChange["step"], "failed">;

/** How far along each step begins, of a hundred: the download is most of the wait, and the only one that is counted. */
const STEPS: Readonly<Record<Step, { said: string; from: number }>> = {
  downloading: { said: "Downloading Pro", from: 0 },
  installing: { said: "Checking it, and putting it in place", from: 85 },
  restarting: { said: "Restarting, once nothing is running", from: 95 },
};

export function ChangeCard({ step, percent }: { step: Step; percent: number | null }) {
  const { said, from } = STEPS[step];
  const done = step === "downloading" ? Math.round((percent ?? 0) * (STEPS.installing.from / 100)) : from;
  return (
    <Panel title="Changing to Pro" said="It restarts once, when nothing is running. Everything on it stays as it is.">
      <ProgressBar done={done} total={100} label="Changing to Pro" className="mt-4" />
      <p role="status" className="mt-2.5 text-sm leading-relaxed text-base-content/65">
        {said}
        {step === "downloading" && percent !== null && <span className="tabular-nums">, {percent}%</span>}
      </p>
    </Panel>
  );
}

/** `again`: the license still holds, so trying once more is all there is to do. */
export function FailedCard({ failed, again }: { failed: NonNullable<LicenseChange["failed"]>; again: LicenseActions["change"] | null }) {
  return (
    <Panel
      title="Nouride did not change to Pro"
      tone="warn"
      said={
        <>
          {failedSaid(failed.what)}
          <WriteTo after="If it stops here again, write to" />
        </>
      }
    >
      {again && (
        <button type="button" className="btn btn-primary mt-4 h-11 gap-2 px-5" disabled={again.isPending} onClick={() => again.mutate()}>
          <RotateCw size={16} className={again.isPending ? "animate-spin" : undefined} aria-hidden="true" /> Try again
        </button>
      )}
      <ErrorNote error={again?.error} />
      <Details className="mt-3">
        <p>{failed.detail}</p>
      </Details>
    </Panel>
  );
}
