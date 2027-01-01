/**
 * Signing out, asked first — from the sidebar and from My Account alike.
 *
 * The sidebar's Sign Out sits beside the theme toggle, one misclick away, and ended the session at
 * once. One hook for both buttons, so they ask the same question and do the same thing.
 */

import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import { forgetChats } from "@/commons/lib/device-copy";
import { forgetLastSession } from "@/commons/lib/last-session";
import { forgetPerson } from "@/commons/lib/forget-person";
import { useConfirm } from "@/commons/components/ui/confirm";
import { useToast } from "@/commons/components/ui/toast";

export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const { ask, dialog } = useConfirm();

  const signOut = async () => {
    const sure = await ask({ title: "Sign out?", body: "You will need your password to come back in.", confirmLabel: "Sign out", cancelLabel: "Stay", danger: false, emphasis: "cancel" });
    if (!sure) return;
    try {
      await api.logout();
    } catch (err) {
      // The session still stands where the daemon never heard this: leaving for the sign-in form would be undone by
      // the cookie, and whoever opens this browser next would be signed in. A 401 is a session already over.
      if (!(err instanceof ApiError && err.status === 401)) return void toast.error("Could not sign you out", err);
    }
    // The layout drawn from the last session is this account's: not shown to whoever opens this browser next.
    forgetLastSession();
    // Nor what this browser kept of their chats, gone before the page moves on.
    await forgetChats();
    // And what the tab held of them in memory, here and now: the page is not reloaded on the way to the sign-in form.
    forgetPerson(queryClient);
    queryClient.clear();
    void navigate({ to: "/login" });
  };

  return { signOut, dialog };
}
