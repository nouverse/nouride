/**
 * One part of Work's overview below what waits: a card with its name, as a heading or as a tag in the colour of its
 * job, anything of its own at its head (a button that is the part's), and the way to the tab that lists all of it. The
 * overview shows a few of each; the tab is where the rest is.
 */

import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Tag, type TagTone } from "@/commons/components/ui/Tag";

export function OverviewSection({
  name,
  tone,
  title,
  heading = "tag",
  aside,
  all,
  children,
}: {
  /** Which part it is, for whoever looks for it on the page. */
  name: string;
  tone: TagTone;
  title: string;
  /** Its name as the card's heading, in words, or as a tag over what it holds. */
  heading?: "tag" | "words";
  /** At its head, before the way to all of it. */
  aside?: ReactNode;
  all: { to: "/missions" | "/jobs" | "/automations"; label: string };
  children: ReactNode;
}) {
  return (
    <section data-overview={name} className="min-w-0 space-y-4 rounded-[22px] border border-base-content/[0.08] bg-base-100 p-4 shadow-soft sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={heading === "words" ? "min-w-0 text-xl leading-tight text-base-content" : "min-w-0"}>{heading === "words" ? title : <Tag tone={tone}>{title}</Tag>}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {aside}
          <Link to={all.to} className="link link-hover shrink-0 text-sm font-medium text-secondary">
            {all.label} →
          </Link>
        </div>
      </div>
      {children}
    </section>
  );
}
