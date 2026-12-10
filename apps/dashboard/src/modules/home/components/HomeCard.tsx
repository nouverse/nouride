/**
 * One of Home's three cards: its name as a tag in the colour of its job, a way to the whole list where it has one, and
 * what it says. The card itself opens nothing and does not lift: what is pressed is what is inside it, each its own
 * link (a count, a mission, an automation), so a press opens what it names. It was one link to Work stretched over the
 * card, and a press beside "1 answer" opened Work's overview instead of the answer. Each card keeps its place whatever
 * it holds, so the row does not reshuffle when something is answered: with nothing to say it says so, with the cat.
 */

import type { ReactNode } from "react";
import { Tag, type TagTone } from "@/commons/components/ui/Tag";

export function HomeCard({ name, tone, title, all, children }: { name: string; tone: TagTone; title: string; /** The way to the whole list, at the card's head. */ all?: ReactNode; children: ReactNode }) {
  return (
    <section data-home-card={name} className="flex min-w-0 flex-col gap-3 rounded-[22px] border border-base-content/[0.08] bg-base-100 p-4 shadow-soft sm:p-5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 className="min-w-0">
          <Tag tone={tone}>{title}</Tag>
        </h2>
        {all}
      </div>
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
