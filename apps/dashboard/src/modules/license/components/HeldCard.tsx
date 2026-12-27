/** The license this Nouride has: whose it is, and what its owner can do with it from here. */

import type { ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Loader2 } from "lucide-react";
import type { LicenseHeld, LicenseStatus } from "@nouride/wire";
import { ErrorNote } from "@/commons/components/ui/ui";
import { ToggleRow } from "@/commons/components/ui/ToggleRow";
import { applianceApi } from "@/commons/lib/api.appliance";
import { ago } from "@/commons/lib/format";
import type { LicenseActions } from "../use-license";
import { heldSaid, moveSaid, onSale } from "../words";
import { Panel } from "./Panel";

export function HeldCard({ license, status, actions }: { license: LicenseHeld; status: LicenseStatus; actions: LicenseActions }) {
  const { kind, state, owner, id, checkedAt, automaticUpdates, libraryUrl } = license;
  const holds = kind === "server" && (state === "active" || state === "pending");
  const said = heldSaid(license, status.edition);
  // A page that was opened while Nouverse was away shows this all the same, so it says from when it is.
  const away = status.unreachable ? "Nouverse could not be reached just now, so this is what was known before." : null;
  return (
    <Panel
      title="Your license"
      said={[said, away].filter(Boolean).join(" ")}
      badge={
        state === "pending" && (
          <span className="badge badge-ghost badge-soft gap-1.5 font-mono font-medium">
            <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Checking
          </span>
        )
      }
    >
      {(owner ?? id) && (
        <dl className="mt-4 grid grid-cols-1 gap-x-4 text-sm sm:grid-cols-[150px_1fr] sm:gap-y-2.5">
          {owner && (
            <Row label="Licensed to">
              {owner.name ? (
                <>
                  <b className="font-bold">{owner.name}</b> · {owner.email}
                </>
              ) : (
                owner.email
              )}
            </Row>
          )}
          {kind === "server" && <Row label="This machine">{status.machine}</Row>}
          {id && (
            <Row label="License">
              <span className="font-mono text-[13px]">{id}</span>
            </Row>
          )}
          {checkedAt !== null && <Row label="Last checked">{ago(checkedAt)}</Row>}
        </dl>
      )}
      {kind === "box" && (
        <Link to="/box" className="btn btn-outline mt-4 h-11 px-5">
          Open My Box
        </Link>
      )}
      {holds && automaticUpdates !== null && <AutomaticUpdates on={automaticUpdates} after={() => void actions.license.refetch()} />}
      {holds && (
        <div className={`${PART} flex items-center justify-between gap-5 max-sm:flex-col max-sm:items-stretch`}>
          <p className="max-w-[52ch] text-sm leading-relaxed text-base-content/65">{moveSaid(status.edition, onSale(status)?.moves ?? null)}</p>
          <a href={libraryUrl} target="_blank" rel="noreferrer" className="btn btn-outline h-11 gap-2 px-5">
            Move to another machine <ExternalLink size={16} aria-hidden="true" />
          </a>
        </div>
      )}
    </Panel>
  );
}

/** What can be done with it, under a line of its own. */
const PART = "mt-[1.125rem] border-t border-base-content/[0.08] pt-[1.125rem]";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-base-content/65">{label}</dt>
      <dd className="text-base-content [overflow-wrap:anywhere] max-sm:mb-2.5">{children}</dd>
    </>
  );
}

function AutomaticUpdates({ on, after }: { on: boolean; after: () => void }) {
  const save = useMutation({ mutationFn: applianceApi.boxSetAutomaticUpdates, onSuccess: after });
  return (
    <div className={`${PART} space-y-3`}>
      <ToggleRow
        end
        label="Install updates automatically"
        hint="Overnight, while nobody is using this Nouride."
        checked={save.isPending ? save.variables : on}
        disabled={save.isPending}
        onChange={(next) => save.mutate(next)}
      />
      <ErrorNote error={save.error} />
    </div>
  );
}
