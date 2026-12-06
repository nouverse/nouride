/**
 * How full an agent's own notes are, under the editor that shows them.
 *
 * The notes go whole with everything the agent is asked, so what the agent itself adds to them is held to a limit:
 * past it an addition is refused until the agent tidies. A person's own edit here is never refused. The figure follows
 * the text as it is typed, so a paste shows where it leaves the file before it is saved.
 */

import type { FileSummary } from "@nouride/wire";
import { Details } from "@/commons/components/ui/Details";
import { memoryRoom } from "@/commons/lib/agents";

/** How the figure reads at each stage: as any other, as a warning, as what stops the agent. */
export const ROOM_TONE: Record<ReturnType<typeof memoryRoom>["tone"], string> = {
  plain: "text-base-content/65",
  near: "text-warning",
  over: "text-error",
};

export function MemoryRoom({ ceiling, chars }: { ceiling: NonNullable<FileSummary["ceiling"]>; chars: number }) {
  const room = memoryRoom(ceiling, chars);
  return (
    <div className={`space-y-1 text-xs ${ROOM_TONE[room.tone]}`}>
      <p>{room.text}</p>
      {room.tone === "plain" ? null : (
        <Details>
          <p>max_chars under [memory] in this agent's config.toml sets the limit.</p>
        </Details>
      )}
    </div>
  );
}
