/**
 * Linking a WhatsApp account by scanning a QR code.
 * Remade with Apple HIG: clear visual instructions, elegant QR container,
 * and live pairing polling.
 */

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { CheckCircle2, Link2, Loader2, QrCode, Unlink } from "lucide-react";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import { isAdmin, useMe } from "@/commons/lib/session";
import { useConfirm } from "@/commons/components/ui/confirm";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { ErrorNote } from "@/commons/components/ui/ui";
import { WhatsAppRisk } from "@/modules/agents/components/WhatsAppRisk";

/** One number's link: its state by its own id, and above it what a number of an agent open to everyone should know. */
export function WhatsAppPairing({ gatewayId, agentId }: { gatewayId: string; agentId: string }) {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status });
  const answersAnyone = status.data?.agents.find((agent) => agent.id === agentId)?.access === "open";
  return (
    <div className="space-y-4">
      {answersAnyone ? <WhatsAppRisk open /> : null}
      <PairingState gatewayId={gatewayId} />
    </div>
  );
}

function PairingState({ gatewayId }: { gatewayId: string }) {
  const admin = isAdmin(useMe().data ?? null);
  const pairing = useQuery({
    queryKey: ["pairing", gatewayId],
    queryFn: () => api.pairing(gatewayId),
    refetchInterval: (query) => (query.state.data?.linked ? false : 3_000),
    retry: false,
  });

  const [image, setImage] = useState<string | null>(null);
  const qr = pairing.data?.qr ?? null;

  useEffect(() => {
    if (!qr) {
      setImage(null);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(qr, { margin: 1, width: 240, errorCorrectionLevel: "M" })
      .then((url) => {
        if (!cancelled) setImage(url);
      })
      .catch(() => {
        if (!cancelled) setImage(null);
      });
    return () => {
      cancelled = true;
    };
  }, [qr]);

  if (pairing.isPending) return <TextLoading lines={2} className="max-w-sm py-4" />;

  // Only a connection the server does not hold is one a restart starts; any other failed ask is said as itself.
  if (pairing.error instanceof ApiError && pairing.error.status === 404) {
    return (
      <div className="alert alert-warning bg-warning/10 border border-warning/30 text-warning text-xs rounded-xl p-3">
        <span>This WhatsApp connection is not running yet. Restart Nouride after saving to start it.</span>
      </div>
    );
  }

  // Asked again in a moment: what was last answered stays meanwhile.
  if (!pairing.data) return <ErrorNote error={pairing.error} />;

  if (pairing.data.linked) {
    return (
      <div className="border border-success/30 bg-success/10 flex items-center gap-3 rounded-2xl p-4 shadow-xs">
        <CheckCircle2 size={20} className="text-success shrink-0" />
        <div className="text-sm">
          <p className="font-bold text-success">Device Linked & Authenticated</p>
          <p className="text-base-content/70 mt-0.5">
            WhatsApp session is active and securely encrypted. It will remain linked across restarts.
          </p>
        </div>
      </div>
    );
  }

  if (pairing.data?.loggedOut) return <LoggedOut gatewayId={gatewayId} />;

  // WhatsApp ended the link once: its old login is tried again before the number is said to be logged out.
  if (pairing.data?.tryingAgain) {
    return (
      <div className="flex items-center gap-2.5 py-4 text-xs font-medium text-base-content/65" data-checking-link>
        <Loader2 size={15} className="animate-spin text-primary" /> WhatsApp ended this number's link. Trying it once more…
      </div>
    );
  }

  // The server gives the code to an admin alone: anyone else would wait for it for ever.
  if (!admin) {
    return <p className="py-4 text-xs font-medium text-base-content/65">This number is not linked yet. The QR code to link it is shown to an admin.</p>;
  }

  if (!image) {
    return (
      <div className="flex items-center gap-2.5 py-4 text-xs font-medium text-base-content/65">
        <Loader2 size={15} className="animate-spin text-primary" /> Getting the QR code to pair with…
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 p-4 rounded-2xl bg-base-200/40 border border-base-content/[0.08]">
      <div className="p-3 bg-white rounded-2xl border border-base-300 shadow-md shrink-0">
        <img
          src={image}
          alt="WhatsApp QR pairing code"
          className="rounded-xl"
          width={240}
          height={240}
        />
      </div>

      <div className="space-y-3.5 text-sm max-w-md">
        <div className="flex items-center gap-2">
          <QrCode size={16} className="text-primary" />
          <h4 className="font-bold text-base-content text-sm sm:text-base">Scan with WhatsApp</h4>
        </div>

        <ol className="space-y-2.5 text-base-content/80">
          <li className="flex items-start gap-2.5">
            <span className="size-5 rounded-full bg-primary/10 text-primary font-bold text-xs grid place-items-center shrink-0 mt-0.5">1</span>
            <span>Open WhatsApp on your phone → tap <b>Settings</b> → <b>Linked Devices</b>.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="size-5 rounded-full bg-primary/10 text-primary font-bold text-xs grid place-items-center shrink-0 mt-0.5">2</span>
            <span>Tap <b>Link a Device</b> and point your camera at this QR code.</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="size-5 rounded-full bg-primary/10 text-primary font-bold text-xs grid place-items-center shrink-0 mt-0.5">3</span>
            <span className="text-base-content/65">
              The QR code auto-refreshes every 20 seconds. Once scanned, pairing is complete.
            </span>
          </li>
        </ol>
      </div>
    </div>
  );
}

/**
 * A number logged out from its phone. Nouride keeps its old login and does not connect again by itself, since one logout
 * signal from WhatsApp is not taken as the end of a link; so no code would ever come, and the page waited for one with
 * a spinner and no way out but removing the connection. Linked again on the person's word: a new code, here.
 */
function LoggedOut({ gatewayId }: { gatewayId: string }) {
  const admin = isAdmin(useMe().data ?? null);
  const queryClient = useQueryClient();
  const { ask, dialog } = useConfirm();
  const again = useMutation({
    mutationFn: async () => {
      const sure = await ask({
        title: "Link this number again?",
        body: "Its old link is removed, and a new QR code shows here. Scan it from the phone that holds this number.",
        confirmLabel: "Link again",
      });
      if (sure) await api.linkAgain(gatewayId);
      return sure;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["pairing", gatewayId] });
      await queryClient.invalidateQueries({ queryKey: ["status"] });
    },
  });
  return (
    <div className="border-warning/30 bg-warning/10 space-y-3 rounded-2xl border p-4" data-logged-out>
      {dialog}
      <div className="flex items-start gap-3">
        <Unlink size={18} className="text-warning mt-0.5 shrink-0" aria-hidden="true" />
        <div className="text-sm">
          <p className="font-semibold">This number was logged out from its phone</p>
          <p className="text-base-content/70 mt-0.5">
            It stopped, and messages to it are not answered. {admin ? "Link it again to show a new QR code to scan." : "An admin can link it again."}
          </p>
        </div>
      </div>
      <ErrorNote error={again.error} />
      {admin ? (
        <button type="button" className="btn btn-sm btn-primary rounded-xl gap-2" disabled={again.isPending} onClick={() => again.mutate()}>
          {again.isPending ? <span className="loading loading-spinner loading-xs" /> : <Link2 size={14} aria-hidden="true" />} Link again
        </button>
      ) : null}
    </div>
  );
}
