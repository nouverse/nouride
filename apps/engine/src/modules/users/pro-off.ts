/**
 * Who comes in while Pro is off on this machine: one admin, and nobody else.
 *
 * One license is Pro on one machine. Once Nouverse says that this one's was moved to another or refunded, the accounts
 * that Pro adds stop coming in, at their next request and with no restart. Nothing of theirs is taken away: the
 * accounts, their chats and the sessions they hold are kept, and are good again the moment a license is here.
 *
 * Asked in one place, `UserStore.comesIn`, by everything that lets an account in: a session that is open, a sign-in by
 * password, through a provider or with a device's token, the gateway's page, a stream left open. Who may write to an
 * agent in a chat app is no account's matter, and what runs by itself goes on.
 */

import type { ProOff } from "@nouride/wire";

/** What this daemon knows of it: why Pro is off, or null while it is on, and what a sign-in is taken by now. */
export interface ProHere {
  off(): ProOff | null;
  signIn(): { password: boolean; provider: boolean };
}

/**
 * The admin who goes on coming in: the one made first, of those who can sign in as this install is set. Passwords can
 * be turned off for a provider, which knows an account by its e-mail; the first admin may have been made before that,
 * under a name of another kind, and one who cannot sign in would leave the machine with nobody.
 */
export function whoStays<A extends { username: string; hasPassword: boolean }>(admins: readonly A[], by: ReturnType<ProHere["signIn"]>): A | null {
  return admins.find((admin) => (by.password && admin.hasPassword) || (by.provider && admin.username.includes("@"))) ?? admins[0] ?? null;
}

/** What an account that is kept out reads, once it has proved whose it is. The license page says the rest, to the admin. */
export const PRO_IS_OFF = {
  error: "Pro is off on this Nouride, so its dashboard takes one admin account",
  plain: "Pro is off on this Nouride, so only its admin can sign in. Ask them about it.",
} as const;
