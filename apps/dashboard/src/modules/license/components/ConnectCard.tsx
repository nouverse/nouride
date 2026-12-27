/**
 * While Nouverse waits for its owner's yes: the code to compare with the one it shows, and the way back to it. The
 * address names this machine there, so what keeps a license from a machine nobody meant is that comparison.
 */

import { ExternalLink } from "lucide-react";
import type { LicenseConnect } from "@nouride/wire";
import { ErrorNote } from "@/commons/components/ui/ui";
import type { LicenseActions } from "../use-license";
import { yesSaid } from "../words";
import { Panel } from "./Panel";

export function ConnectCard({ connect, actions: { sent, stop } }: { connect: LicenseConnect; actions: LicenseActions }) {
  const vault = sent?.to === "vault" ? connect.buyUrl : null;
  return (
    <Panel title="Say yes at Nouverse" said={yesSaid(sent ?? { to: "nouverse", tab: false })}>
      <p className="mt-4">
        <span className="inline-block rounded-[14px] border border-base-content/[0.08] bg-base-200 px-4 py-2 font-mono text-2xl font-medium tracking-[0.1em] text-base-content">{connect.userCode}</span>
      </p>
      <a href={vault ?? connect.link} target="_blank" rel="noreferrer" className="btn btn-primary mt-3.5 h-11 gap-2 px-5">
        {vault ? "Open the Vault" : "Open Nouverse"} <ExternalLink size={16} aria-hidden="true" />
      </a>
      <div className="mt-5 flex items-center justify-between gap-5 border-t border-base-content/[0.08] pt-4 max-sm:flex-col max-sm:items-stretch">
        <p role="status" className="max-w-[52ch] text-sm leading-relaxed text-base-content/65">
          This page goes on by itself. To use your phone instead, open <span className="[overflow-wrap:anywhere]">{spoken(connect.url)}</span> there and type the code.
        </p>
        <button type="button" className="btn btn-ghost h-11 px-5" disabled={stop.isPending} onClick={() => stop.mutate()}>
          Stop
        </button>
      </div>
      <ErrorNote error={stop.error} />
    </Panel>
  );
}

/** An address as somebody types it on another device: with nothing before its name. */
function spoken(url: string): string {
  const { host, pathname } = new URL(url);
  return `${host}${pathname}`;
}
