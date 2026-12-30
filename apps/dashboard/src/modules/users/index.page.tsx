/**
 * Dashboard accounts management.
 * Remade with Apple HIG: clean table layout, role capsules,
 * modal creation form, and role definitions card.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { cn } from "@/commons/lib/utils";
import { FOLD } from "@/commons/components/ui/fold-table";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Info, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { api } from "@/commons/lib/api";
import { Card, EmptyState, ErrorNote, Field, PageHeader } from "@/commons/components/ui/ui";
import { ListCard } from "@/commons/components/ui/ListCard";
import { useConfirm } from "@/commons/components/ui/confirm";
import { PersonPicker } from "@/commons/components/people/PersonPicker";
import type { PersonRecord, ProOff } from "@nouride/wire";
import { SignInMethods } from "./components/SignInMethods";
import { DeviceTokens } from "./components/DeviceTokens";
import { PRO_OFF_ACCOUNTS } from "@/commons/lib/pro-off";
import { useMe } from "@/commons/lib/session";
import { PasswordInput } from "@/commons/components/ui/PasswordInput";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { useToast } from "@/commons/components/ui/toast";

/** The person an account is linked to: `web:<id>`. */
function personOfAccount(people: PersonRecord[], userId: string): PersonRecord | undefined {
  return people.find((person) => (person.ids ?? []).includes(`web:${userId}`));
}

const ROLES = [
  { id: "admin", label: "Admin", blurb: "Can do everything, including accounts, AI providers, Nouride's own settings, and reading everyone's chats." },
  { id: "operator", label: "Operator", blurb: "Runs the day to day: agents, their files, and approvals. Reads only their own chats. Cannot change accounts." },
  { id: "viewer", label: "Viewer", blurb: "Can look at the agents and their settings, and read their own chats. Changes nothing." },
];

/**
 * Why there is one account here. Community has one, and says what more takes. A Pro that is off had others, and what
 * became of them comes first; the line above the page has said why, and has the way to a license. Drawn once the
 * accounts are known: until then a Pro looks like a Community.
 */
function OneAccount({ proOff }: { proOff: ProOff | undefined }) {
  if (proOff) {
    return (
      <div className="alert alert-warning bg-warning/10 border border-warning/20 rounded-2xl p-4 flex items-start gap-3 shadow-xs">
        <Info size={18} className="shrink-0 mt-0.5 text-warning" aria-hidden="true" />
        <p className="text-sm text-base-content/80 leading-relaxed">{PRO_OFF_ACCOUNTS}</p>
      </div>
    );
  }
  return (
    <div className="alert alert-info bg-info/10 text-info border border-info/20 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
      <div className="flex items-start sm:items-center gap-3">
        <Info size={18} className="shrink-0 mt-0.5 sm:mt-0 text-info" />
        <p className="text-sm text-base-content/80 leading-relaxed">
          More than one account, each with a role of its own, comes with <span className="font-semibold text-base-content">Pro</span>.
        </p>
      </div>
      <Link to="/license" className="btn btn-ghost btn-xs text-primary hover:bg-primary/10 gap-1.5 font-medium shrink-0 self-end sm:self-auto">
        See what Pro adds
      </Link>
    </div>
  );
}

export default function UsersPage() {
  const me = useMe();
  const users = useQuery({ queryKey: ["users"], queryFn: api.users });
  const people = useQuery({ queryKey: ["people"], queryFn: api.people });
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const link = useMutation({
    mutationFn: ({ user, target }: { user: string; target: Parameters<typeof api.linkUser>[1] }) => api.linkUser(user, target),
    onSuccess: async () => {
      setLinking(null);
      await queryClient.invalidateQueries({ queryKey: ["people"] });
    },
  });

  // People too: a new account is someone in People, and a deleted one is no longer theirs.
  const invalidate = () => Promise.all([queryClient.invalidateQueries({ queryKey: ["users"] }), queryClient.invalidateQueries({ queryKey: ["people"] })]);
  const remove = useMutation({ mutationFn: (id: string) => api.deleteUser(id), onSuccess: invalidate });
  const setRole = useMutation({
    mutationFn: (input: { id: string; role: string }) => api.setUserRole(input.id, input.role),
    onSuccess: invalidate,
  });

  const currentUser = me.data?.user?.id ?? "";
  const list = users.data?.users ?? [];
  const multiUser = Boolean(users.data?.multiUser);
  const { ask, dialog } = useConfirm();

  return (
    <div className="space-y-6 *:animate-fade">
      {dialog}
      <PageHeader
        title="User Accounts"
        description={
          multiUser
            ? "Manage authenticated dashboard users and assign granular permission roles."
            : "Manage authenticated dashboard user accounts."
        }
        actions={
          multiUser ? (
            <button
              type="button"
              className="btn btn-primary btn-sm rounded-xl gap-2 shadow-xs active:scale-95 transition-all"
              onClick={() => setAdding(true)}
            >
              <Plus size={16} /> Add User
            </button>
          ) : null
        }
      />

      {users.data && !multiUser && <OneAccount proOff={users.data.proOff} />}

      <SignInMethods />
      <DeviceTokens />

      {multiUser && adding && (
        <NewUserForm
          people={people.data?.people ?? []}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            void invalidate();
          }}
        />
      )}

      {/* What the roles mean, before the list that assigns them. */}
      {multiUser && (
        <Card title="Role Permissions Summary" description="Overview of access boundaries across roles.">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-sm">
            {ROLES.map((role) => (
              <div key={role.id} className="p-3.5 rounded-xl bg-base-200/40 border border-base-content/[0.06] space-y-1">
                <dt className="font-bold text-base-content">{role.label}</dt>
                <dd className="text-base-content/65 leading-relaxed text-xs">{role.blurb}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}

      <ListCard title="Accounts">
        {users.isPending ? (
          <ListLoading />
        ) : !users.data ? <ErrorNote error={users.error} /> : list.length === 0 ? (
          <EmptyState pose="ready" title="No user accounts registered" />
        ) : (
          <div className="overflow-x-auto -mx-4 -my-2 sm:-mx-6">
            {/* A card per account on a phone, the table from `sm` up, as People draws its rows. */}
            <table className={cn(FOLD.table, "table-sm")}>
              <thead className={cn("bg-base-100 sticky top-0 z-10", FOLD.head)}>
                <tr className="border-b border-base-content/[0.08] text-base-content/65 text-[11px] uppercase tracking-wider font-mono">
                  <th className="pl-6">Account</th>
                  {multiUser && <th>Role</th>}
                  <th title="The person this account is linked to">Person</th>
                  <th>Last Signed In</th>
                  <th className="text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className={cn("divide-y divide-base-content/[0.06]", FOLD.body)}>
                {list.map((user) => (
                  <tr key={user.id} className={cn("hover:bg-base-200/40 transition-colors", FOLD.row)}>
                    <td className={cn("sm:py-3 sm:pl-6 sm:pr-3", FOLD.whole)}>
                      <div className="flex items-center gap-3">
                        <span className="bg-primary/10 text-primary border border-primary/20 grid size-8 place-items-center rounded-xl text-xs font-bold shadow-xs">
                          {(user.displayName || user.username).slice(0, 1).toUpperCase()}
                        </span>
                        <div className="leading-tight">
                          <p className="font-semibold text-sm text-base-content flex items-center gap-1.5">
                            {user.displayName || user.username}
                            {user.id === currentUser && (
                              <span className="badge badge-xs badge-primary font-semibold font-mono">you</span>
                            )}
                          </p>
                          {user.displayName && (
                            <p className="text-base-content/65 font-mono text-xs">{user.username}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    {multiUser && (
                      <td className={cn("sm:px-3 sm:py-3", FOLD.whole)}>
                        <select
                          className="select select-xs rounded-lg text-xs max-sm:select-sm"
                          value={user.role}
                          disabled={user.id === currentUser || setRole.isPending}
                          onChange={(e) => setRole.mutate({ id: user.id, role: e.target.value })}
                        >
                          {ROLES.map((role) => (
                            <option key={role.id} value={role.id}>
                              {role.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                    <td className={cn("text-xs sm:px-3 sm:py-3", FOLD.whole)}>
                      {(() => {
                        const person = personOfAccount(people.data?.people ?? [], user.id);
                        return (
                          <div className="space-y-1">
                            <button type="button" className="btn btn-ghost btn-xs rounded-lg font-normal" onClick={() => setLinking(linking === user.id ? null : user.id)}>
                              {person ? person.name : <span className="text-base-content/65">Link…</span>}
                            </button>
                            {linking === user.id ? (
                              <PersonPicker
                                label={person ? "Change" : "Link"}
                                busy={link.isPending}
                                suggestedName={person ? "" : user.displayName || user.username}
                                onPick={(target) => link.mutate({ user: user.id, target })}
                              />
                            ) : null}
                            {linking === user.id && link.error ? <ErrorNote error={link.error} /> : null}
                          </div>
                        );
                      })()}
                    </td>
                    <td className={cn("text-base-content/65 text-xs font-mono sm:px-3 sm:py-3", FOLD.whole)}>
                      <span className={cn("font-sans", FOLD.label)}>Last signed in </span>
                      {user.lastLoginAt
                        ? new Date(user.lastLoginAt).toLocaleString()
                        : user.mustChangePassword
                          ? "Bootstrap Credentials (Pending Change)"
                          : "Never"}
                    </td>
                    <td className={cn("sm:py-3 sm:pr-6 sm:pl-3 sm:text-right", FOLD.whole)}>
                      {/*
                        Absent on your own row rather than present and disabled, matching the pool
                        list: a greyed-out destructive button invites a click and then explains
                        itself, and here it looked live enough to be reported as a bug.

                        The daemon refuses it either way — `UserStore.delete` compares the caller's
                        id — so this is about not offering an action that cannot happen, not about
                        being the thing that stops it.
                      */}
                      {user.id === currentUser ? (
                        <span aria-hidden="true" className="text-xs opacity-30" title="You cannot delete your own account">
                          {"—"}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10"
                          disabled={remove.isPending}
                          title="Delete user"
                          aria-label={`Delete user ${user.username}`}
                          onClick={async () => {
                            const yes = await ask({
                              title: `Delete user ${user.username}?`,
                              body: "They can no longer sign in to the dashboard, their sessions end and their connected apps are disconnected. The person they are linked to in People stays.",
                              confirmLabel: "Delete",
                            });
                            if (yes) remove.mutate(user.id);
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ErrorNote error={remove.error ?? setRole.error} />
      </ListCard>

    </div>
  );
}

function NewUserForm({ onClose, onSaved, people }: { onClose: () => void; onSaved: () => void; people: PersonRecord[] }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("operator");
  /** Who the account is: someone in People with no account yet, or — left empty — someone new, named after it. */
  const [person, setPerson] = useState("");
  const toast = useToast();
  const unlinked = people.filter((one) => !(one.ids ?? []).some((id) => id.startsWith("web:")));

  // The same query the gate and the login page run, so this costs no request.
  const setup = useQuery({ queryKey: ["setup"], queryFn: api.setupState, staleTime: 2_000 });
  const external = setup.data?.oauth;
  const passwordLogin = setup.data?.passwordLogin !== false;

  /**
   * With a provider configured, an account needs no password.
   *
   * The identity is matched to an existing account by email and never creates
   * one — so adding somebody IS the act that grants them access, and inventing
   * a password they will never type is a secret somebody has to deliver and
   * store for nothing.
   *
   * Defaults to off when a provider exists: that is the common case on a
   * managed instance. Forced off, with no choice offered, when password sign-in
   * is disabled entirely — a password there could not be used by anyone.
   */
  const [withPassword, setWithPassword] = useState(false);
  const usePassword = passwordLogin && (withPassword || !external?.available);

  const create = useShownMutation({
    mutationFn: () =>
      api.createUser({ username, role, ...(usePassword ? { password } : {}), ...(person ? { person } : {}) }),
    onSuccess: (made) => {
      if (made.warning) toast.error("The account is made, but not linked to a person", "Pick who they are in the account's row.");
      onSaved();
    },
  });

  return (
    <Card title="Create User Account" className="border-primary/30 shadow-lg">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field
            label={external?.available ? "Email" : "Username"}
            hint={
              external?.available
                ? `Use the email on their ${external.label} account. Sign-in is matched by email.`
                : "Letters, digits, dot, dash, underscore."
            }
          >
            <input
              className="input w-full rounded-xl text-sm"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </Field>
          {usePassword ? (
            <Field label="Initial Password" hint="User can change password after initial sign-in.">
              <PasswordInput
                className="input w-full rounded-xl text-sm"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
          ) : (
            <Field
              label="Password"
              hint={
                passwordLogin
                  ? `Not needed. They sign in with ${external?.label ?? "the provider"}.`
                  : "Signing in with a password is off on this server."
              }
            >
              <div className="flex h-12 items-center gap-2 text-xs text-base-content/65">
                <ShieldCheck size={14} className="shrink-0" />
                <span>{external?.label ?? "Provider"} only</span>
              </div>
            </Field>
          )}
          <Field label="Role">
            <select
              className="select w-full rounded-xl text-sm"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              {ROLES.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Who is this?" hint="Their chats are theirs: the agents know them by this person, here and on every other app.">
          <select className="select w-full rounded-xl text-sm sm:max-w-sm" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Someone new, named after the account</option>
            {unlinked.map((one) => (
              <option key={one.key} value={one.key}>
                {one.name}
              </option>
            ))}
          </select>
        </Field>

        {external?.available && passwordLogin && (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-base-content/70">
            <input
              type="checkbox"
              className="checkbox checkbox-xs"
              checked={withPassword}
              onChange={(e) => setWithPassword(e.target.checked)}
            />
            <span>Also give them a password (they can sign in without one)</span>
          </label>
        )}

        <p className="text-base-content/65 text-xs italic">
          {ROLES.find((entry) => entry.id === role)?.blurb}
        </p>
        <ErrorNote error={create.error} />

        <div className="flex items-center gap-2 pt-1">
          <button
            type="submit"
            className="btn btn-primary btn-sm rounded-xl shadow-xs active:scale-95 transition-all"
            disabled={create.isPending}
          >
            {create.isPending ? <span className="loading loading-spinner loading-xs" /> : null}
            Create Account
          </button>
          <button type="button" className="btn btn-ghost btn-sm rounded-xl" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Card>
  );
}
