/**
 * Signing out, asked first — from the sidebar and from My Account alike.
 *
 * The sidebar's Sign Out sits beside the theme toggle, one misclick away, and ended the session at
 * once. One hook for both buttons, so they ask the same question and do the same thing.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { api } from "@/commons/lib/api";
import { forgetLastSession } from "@/commons/lib/last-session";
import { forgetPerson } from "@/commons/lib/forget-person";
import { useConfirm } from "@/commons/components/ui/confirm";

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { ask, dialog } = useConfirm();

  const signOut = async () => {
    const sure = await ask({ title: "Sign out?", body: "You will need your password to come back in.", confirmLabel: "Sign out", cancelLabel: "Stay", danger: false, emphasis: "cancel" });
    if (!sure) return;
    await api.logout().catch(() => {});
    // The layout drawn from the last session is this account's: not shown to whoever opens this browser next.
    forgetLastSession();
    // And what the tab held of them in memory, here and now: the page is not reloaded on the way to the sign-in form.
    forgetPerson(queryClient);
    queryClient.clear();
    void navigate({ to: "/login" });
  };

  return { signOut, dialog };
}
