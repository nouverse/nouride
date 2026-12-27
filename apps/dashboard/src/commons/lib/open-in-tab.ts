/**
 * A tab for a page whose address is only known after the daemon was asked. A browser lets a click open a tab and
 * nothing later, so it is opened empty in the click itself and sent on once the address is there.
 */

import { inHomeApp } from "./home-app";

export interface TabAhead {
  /** Send it to its page. False where there is none, and the page is then a link for the person to press. */
  go(url: string): boolean;
  /** There is no page to send it to after all. */
  close(): void;
}

/** Called in the click, before anything is waited for. Nouride Home's window has no tabs, and opens what is pressed there itself. */
export function openTabAhead(): TabAhead {
  const tab = inHomeApp() ? null : window.open("", "_blank");
  return {
    go(url) {
      if (!tab || tab.closed) return false;
      // The page it goes to must not reach back into this one.
      tab.opener = null;
      tab.location.href = url;
      return true;
    },
    close: () => tab?.close(),
  };
}
