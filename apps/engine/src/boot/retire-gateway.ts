/** A connection taken down for good, for whoever removes it: what a saved config alone cannot do to a live socket. */

import { WhatsAppGateway } from "@nouride/gateways";
import { createLogger, type Gateway } from "@nouride/shared";

const log = createLogger("daemon");

/**
 * Take a connection down for real, so removing it does not need a restart.
 *
 * WhatsApp gets the full treatment: unlink the device from the phone and stop the bridge, both
 * *before* `removeGateway` deletes the session. The other platforms have no session on disk and
 * nothing to log out of, so stopping is the whole job.
 *
 * Dropped from the map last. While it is still in there the pipeline can route to it, the
 * dashboard reports it, and the health check counts it — all describing something that no longer
 * has a config entry.
 */
export async function retireGateway(gateways: Map<string, Gateway>, id: string): Promise<{ stopped: boolean; loggedOut: boolean; reason?: string }> {
  const gateway = gateways.get(id);
  if (!gateway) return { stopped: false, loggedOut: false, reason: "it was not running" };

  let loggedOut = false;
  let reason: string | undefined;
  try {
    if (gateway instanceof WhatsAppGateway) {
      const outcome = await gateway.logoutAndStop();
      loggedOut = outcome.loggedOut;
      reason = outcome.reason;
    } else {
      await gateway.stop();
    }
  } catch (err) {
    // Still dropped below. A gateway that refused to stop cleanly is worse to keep than to
    // forget: it holds a socket and a token for a connection the operator has deleted.
    reason = String(err);
    log.warn("gateway did not stop cleanly while being removed", { gateway: id, error: reason });
  }

  gateways.delete(id);
  return { stopped: true, loggedOut, ...(reason ? { reason } : {}) };
}
