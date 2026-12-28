/**
 * Dashboard accounts. Every route here is admin-only: minting an account is minting a role.
 */

import type { PersonRecord, ProOff, User } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import { accountIdentity } from "@/modules/config/settings/identities.ts";
import { personByHandle } from "@/modules/config/settings/people.ts";
import { userPolicy } from "@/modules/users/multi-user.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { NOT_RUNNING } from "../plain.ts";

export function registerUserRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/users", (c) => {
    if (!deps.users) return c.json({ users: [], multiUser: false } satisfies { users: User[]; multiUser?: boolean; proOff?: ProOff });
    const proOff = deps.users.proOff();
    return c.json({ users: deps.users.list(), multiUser: userPolicy(proOff).multiUser, ...(proOff ? { proOff } : {}) } satisfies { users: User[]; multiUser?: boolean; proOff?: ProOff });
  });

  control.post("/users", async (c) => {
    if (!deps.users) return c.json({ error: "accounts are not enabled on this daemon", plain: NOT_RUNNING }, 501);
    const principal = c.get("principal");
    // Minting an account is minting a role, and minting a role includes minting an admin. Operators run
    // the daemon; they do not decide who else may.
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    /**
     * Who the account is: someone already in People (`person`, a key), or — given no one — a new person named after
     * it. Checked before anything is made, so a person who is not there leaves no account behind.
     */
    const person = typeof body.person === "string" && body.person.trim() ? body.person.trim() : null;
    if (person && !personByHandle(deps.ctx.config.people, person)) {
      return c.json({ error: `no person "${person}"`, plain: "That person is not in People any more. Pick again." }, 400);
    }

    /**
     * Whether a second account may exist, and holding which role, is not decided here.
     *
     * `internals/pro/packages/multi-user` decides it; a Basic build has no such plugin and its policy
     * refuses. Keeping the rule out of this file is the point — the route's job is to
     * read a request, ask, and carry the answer back. The bootstrap admin is created by
     * `ensureInitialAdmin` at boot and never arrives here, so every request this sees is
     * one the policy is entitled to refuse.
     */
    const proOff = deps.users.proOff();
    const admission = userPolicy(proOff).admitAccountCreation({
      existingAccounts: deps.users.count(),
      requestedRole: body.role,
    });
    if (!admission.ok) {
      const refused = proOff ? "Pro is off on this Nouride, so no account can be added until it has a license." : "This server does not take more accounts, or one with that role.";
      return c.json({ error: admission.reason, plain: admission.status === 403 ? refused : "No account was added. Check what you entered, and try again." }, admission.status);
    }

    const role = admission.role;
    try {
      /**
       * An omitted password means an account with none — provider sign-in only.
       *
       * Deliberately distinct from an empty string: `""` was what this sent
       * before, and the store rejected it as too short. Now the two say
       * different things, so "add somebody by email" is expressible without a
       * password nobody will ever use and everybody has to keep secret.
       */
      const password = typeof body.password === "string" && body.password.length > 0
        ? body.password
        : undefined;

      const user = await deps.users.create({
        username: typeof body.username === "string" ? body.username : "",
        ...(password ? { password } : {}),
        role,
        createdBy: principal.actor,
        mustChangePassword: body.must_change_password === true,
      });
      // The account is made either way: a person that could not be written is said, and linked on People after.
      const linked = await deps.settings?.linkAccount({ account: user, ...(person ? { person } : {}), actor: principal.actor });
      if (linked && !linked.ok) return c.json({ user, warning: `the account is made, but not linked to a person: ${linked.error}` } satisfies { user: User; person?: PersonRecord; warning?: string });
      return c.json({ user, ...(linked?.ok ? { person: linked.person } : {}) } satisfies { user: User; person?: PersonRecord; warning?: string });
    } catch (err) {
      return c.json({ error: String(err instanceof Error ? err.message : err), plain: "No account was added. Check the name and the password, and try again." }, 400);
    }
  });

  control.post("/users/:id/role", async (c) => {
    if (!deps.users) return c.json({ error: "accounts are not enabled on this daemon", plain: NOT_RUNNING }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;

    // Ordered before the policy call because "no such user" is about this request, and
    // the policy needs the role it holds to answer at all.
    const id = c.req.param("id");
    const target = deps.users.byId(id);
    if (!target) return c.json({ error: "no such user" }, 404);

    /**
     * Same seam as `POST /users`: whether a role may move — including the rule that the
     * last administrator may not be demoted, because promoting one back requires an
     * administrator — belongs to `internals/pro/packages/multi-user`. A Basic build refuses the whole
     * route, and it refuses it from there rather than from a condition written here.
     */
    const proOff = deps.users.proOff();
    const admission = userPolicy(proOff).admitRoleChange({
      currentRole: target.role,
      requestedRole: body.role,
      adminCount: deps.users.adminCount(),
    });
    if (!admission.ok) {
      const refused = proOff ? "Pro is off on this Nouride, so no role can be changed until it has a license." : "This server does not allow that role change.";
      return c.json({ error: admission.reason, plain: admission.status === 403 ? refused : "The role was not changed. Check what you picked, and try again." }, admission.status);
    }

    deps.users.setRole(id, admission.role, principal.actor);
    return c.json({ ok: true } satisfies { ok: true });
  });

  control.delete("/users/:id", async (c) => {
    if (!deps.users) return c.json({ error: "accounts are not enabled on this daemon", plain: NOT_RUNNING }, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);

    const id = c.req.param("id");
    // The apps that act by it go with it, whatever else their person has here: read before it is gone.
    const theirs = deps.mcpTokens?.list().filter((app) => app.account === accountIdentity(id)) ?? [];
    const result = deps.users.delete(id, principal.actor, principal.user?.id);
    if (!result.ok) {
      const plain =
        result.why === "own"
          ? "You cannot remove your own account. Ask another admin to do it."
          : result.why === "last-admin"
            ? "This is the only admin. Make another account an admin first."
            : "That account is not there any more. Reload the page.";
      return c.json({ error: result.reason, plain }, 400);
    }
    for (const app of theirs) {
      if (deps.mcpTokens!.revoke(app.id, Date.now())) deps.audit?.record({ action: "mcp_token_revoked", actor: principal.actor, details: { id: app.id, person: app.person, why: "their account was removed" } });
    }
    // The account's `web:<id>` off the person it was linked to: it named an account that no longer exists.
    const unlinked = await deps.settings?.unlinkIdentity({ identity: accountIdentity(id), actor: principal.actor });
    if (unlinked && !unlinked.ok) return c.json({ ok: true, warning: `the account is deleted, but its link to a person stays: ${unlinked.error}` } satisfies { ok: true; warning?: string });
    return c.json({ ok: true } satisfies { ok: true; warning?: string });
  });
}
