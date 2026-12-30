import { isAdmin, useMe } from "@/commons/lib/session";

/** Under a setting an operator sees and only an admin may save: said, rather than refused after they typed. */
export function AdminsOnlyNote() {
  const me = useMe();
  if (!me.data || isAdmin(me.data)) return null;
  return <p className="text-base-content/65 text-xs mt-1.5">Admins only: this is set for every agent.</p>;
}
