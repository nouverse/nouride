/** What is drawn above one entry of a conversation: its day's line where a day begins, the unread line where that begins. */

import { DayLine } from "./DayLine";
import { UnreadLine } from "./UnreadLine";

export function EntryMarks({ day, unread }: { day: string | null | undefined; unread: number | undefined }) {
  return (
    <>
      {day ? <DayLine label={day} /> : null}
      {unread !== undefined ? <UnreadLine count={unread} /> : null}
    </>
  );
}
