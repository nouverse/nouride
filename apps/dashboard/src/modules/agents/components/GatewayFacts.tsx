/** What a connection is set to, in one row: whether it starts with Nouride, what it reads of a group, and its key. */

import type { ReactNode } from "react";
import type { GatewayInstance } from "@nouride/wire";
import { Details } from "@/commons/components/ui/Details";

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-base-content/[0.05] bg-base-200/40 p-3">
      <dt className="mb-1 font-mono text-xs font-medium uppercase tracking-wide text-base-content/65">{title}</dt>
      <dd className="font-semibold text-base-content">{children}</dd>
    </div>
  );
}

export function GatewayFacts({ gateway, groupContextDefault }: { gateway: GatewayInstance; groupContextDefault: number }) {
  const messages = gateway.groupContextMessages ?? groupContextDefault;
  return (
    <div className="@container/facts">
      <dl className="grid grid-cols-1 gap-2.5 text-sm @xl/facts:grid-cols-3 @xl/facts:gap-3.5">
        <Fact title="Connects when Nouride starts">{gateway.enabled ? "Yes" : "No"}</Fact>
        <Fact title="Group context">
          {messages === 0 ? (
            "Off"
          ) : (
            <>
              {messages} messages
              {gateway.groupContextMessages === undefined && <span className="font-normal text-base-content/65"> (the default)</span>}
            </>
          )}
        </Fact>
        <Fact title="Its key">
          {gateway.hasCredential ? (
            <>
              Saved
              <Details className="font-normal">
                <p>
                  As the secret <code className="rounded-md bg-base-300/80 px-1.5 py-0.5 text-[11px]">{gateway.tokenSecret || `${gateway.id}-key`}</code>
                </p>
              </Details>
            </>
          ) : (
            <span className="font-medium text-error">Not saved yet</span>
          )}
        </Fact>
      </dl>
    </div>
  );
}
