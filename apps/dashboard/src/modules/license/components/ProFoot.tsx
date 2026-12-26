/**
 * What the Pro card ends with: the way to it from this machine. To the Vault and to a license there is already, where
 * this page can take one; why not in their place, where Pro could not run here; and nothing at all for whoever has it.
 */

import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ExternalLink, Loader2 } from "lucide-react";
import type { LicenseStatus } from "@nouride/wire";
import { ErrorNote } from "@/commons/components/ui/ui";
import { DOCS_URL } from "@/commons/lib/docs";
import { openTabAhead } from "@/commons/lib/open-in-tab";
import type { LicenseActions } from "../use-license";
import { buildSaid, editionNow, hasRoom, onSale, takesOne, vaultAway } from "../words";

export function ProFoot({ status, actions }: { status: LicenseStatus; actions: LicenseActions }) {
  const foot = footOf(status, actions);
  return foot && <div className="mt-auto grid gap-2.5 pt-5">{foot}</div>;
}

function footOf(status: LicenseStatus, actions: LicenseActions): ReactNode {
  const { license, install, build, targets } = status;
  if (takesOne(status)) return vaultAway(status) ? null : <Take status={status} actions={actions} />;
  const room = hasRoom(license);
  if (status.edition === "pro" || (!room && license?.state !== "active")) return null;
  const why = buildSaid(build, targets);
  if (why) {
    return (
      <Why said={why}>
        {build === "update_first" && (
          <Link to="/update" className={`${DOOR} btn-primary`}>
            Open Update
          </Link>
        )}
      </Why>
    );
  }
  if (install !== "self") return <ByInstall status={status} install={install} buys={room} />;
  // What the license brings is Nouverse's word, and a change that failed has its own way to try again.
  if (status.unreachable || status.change?.failed) return null;
  return <Change change={actions.change} />;
}

/** `h-12`: the two are the page's own doors, and a finger's. */
const DOOR = "btn h-12 w-full gap-2 text-[15px]";

function Take({ status, actions }: { status: LicenseStatus; actions: LicenseActions }) {
  const { connect, code } = actions;
  const sold = onSale(status) !== null;
  const busy = connect.isPending || code.isPending;
  const to = connect.isPending ? connect.variables.to : null;
  // The tab is opened in the press itself: no browser lets one open later.
  const start = (where: "vault" | "nouverse") => connect.mutate({ to: where, tab: openTabAhead() });
  return (
    <>
      {/* One that is over has its note over the page, which says as much. */}
      {status.license === null && status.edition === "pro" && (
        <p className="text-sm leading-relaxed text-base-content/65">This Nouride has no license. Everything on it works, and a license is what brings it Pro updates.</p>
      )}
      {sold && (
        <button type="button" className={`${DOOR} btn-primary`} disabled={busy} onClick={() => start("vault")}>
          {editionNow(status) === "pro" ? "Get a license in the Vault" : "Get Pro in the Vault"} <Going going={to === "vault"} />
        </button>
      )}
      <button type="button" className={`${DOOR} ${sold ? "btn-outline" : "btn-primary"}`} disabled={busy} onClick={() => start("nouverse")}>
        I have a license, connect it {to === "nouverse" && <Going going />}
      </button>
      <ErrorNote error={connect.error} />
    </>
  );
}

const Going = ({ going }: { going: boolean }) => (going ? <Loader2 size={17} className="animate-spin" aria-hidden="true" /> : <ExternalLink size={17} aria-hidden="true" />);

/** Community with a license and nothing under way: a build before Pro was put back, or an earlier try did not get there. */
function Change({ change }: { change: LicenseActions["change"] }) {
  return (
    <>
      <button type="button" className={`${DOOR} btn-primary`} disabled={change.isPending} onClick={() => change.mutate()}>
        {change.isPending && <Loader2 size={17} className="animate-spin" aria-hidden="true" />} Change to Pro
      </button>
      <p className="text-[13px] leading-relaxed text-base-content/65">Everything on this Nouride stays as it is, and it restarts once, when nothing is running.</p>
      <ErrorNote error={change.error} />
    </>
  );
}

/** How a license becomes Pro on this kind of machine, where that is not this page's to do. */
function ByInstall({ status, install, buys }: { status: LicenseStatus; install: Exclude<LicenseStatus["install"], "self">; buys: boolean }) {
  const pro = buys ? onSale(status) : null;
  if (install === "home_app") return <Why said="This Nouride runs inside Nouride Home, which brings its own. Pro is not part of Nouride Home yet." />;
  const container = install === "container";
  return (
    <Why
      said={
        container
          ? "This Nouride runs in a container, and Pro does not: it is put on the machine itself, and goes on with everything you have here. Whoever runs this server moves it once, with a code for the license from your Nouverse Library."
          : "Nouride cannot put Pro in place by itself here. Whoever runs this server does it once, with the command your Nouverse Library shows beside the license's code, and everything on this Nouride stays."
      }
    >
      {pro && (
        <a href={pro.url} target="_blank" rel="noreferrer" className={`${DOOR} btn-primary`}>
          Get Pro in the Vault <ExternalLink size={17} aria-hidden="true" />
        </a>
      )}
      <a href={container ? `${DOCS_URL}/docs/deployment/docker/#moving-to-pro` : status.libraryUrl} target="_blank" rel="noreferrer" className={`${DOOR} btn-outline`}>
        {container ? "How it is moved" : "Open your Library"}
      </a>
    </Why>
  );
}

/** Why Pro is not to be had from here, in the place of the way to it. */
function Why({ said, children }: { said: string; children?: ReactNode }) {
  return (
    <>
      <p className="rounded-[14px] bg-base-content/[0.05] px-4 py-3 text-sm leading-relaxed text-base-content/80">{said}</p>
      {children}
    </>
  );
}
