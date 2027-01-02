/**
 * Who was signed in here last, and that the install was set up, kept in this browser so the layout can be drawn at once
 * while `/auth/me` and `/setup` answer (`useGate` in `session.ts`).
 *
 * Far from its Nouride, the dashboard showed only the cat until both answered: a round trip and the connection's own
 * setup before any of the page, 3 s at a 1000 ms round trip even with the shell kept by the service worker. Drawn from
 * this, the sidebar, the header and the page's own loading state are on screen with the shell, and those two answers
 * then decide as they always did: a 401 sends the page to the sign-in form, a setup no longer finished to the wizard.
 *
 * Only what drawing the layout needs: the account's name, display name and role, the session's kind, and the setup's
 * state, which the sign-in page reads unauthenticated anyway. Never a token or a cookie: the session itself stays the
 * cookie's, and only `/auth/me` says whether it still holds. Kept only for a finished install and an account with
 * nothing left to do first; anything else, a 401, and signing out take it away. A browser whose session ended
 * elsewhere draws the frame, and on Chats what it keeps of them (`device-copy.ts`), until the daemon says so: for one
 * round trip, or for as long as it cannot be reached. Everything else is asked of the daemon, which refuses it.
 */

import type { Principal, SetupState, User } from "@nouride/wire";

const KEY = "nouride:last-session";

export interface LastSession {
  principal: Principal;
  setup: SetupState;
}

/** What is stored: a principal cut down to names and roles. */
interface Stored {
  kind: Principal["kind"];
  role: Principal["role"];
  actor: string;
  device?: boolean;
  user: Pick<User, "id" | "username" | "displayName" | "role"> | null;
  setup: SetupState;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Which account a session is on, by what stays when it is renamed; the control token, which has none, by its own name. */
export const accountIn = (principal: Principal): string => principal.user?.id ?? principal.actor;
/**
 * Who reads, as far as what they may see goes: what was read for one is nothing for another. An admin opens everybody's
 * chats, so an account that is one no more keeps nothing of what it read while it was.
 */
export const readerIn = (principal: Principal): string => `${accountIn(principal)} ${principal.role}`;

function local(): Store | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Whether a principal and a setup state are the kind worth drawing a layout from at the next opening. */
function keepable(principal: Principal | null, setup: SetupState | null): boolean {
  return !!principal && !!setup?.complete && principal.user?.mustChangePassword !== true;
}

/** Keeps the session, or takes the kept one away when it is not `keepable`. A browser that refuses storage keeps nothing. */
export function keepLastSession(principal: Principal | null, setup: SetupState | null, store: Store | undefined = local()): void {
  try {
    if (!principal || !setup || !keepable(principal, setup)) {
      store?.removeItem(KEY);
      return;
    }
    const { kind, role, actor, device, user } = principal;
    const stored: Stored = {
      kind,
      role,
      actor,
      ...(device === undefined ? {} : { device }),
      user: user ? { id: user.id, username: user.username, displayName: user.displayName, role: user.role } : null,
      setup,
    };
    store?.setItem(KEY, JSON.stringify(stored));
  } catch {
    // Full or refused: the next opening shows the cat until the daemon answers, as before.
  }
}

export function forgetLastSession(store: Store | undefined = local()): void {
  try {
    store?.removeItem(KEY);
  } catch {
    // Refused: nothing was kept either.
  }
}

/**
 * The session kept here, or null. The user's dates are not kept and read as 0: nothing draws them before `/auth/me`
 * answers with the real ones.
 */
export function lastSession(store: Store | undefined = local()): LastSession | null {
  let stored: Stored;
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return null;
    stored = JSON.parse(raw) as Stored;
  } catch {
    return null;
  }
  if (!stored?.setup?.complete || typeof stored.role !== "string" || typeof stored.kind !== "string") return null;
  const user: User | null = stored.user
    ? { ...stored.user, createdAt: 0, updatedAt: 0, lastLoginAt: null, mustChangePassword: false }
    : null;
  const principal: Principal = { kind: stored.kind, role: stored.role, actor: stored.actor, user, ...(stored.device === undefined ? {} : { device: stored.device }) };
  return { principal, setup: stored.setup };
}
