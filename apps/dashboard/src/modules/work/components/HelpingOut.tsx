/**
 * What is helping out: a card for each helper, background job, ask and service running (`lib/helping.ts`), with a
 * small cat for its kind, what it is in a line, whose it is, what it is for and how long. A card opens that job; the
 * Helpers tab has every one, the ended ones too. Side by side from a tablet's width up, a row each on a phone.
 */

import { Link } from "@tanstack/react-router";
import { Mascot } from "@/commons/components/brand/Mascot";
import { LIFTS } from "@/commons/components/ui/CardGrid";
import { cn } from "@/commons/lib/utils";
import type { Helping } from "../lib/helping";
import { OverviewSection } from "./OverviewSection";

/** How many cards are drawn: two rows of three, the rest a press away. */
const CARDS = 6;

export function HelpingOut({ helping }: { helping: readonly Helping[] }) {
  if (helping.length === 0) return null;
  const more = helping.length - CARDS;
  return (
    <OverviewSection name="helping" tone="mine" title="Helping out now" heading="words" all={{ to: "/jobs", label: "All helpers" }}>
      <ul className="grid grid-cols-1 gap-3 *:min-w-0 md:grid-cols-2 lg:grid-cols-3">
        {helping.slice(0, CARDS).map((one) => (
          <li key={one.id}>
            <Link
              to="/jobs/$jobId"
              params={{ jobId: one.id }}
              data-helping={one.kind}
              className={cn("flex h-full min-w-0 items-center gap-3 rounded-[18px] border border-base-content/[0.08] bg-base-200/40 p-3.5 md:flex-col md:px-4 md:py-5 md:text-center", LIFTS)}
            >
              <Mascot pose={one.pose} decorative className="w-14 md:w-20" />
              <span className="min-w-0 space-y-0.5 md:w-full">
                <span className={cn("line-clamp-2 text-sm leading-snug font-semibold text-base-content [overflow-wrap:anywhere]", one.code && "font-mono text-[13px] font-medium")} title={one.title}>
                  {one.title}
                </span>
                <span className="block text-xs text-base-content/70 [overflow-wrap:anywhere]" title={one.mission}>
                  {one.line}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {more > 0 ? (
        <Link to="/jobs" className="link link-hover block text-sm text-base-content/70">
          and {more} more
        </Link>
      ) : null}
    </OverviewSection>
  );
}
