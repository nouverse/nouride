/**
 * "Notify me when one ends": the browser's own notification for a mission that ends or needs the reader while the
 * dashboard's tab is behind another (`use-mission-notices.ts`). Asked of the browser only when this is pressed, never
 * on load. Once allowed it says so; refused, or in a browser with none, it says that and how to change it, rather than
 * vanishing: a choice is offered with what it lacks.
 */

import { useState } from "react";
import { Bell, BellOff } from "lucide-react";

type Permission = NotificationPermission | "none";

const read = (): Permission => (typeof Notification === "undefined" ? "none" : Notification.permission);

export function NotifyButton() {
  const [permission, setPermission] = useState<Permission>(read);
  if (permission === "granted") {
    return (
      <span data-notify="on" className="inline-flex items-center gap-1.5 rounded-full border border-base-content/10 px-3 py-1.5 text-sm text-base-content/70">
        <Bell size={14} aria-hidden="true" /> Notices on
      </span>
    );
  }
  if (permission !== "default") {
    const why = permission === "none" ? "This browser shows no notifications." : "Notifications are blocked for this site: allow them in the browser's site settings.";
    return (
      <span data-notify={permission} title={why} className="inline-flex items-center gap-1.5 rounded-full border border-base-content/10 px-3 py-1.5 text-sm text-base-content/65">
        <BellOff size={14} aria-hidden="true" /> {permission === "none" ? "No notices in this browser" : "Notices blocked"}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-notify="ask"
      className="btn btn-sm rounded-full border border-base-content/10 bg-base-100 font-medium"
      onClick={() => void Notification.requestPermission().then((answer) => setPermission(answer))}
    >
      <Bell size={14} aria-hidden="true" /> Notify me when one ends
    </button>
  );
}
