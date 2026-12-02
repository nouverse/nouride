/**
 * Where the side menu folds to its icons by itself, from a laptop's width up: the pages that need the width its names
 * take. Chats, for the list beside the conversation, and an automation being made or changed, for its canvas. The list
 * of automations is not one: it is a list as every other page's.
 *
 * Each place keeps its own choice in this browser. The menu expanded beside Chats says nothing of what a person wants
 * beside a canvas, and with one choice for both, a browser that had opened it on Chats never saw it fold on the other.
 */

import { onChats } from "@/commons/lib/chat-place";

/** The key each place's choice is kept under. Chats' is the one it had while it was the only place. */
const MENU_OPEN_KEYS = { chats: "nouride-chat-menu-open", automation: "nouride-automation-menu-open" } as const;

/** The key under which this page keeps the menu expanded, or null where the menu never folds. */
export function menuOpenKey(pathname: string): string | null {
  if (onChats(pathname)) return MENU_OPEN_KEYS.chats;
  // An automation's own address, `new` among them: one step under Automations, with nothing after it.
  return /^\/automations\/[^/]+\/?$/.test(pathname) ? MENU_OPEN_KEYS.automation : null;
}
