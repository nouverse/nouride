/**
 * A mission's page as a kind of the pane (`pane/Pane.tsx`), by the mission's id: what Open on its card brings beside the
 * chat that hears of it, and the whole screen on a phone, with that chat over it.
 *
 * The page is a whole one, so it is loaded as the first is opened, and not with every conversation.
 */

import { lazy, Suspense } from "react";
import { PaneFrame } from "@/commons/components/pane/Pane";
import { DetailLoading } from "@/commons/components/ui/Skeleton";

const MissionBeside = lazy(() => import("./components/MissionBeside"));

export default function MissionPane({ id }: { id: string }) {
  return (
    <Suspense
      fallback={
        <PaneFrame title="Opening…">
          <div className="p-4">
            <DetailLoading />
          </div>
        </PaneFrame>
      }
    >
      <MissionBeside id={id} />
    </Suspense>
  );
}
