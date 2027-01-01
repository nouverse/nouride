/**
 * Leaving an artifact's page with changes not saved asks first: the pane closed, the artifact's next page opened in it,
 * or the page left, each of them a change of address. It also holds back a new build's reload (`useUnsaved`).
 */

import type { RefObject } from "react";
import { useBlocker } from "@tanstack/react-router";
import { useConfirm } from "@/commons/components/ui/confirm";
import { useUnsaved } from "@/commons/lib/unsaved";

/** `holds`: told whether this page holds any, for what draws it. */
export function useLeaveAsks(unsaved: boolean, holds: RefObject<boolean>) {
  const { ask, dialog } = useConfirm();
  useUnsaved(unsaved);
  holds.current = unsaved;
  useBlocker({
    // The artifact's page stays open where neither the address's page nor what its pane holds changes.
    shouldBlockFn: async ({ current, next }) =>
      (current.pathname !== next.pathname || (current.search as { pane?: string }).pane !== (next.search as { pane?: string }).pane) &&
      !(await ask({ title: "Discard your changes?", body: "What you changed has not been saved.", confirmLabel: "Discard" })),
    disabled: !unsaved,
    enableBeforeUnload: unsaved,
  });
  return dialog;
}
