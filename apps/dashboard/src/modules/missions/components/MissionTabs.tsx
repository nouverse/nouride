/**
 * The three parts of a mission's page, over all of them as it scrolls, with how many things wait in Follow-up. One row
 * at any width, with what stands at its end: where the page is too narrow for both, the bar is what gives.
 */

import type { ReactNode } from "react";
import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { StickyBar } from "@/commons/components/ui/StickyBar";
import type { MissionTab } from "../lib/follow-up";

/** What its parts' ids begin with. */
export const PARTS = "mission";

interface Props {
  shown: MissionTab;
  waiting: number;
  onChoose: (tab: MissionTab) => void;
  /** The page is too narrow for the bar as wide as its words, with a count in it, and what stands beside it. */
  tight: boolean;
  /** What stands at the row's end. */
  children?: ReactNode;
}

export function MissionTabs({ shown, waiting, onChoose, tight, children }: Props) {
  return (
    <StickyBar className="flex-nowrap">
      <SegmentedTabs
        parts={PARTS}
        fill={tight}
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
      {children}
    </StickyBar>
  );
}
