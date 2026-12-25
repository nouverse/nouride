/**
 * Which part of a mission's page is on the screen. The one its address names; else the one pressed; else the one it
 * opened on, decided once: Follow-up where something waited for the reader then. A question that comes later never
 * takes the tab they are reading from them.
 */

import { useState } from "react";
import { openingTab, type MissionTab, type Waits } from "../lib/follow-up";

export function useMissionTab({ waits, settled, tab, onTab }: { waits: Pick<Waits, "n">; /** What waits is known: the record was read since the page opened, and who reads it. */ settled: boolean; tab?: MissionTab; onTab?: (tab: MissionTab, stay: boolean) => void }): { shown: MissionTab; choose: (tab: MissionTab, stay: boolean) => void } {
  const [opened, setOpened] = useState<MissionTab | null>(null);
  if (opened === null && settled) setOpened(openingTab(waits));
  // A tab pressed is shown at once, over what the address still says; as soon as that changes, it is what counts.
  const [pressed, setPressed] = useState<{ tab: MissionTab; over: MissionTab | undefined } | null>(null);
  if (pressed && pressed.over !== tab) setPressed(null);
  return {
    shown: pressed?.over === tab && pressed ? pressed.tab : (tab ?? opened ?? openingTab(waits)),
    choose: (next, stay) => {
      setPressed({ tab: next, over: tab });
      onTab?.(next, stay);
    },
  };
}
