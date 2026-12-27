/** The three parts of a mission's page, over all of them as it scrolls, with how many things wait in Follow-up. */

import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { StickyBar } from "@/commons/components/ui/StickyBar";
import type { MissionTab } from "../lib/follow-up";

/** What its parts' ids begin with. */
export const PARTS = "mission";

export function MissionTabs({ shown, waiting, onChoose }: { shown: MissionTab; waiting: number; onChoose: (tab: MissionTab) => void }) {
  return (
    <StickyBar>
      <SegmentedTabs
        parts={PARTS}
        label="This mission"
        value={shown}
        onChange={onChoose}
        tabs={[
          { value: "progress", label: "Progress" },
          {
            value: "follow-up",
            label: "Follow-up",
            ...(waiting > 0
              ? {
                  after: (
                    <>
                      <Count n={waiting} highlight />
                      <span className="sr-only">{waiting === 1 ? "waits for you" : "wait for you"}</span>
                    </>
                  ),
                }
              : {}),
          },
          { value: "details", label: "Details" },
        ]}
      />
    </StickyBar>
  );
}
