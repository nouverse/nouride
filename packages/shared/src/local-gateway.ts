/**
 * The dashboard's connection: platform `web`, instance `dashboard`. Until 0.6 it was `local:dev` —
 * the platform named after how it is wired rather than what it is, and "dev" in the id of every
 * conversation somebody had from the browser on a live box. 0.6 moved what was recorded under the
 * old names, and 0.7.x rewrote the settings that said them; 0.8.0 refuses a `[[people]]` id that still does
 * (`people/match.ts`).
 */
export const LOCAL_GATEWAY_ID = "web:dashboard";

/**
 * The connection of the apps a person connected (Claude Code, ChatGPT, an editor), which reach their agents over MCP.
 *
 * Of its own rather than the dashboard's: there a sender is held to no limit and may turn the asking off, both theirs
 * at a page they signed in to. Here the words are an app's, sent for its person: never a slash command, never an
 * admin's, and what needs a yes is asked of the person where they read.
 *
 * A sender here is written whole, as People writes them (`telegram:814…`, `web:<account id>`): an app's person need not
 * hold an account on the dashboard, and an id alone does not say which platform it is from.
 */
export const APP_GATEWAY_ID = "web:app";

/** What a connected app's key begins with: by it a program tells one from the daemon's own token. */
export const APP_KEY = "nmcp_";

/** What renews the short keys of an app that signs in by itself. It opens nothing by itself. */
export const APP_RENEWS = "nmcr_";

/** The key a connected app's sessions are saved by, from the computer they are on. It opens nothing else. */
export const SESSION_KEY = "nmcs_";

/** Where a program that hears how its call goes finds the steps themselves, in what it is told (MCP's `_meta`). */
export const STEPS_HEARD = "com.nouride/steps";

/** Whether this conversation is one an app holds with an agent. The one test every caller makes. */
export function isAppChat(at: { gatewayId: string }): boolean {
  return at.gatewayId === APP_GATEWAY_ID;
}
