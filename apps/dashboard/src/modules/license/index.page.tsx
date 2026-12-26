/**
 * License: the two editions there are, the one this Nouride has, and how it gets the other.
 *
 * Community and Pro stand beside each other in the Vault's own words, with its pictures and prices as they are now, so
 * nobody has to go there to know what Pro is; the press that goes there buys. Where the Vault cannot be read, they are
 * as it last gave them or as this release carries them, and the page says so over them. Under them is the license this
 * Nouride has, and over them what is wrong with it. While Nouverse is waited for, and while Community changes to Pro,
 * that is all there is to see.
 */

import { RefreshCw } from "lucide-react";
import type { LicenseStatus } from "@nouride/wire";
import { Bone, Loading } from "@/commons/components/ui/Skeleton";
import { Card, EmptyState, ErrorNote, PageHeader } from "@/commons/components/ui/ui";
import { isAdmin, useMe } from "@/commons/lib/session";
import { ChangeCard, FailedCard } from "./components/ChangeCard";
import { CodeCard } from "./components/CodeCard";
import { ConnectCard } from "./components/ConnectCard";
import { Editions } from "./components/Editions";
import { HeldCard } from "./components/HeldCard";
import { Note, Panel, WriteTo } from "./components/Panel";
import { useLicense, type LicenseActions } from "./use-license";
import { chooses, connectSaid, editionNow, hasRoom, stillHere, takesOne, troubleSaid, vaultAway, vaultSaid } from "./words";

export default function LicensePage() {
  const admin = isAdmin(useMe().data ?? null);
  const actions = useLicense(admin);
  const { license, again } = actions;
  const status = license.data;

  if (!admin) {
    return (
      <div className="space-y-6">
        <PageHeader title="License" />
        <Card>
          <EmptyState pose="searching" title="For an admin" description="Which license this Nouride has, and whose it is, are an admin's to look at." />
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-[900px] space-y-5">
      <PageHeader
        title="License"
        {...(status && !underWay(status) ? { description: ON[editionNow(status)] } : {})}
        actions={
          status && !underWay(status) && !vaultSaid(status) ? (
            <button type="button" className="btn btn-ghost h-11 gap-2 px-4 max-sm:w-11 max-sm:px-0" aria-label="Check again" disabled={again.isPending} onClick={() => again.mutate()}>
              <RefreshCw size={18} className={again.isPending ? "animate-spin" : undefined} aria-hidden="true" /> <span className="max-sm:hidden">Check again</span>
            </button>
          ) : undefined
        }
      />
      {license.isPending && <EditionsLoading />}
      <ErrorNote error={status ? again.error : license.error} />
      {status && <Standing status={status} actions={actions} />}
    </div>
  );
}

const ON = { community: "You are on Community.", pro: "You are on Pro." } as const;

/** Something goes on by itself, and is all the page is about until it is done. */
const underWay = ({ change, connect, license }: LicenseStatus): boolean => (change !== null && change.step !== "failed") || (connect?.state === "waiting" && hasRoom(license));

function Standing({ status, actions }: { status: LicenseStatus; actions: LicenseActions }) {
  const { license, change, connect } = status;
  if (change && change.step !== "failed") return <ChangeCard step={change.step} percent={change.percent} />;
  if (connect?.state === "waiting" && hasRoom(license)) return <ConnectCard connect={connect} actions={actions} />;

  const trouble = troubleSaid(status);
  const canTryAgain = license?.state === "active" && status.build === "available" && !status.unreachable;
  return (
    <>
      {trouble && (
        <Note title={trouble.title}>
          {trouble.said}
          {trouble.write && <WriteTo after={trouble.write} />}
        </Note>
      )}
      {change?.failed && <FailedCard failed={change.failed} again={canTryAgain ? actions.change : null} />}
      {connect && connect.state !== "waiting" && <Note title="Nothing was connected">{connectSaid[connect.state]}</Note>}
      <VaultNote status={status} again={actions.again} />
      {chooses(status) && <Editions status={status} actions={actions} />}
      {takesOne(status) && !vaultAway(status) && <CodeCard actions={actions} />}
      {license && stillHere(license) && <HeldCard license={license} status={status} actions={actions} />}
    </>
  );
}

/** That the two editions are not the Vault's word now, over them, with the way to ask it again. */
function VaultNote({ status, again }: { status: LicenseStatus; again: LicenseActions["again"] }) {
  const vault = vaultSaid(status);
  if (!vault) return null;
  return (
    <Panel title={vault.title} said={vault.said}>
      {/* The first thing to do while Nouverse is out of reach. Where it answers, that is on the cards below. */}
      <button type="button" className={`btn mt-4 h-11 gap-2 px-5 ${status.unreachable ? "btn-primary" : "btn-outline"}`} disabled={again.isPending} onClick={() => again.mutate()}>
        <RefreshCw size={16} className={again.isPending ? "animate-spin" : undefined} aria-hidden="true" /> Try again
      </button>
    </Panel>
  );
}

/** The two cards on their way, each with its picture's place. */
function EditionsLoading() {
  return (
    <Loading inside="grid grid-cols-1 gap-5 md:grid-cols-2">
      {["community", "pro"].map((which) => (
        <div key={which} className="overflow-hidden rounded-[22px] border border-base-content/[0.06]">
          <div className="aspect-video bg-base-content/[0.06] max-md:aspect-[2/1]" />
          <div className="space-y-3.5 p-5 sm:p-6">
            <Bone className="h-5 w-1/3 bg-base-content/10" />
            <Bone className="h-7 w-2/5" />
            <Bone className="w-11/12" />
            <Bone className="w-4/5" />
            <Bone className="w-2/3" />
          </div>
        </div>
      ))}
    </Loading>
  );
}
