/** Taking a license with a code from its owner's Library: folded, as connecting an account needs none. */

import { useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { ErrorNote } from "@/commons/components/ui/ui";
import type { LicenseActions } from "../use-license";

export function CodeCard({ actions: { code, connect } }: { actions: LicenseActions }) {
  const [typed, setTyped] = useState("");
  const busy = code.isPending || connect.isPending;
  return (
    <details className="group rounded-[22px] border border-base-content/[0.08] bg-base-100 shadow-soft">
      <summary className="flex min-h-[3.75rem] cursor-pointer list-none items-center justify-between gap-3.5 rounded-[22px] px-5 py-4 select-none sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-[15px] font-bold text-base-content">Use a license code instead</span>
          <span className="block text-sm leading-relaxed text-base-content/65">For when Nouverse cannot be opened on this device.</span>
        </span>
        <ChevronDown size={20} aria-hidden="true" className="shrink-0 text-base-content/65 transition-transform group-open:rotate-180" />
      </summary>
      <form
        className="max-w-xl space-y-3 px-5 pb-6 pt-1 sm:px-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (typed.trim() && !busy) code.mutate(typed.trim());
        }}
      >
        <label htmlFor="license-code" className="block text-sm leading-relaxed text-base-content/65">
          Get it in your Nouverse Library. It works once.
        </label>
        <div className="flex gap-2">
          <input
            id="license-code"
            className="input h-11 min-w-0 flex-1 rounded-[14px] font-mono text-base"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={64}
          />
          <button type="submit" className="btn btn-outline h-11 gap-2" disabled={busy || !typed.trim()}>
            {code.isPending && <Loader2 size={16} className="animate-spin" aria-hidden="true" />} Use it
          </button>
        </div>
        <ErrorNote error={code.error} />
      </form>
    </details>
  );
}
