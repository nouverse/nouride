/**
 * `@nouride/session-hook`: a coding app's sessions saved automatically, from a computer without Nouride. Here is what the
 * daemon needs of it: which apps, the script that sets one up, and what the program in it sends (`program/`).
 */

export { HOOK_APPS, type HookApp, isSent, OVER, type SessionSent } from "./apps.ts";
export { shortened } from "./program/shorten.ts";
export { installScript } from "./script.ts";
