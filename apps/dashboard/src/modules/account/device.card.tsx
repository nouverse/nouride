/**
 * What this browser keeps of the chats, and the choice (`commons/lib/device-copy.ts`): on, until the person says
 * otherwise here. The choice is the browser's, as what is kept is: another device has its own.
 */

import { Card } from "@/commons/components/ui/ui";
import { ToggleRow } from "@/commons/components/ui/ToggleRow";
import { useKeepsChats } from "@/commons/lib/device-copy";
import { CHATS_KEPT } from "@/commons/lib/device-store";
import { useReader } from "@/commons/lib/session";

export function DeviceCard() {
  const [keeps, setKeeps] = useKeepsChats(useReader());
  return (
    <Card title="This Device">
      <ToggleRow
        label="Keep chats on this device"
        hint={`The newest messages of the ${CHATS_KEPT} chats you opened last stay in this browser until you sign out, so they open at once even on a slow connection. Turn it off on a computer you share: what is kept is then removed.`}
        checked={keeps}
        onChange={setKeeps}
      />
    </Card>
  );
}
