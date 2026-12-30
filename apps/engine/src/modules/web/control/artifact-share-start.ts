/**
 * The install's guest links, as boot starts them: swept, and kept clear of what the secret store comes to hold after
 * they were made.
 *
 * A link's copy is looked through for every stored secret when it is made, and is what a guest reads from then on. A
 * value an agent wrote into a page before a person stored it as a secret would stay readable at the link. So every
 * value the store comes to hold is looked for in every live copy before the store answers (`hideStored`), and every
 * value it holds once as the daemon starts, for what another process stored while it was stopped. What changed is
 * logged and written to the audit, a link by its hash and a secret not at all.
 */

import type { SecretStore } from "@nouride/secrets";
import { createLogger } from "@nouride/shared";
import type { AuditPort } from "@/commons/audit.store.ts";
import { ArtifactShareStore, linkName, type SharesOptions } from "./artifact-share.store.ts";

const log = createLogger("artifact-shares");

/** What the links are started with: who is still there, the timers the daemon stops, the secrets to keep out of the copies, and where a change is written. */
export interface SharesInstall {
  /** Every agent there is, one whose pack did not load among them (`AgentRegistry.everyId`). */
  agentsThere: () => ReadonlySet<string>;
  timers: ReturnType<typeof setInterval>[];
  secrets: Pick<SecretStore, "onValues" | "knownValues">;
  audit: Pick<AuditPort, "record">;
}

function keepClear(shares: ArtifactShareStore, install: SharesInstall): void {
  const look = async (values: Record<string, string>): Promise<void> => {
    const found = await shares.hideStored(values);
    for (const row of found.hidden) {
      log.info("a secret stored after a guest link was made was hidden in its copy", { agent: row.agent, path: row.path, link: linkName(row.id) });
      install.audit.record({ action: "artifact_share_secret_hidden", actor: "system", details: { agent: row.agent, path: row.path, link: linkName(row.id) } });
    }
    for (const row of found.revoked) {
      log.warn("a guest link was revoked: its copy holds a secret stored after it was made, where it cannot be hidden", { agent: row.agent, path: row.path, link: linkName(row.id) });
      install.audit.record({ action: "artifact_share_revoked", actor: "system", details: { agent: row.agent, path: row.path, link: linkName(row.id), why: "a stored secret in its copy" } });
    }
  };
  install.secrets.onValues(look);
  void look(install.secrets.knownValues()).catch((err: unknown) => log.warn("the guest links' copies could not be looked through at the start", { error: String(err) }));
}

/**
 * What an ended link or a removed agent left behind is swept now and each hour after, on a timer the daemon stops
 * with the rest (`timers`); the live copies are looked through for the stored secrets now, and for each one stored
 * after.
 */
export function startShares(options: SharesOptions, install: SharesInstall): ArtifactShareStore {
  const shares = new ArtifactShareStore(options);
  const sweep = () => {
    try {
      const swept = shares.sweep(install.agentsThere());
      if (swept.revoked + swept.removed > 0) log.info("guest links swept", swept);
    } catch (err) {
      log.warn("guest links could not be swept", { error: String(err) });
    }
  };
  sweep();
  install.timers.push(setInterval(sweep, 60 * 60 * 1000));
  keepClear(shares, install);
  return shares;
}
