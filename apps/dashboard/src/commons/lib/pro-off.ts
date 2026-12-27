/**
 * Pro is off on this Nouride: its license is on another machine now, or was refunded. The daemon says so with who is
 * signed in (`Principal.proOff`), and only the one admin who still comes in is told. The same sentences wherever it is
 * said, so the line above a page, the License page and Users never tell it three ways.
 */

import type { ProOff } from "@nouride/wire";

/** What happened to the license, and what that did here. */
export const PRO_OFF_SAID: Readonly<Record<ProOff, string>> = {
  moved: "This license is on another machine now, so Pro is off here",
  refunded: "This license was refunded, so Pro is off here",
};

/** What it means for the accounts: the first thing whoever shares this Nouride with others asks. */
export const PRO_OFF_ACCOUNTS = "Only your admin account can sign in. The other accounts and their chats are kept, and come back with a license.";

/** What anybody else reads where they sign in. The daemon says the same itself, except where it can only send a code back. */
export const PRO_OFF_KEPT_OUT = "Pro is off on this Nouride, so only its admin can sign in. Ask them about it.";
