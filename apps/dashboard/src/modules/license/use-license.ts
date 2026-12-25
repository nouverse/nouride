/**
 * What the License page asks and does. The daemon does the work, whether or not a page is open on it, so the page only
 * looks: often while something is under way, and when it is opened otherwise.
 */

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LicenseStatus, UpdateStatus } from "@nouride/wire";
import { UPDATE_QUERY_KEY } from "@/commons/hooks/use-update";
import { licenseApi } from "@/commons/lib/api.license";
import type { TabAhead } from "@/commons/lib/open-in-tab";
import { restartThrough } from "@/commons/lib/restart";
import { useMe } from "@/commons/lib/session";
import type { Sent } from "./words";

const LICENSE_QUERY_KEY = ["license"] as const;
/** A change moves by the second; an approval at Nouverse, or its word on a license just taken, by a few. */
const CHANGING_MS = 1_000;
const WAITING_MS = 3_000;

/** How soon to look again, or false where nothing on this page moves by itself. */
export function lookAgainIn(status: LicenseStatus | undefined): number | false {
  if (status?.change && status.change.step !== "failed") return CHANGING_MS;
  return status?.connect?.state === "waiting" || status?.license?.state === "pending" ? WAITING_MS : false;
}

/** Whether the updates on offer are what this license brings: refused where it does not stand, and only there. */
function goTogether({ edition, license }: LicenseStatus, updates: UpdateStatus | undefined): boolean {
  if (edition !== "pro" || !license || !updates?.check) return true;
  const { refused, plan } = updates.check;
  return (license.state === "active") !== (refused !== undefined || plan?.waitsFor === "license");
}

/**
 * Ask Nouverse for a license, and send the tab the press opened to where its owner says yes: the page about this
 * machine, or Pro in the Vault, which puts what is bought there on this machine.
 */
async function connecting({ to, tab }: { to: Sent["to"]; tab: TabAhead }): Promise<{ after: LicenseStatus; sent: Sent; code: string | null }> {
  try {
    const after = await licenseApi.connectLicense();
    const { link, buyUrl = null, userCode = null } = after.connect ?? {};
    // Gone from the shelf since the page was drawn, Pro has no page to buy it on, and the one about this machine says so.
    const buys = to === "vault" && buyUrl !== null;
    const address = buys ? buyUrl : link;
    if (!address) tab.close();
    return { after, sent: { to: buys ? "vault" : "nouverse", tab: address ? tab.go(address) : false }, code: userCode };
  } catch (err) {
    tab.close();
    throw err;
  }
}

export function useLicense(enabled: boolean) {
  const queryClient = useQueryClient();
  const license = useQuery({
    queryKey: LICENSE_QUERY_KEY,
    queryFn: () => licenseApi.licenseStatus(),
    refetchInterval: (query) => lookAgainIn(query.state.data),
    retry: false,
    enabled,
  });
  // Each answers with the page as it is afterwards.
  const onSuccess = (after: LicenseStatus) => queryClient.setQueryData(LICENSE_QUERY_KEY, after);
  const again = useMutation({ mutationFn: () => licenseApi.licenseStatus(true), onSuccess });
  const code = useMutation({ mutationFn: licenseApi.enterLicenseCode, onSuccess });
  const connect = useMutation({ mutationFn: connecting, onSuccess: ({ after }) => onSuccess(after) });
  const stop = useMutation({ mutationFn: licenseApi.stopConnectingLicense, onSuccess });
  const change = useMutation({ mutationFn: licenseApi.changeToPro, onSuccess });

  /** Pro is in place and the daemon is about to go: its restart is followed as any other, on every page of this tab. */
  const restarting = license.data?.change?.step === "restarting";
  useEffect(() => {
    if (restarting) void restartThrough(async () => ({ waiting: true, note: "Nouride changes to Pro with this restart." }));
  }, [restarting]);

  /**
   * Which updates come here follows from the license, and is asked once per page load: again where the license changed.
   * It does so with no page open on it too, so the first look is held against the updates themselves.
   */
  const now = license.data;
  const held = now && `${now.license?.id} ${now.license?.state}`;
  const known = useRef(held);
  useEffect(() => {
    if (!now) return;
    const changed = known.current !== undefined && known.current !== held;
    if (changed || !goTogether(now, queryClient.getQueryData(UPDATE_QUERY_KEY))) void queryClient.invalidateQueries({ queryKey: UPDATE_QUERY_KEY });
    known.current = held;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each license and standing, not at every look
  }, [held, queryClient]);

  /**
   * That Pro is off is said above every page and on Users, by who is signed in and by the accounts: both are asked again
   * once the license says otherwise, so what is said there goes with the license that ends it.
   */
  const off = now?.proOff;
  const said = useMe().data?.proOff ?? null;
  useEffect(() => {
    if (off === undefined || off === said) return;
    for (const queryKey of [["me"], ["users"]]) void queryClient.invalidateQueries({ queryKey });
  }, [off, said, queryClient]);

  // By its code, so a connection somebody else began, or one from before this page was opened, is not said to be this press's.
  const sent = connect.data && connect.data.code === now?.connect?.userCode ? connect.data.sent : null;

  return { license, again, code, connect, sent, stop, change };
}

export type LicenseActions = ReturnType<typeof useLicense>;
