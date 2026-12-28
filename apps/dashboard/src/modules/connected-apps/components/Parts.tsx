/** What the pages of connected apps share: the three steps, an app's two letters, and what stands in a page's place. */

import type { ReactNode } from "react";
import { EmptyState } from "@/commons/components/ui/ui";
import { cn } from "@/commons/lib/utils";

const STEPS = ["App", "Access", "Set up"] as const;

/** Where the person is in connecting one: 1, 2 or 3. */
export function Steps({ at }: { at: 1 | 2 | 3 }) {
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Steps">
      {STEPS.map((name, index) => {
        const step = index + 1;
        return (
          <li
            key={name}
            {...(step === at ? { "aria-current": "step" as const } : {})}
            className={cn(
              "border-t-4 pt-2 text-sm font-semibold",
              step < at ? "border-success/60 text-base-content" : step === at ? "border-secondary text-secondary" : "border-base-content/10 text-base-content/65",
            )}
          >
            {step}. {name}
          </li>
        );
      })}
    </ol>
  );
}

/** An app's letters, on the tint of what is a person's own; `faded` for one that is not let in now. */
export function Mark({ children, className, faded = false }: { children: string; className?: string; faded?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("grid size-11 shrink-0 place-items-center rounded-xl bg-secondary/10 text-[15px] font-bold text-secondary", faded && "opacity-60 grayscale", className)}>
      {children}
    </span>
  );
}

/** For whoever is signed in and is no admin, in place of each of these pages. */
export const AdminsOnly = () => <EmptyState pose="security" title="Admins only" description="A connected app reaches what is kept about a person, so only an admin can let one in." />;

/** In place of a step, on a daemon from before these pages: it takes none of what they send, and is on its way out. */
export const AfterRestart = () => <EmptyState pose="update" title="Nouride is finishing an update" description="It restarts by itself once nothing is running. You can connect an app, or change one, after that." />;

/** The foot of a step: its one button at the right, the page's whole width on a phone. */
export const Foot = ({ children }: { children: ReactNode }) => <div className="flex justify-end pt-1 by-finger:*:min-h-11 max-sm:*:w-full">{children}</div>;
