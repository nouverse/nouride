/**
 * A page left with something typed into it and not saved asks first, whatever leaves it: a link, the browser's Back, a
 * closed tab. For an editor that is part of its page; an artifact's asks for its pane too (`use-leave-asks.ts`).
 */

import { useBlocker } from "@tanstack/react-router";
import type { useConfirm } from "@/commons/components/ui/confirm";

/** `ask`: the page's own, whose `dialog` it draws. */
export function useAsksOnLeaving(unsaved: boolean, ask: ReturnType<typeof useConfirm>["ask"]): void {
  useBlocker({
    shouldBlockFn: async ({ current, next }) =>
      current.pathname !== next.pathname && !(await ask({ title: "Discard your changes?", body: "What you typed has not been saved.", confirmLabel: "Discard" })),
    disabled: !unsaved,
    enableBeforeUnload: unsaved,
  });
}
