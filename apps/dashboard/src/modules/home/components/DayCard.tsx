/**
 * Home's third card: the day's automations as the last one with how it went, now, and the next one, top to bottom
 * (`DayLine`), each by its name, which opens it. The whole day is on Work.
 */

import { Mascot } from "@/commons/components/brand/Mascot";
import { ErrorNote } from "@/commons/components/ui/ui";
import { DayLine } from "@/commons/components/work/DayLine";
import type { DayBeat } from "@/commons/lib/automation-day";
import { HomeCard, QuietCard } from "./HomeCard";

export function DayCard({ beats, unread, nameOf }: { beats: readonly DayBeat[]; /** Why the day could not be read, where it could not. */ unread: unknown; nameOf: (agentId: string) => string }) {
  return (
    <HomeCard name="day" tone="plain" title="Automations today">
      {beats.length > 0 ? (
        <DayLine upright beats={beats} nameOf={nameOf} />
      ) : unread ? (
        <ErrorNote error={unread} />
      ) : (
        <QuietCard title="No automation runs today" line="One you schedule shows here, with how it went." pose={<Mascot pose="schedule" decorative className="w-20 shrink-0 sm:w-24" />} />
      )}
    </HomeCard>
  );
}
