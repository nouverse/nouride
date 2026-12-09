/**
 * One of Home's three cards: its name as a tag in the colour of its job, and what it says. The whole card opens Work,
 * whose overview says the same at length, so it lifts under the pointer as every card that opens something does; its
 * name is the link, stretched over the card. A name inside it that opens its own page (a mission, an automation, the
 * facts in Memory) sits above that (`ABOVE`). Each card keeps its place whatever it holds, so the row does not
 * reshuffle when something is answered: with nothing to say it says so, with the cat.
 */

import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { LIFTS } from "@/commons/components/ui/CardGrid";
import { Tag, type TagTone } from "@/commons/components/ui/Tag";
import { cn } from "@/commons/lib/utils";

/** For a link inside a card: above the card's own, so a press on it opens its page and not Work. */
export const ABOVE = "relative z-[1]";

export function HomeCard({ name, tone, title, children }: { name: string; tone: TagTone; title: string; children: ReactNode }) {
  return (
    <section data-home-card={name} className={cn("relative flex min-w-0 flex-col gap-3 rounded-[22px] border border-base-content/[0.08] bg-base-100 p-4 shadow-soft hover:border-base-content/20 sm:p-5", LIFTS)}>
      <h2 className="min-w-0">
        <Link to="/work" className="outline-none after:absolute after:inset-0 after:rounded-[22px] focus-visible:after:ring-2 focus-visible:after:ring-secondary/50">
          <Tag tone={tone}>{title}</Tag>
        </Link>
      </h2>
      {children}
    </section>
  );
}

/** A card with nothing of its own to say: the words, and the cat at the card's far side. */
export function QuietCard({ title, line, pose }: { title: string; line: string; pose: ReactNode }) {
  return (
    <div data-quiet className="flex flex-1 items-center justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <p className="font-display text-lg leading-snug font-medium text-base-content">{title}</p>
        <p className="text-sm text-base-content/65">{line}</p>
      </div>
      {pose}
    </div>
  );
}
