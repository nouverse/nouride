/**
 * The time now, read again every so often: what "Now" on the day's line and "in 28 min" beside the next automation are
 * said from. The page's answers come back unchanged for minutes at a time and draw nothing again, so the clock would
 * stand where the page was opened.
 */

import { useEffect, useState } from "react";

export function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}
