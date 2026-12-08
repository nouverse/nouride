/**
 * One part of Work's overview below what waits: a card with its name as a tag in the colour of its job, and the way to
 * the tab that lists all of it. The overview shows a few of each; the tab is where the rest is.
 */

import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Tag, type TagTone } from "@/commons/components/ui/Tag";

export function OverviewSection({
  name,
  tone,
  title,
  all,
  children,
}: {
  /** Which part it is, for whoever looks for it on the page. */
  name: string;
  tone: TagTone;
  title: string;
  all: { to: "/missions" | "/jobs" | "/automations"; label: string };
  children: ReactNode;
}) {
  return (
    <section data-overview={name} className="min-w-0 space-y-4 rounded-[22px] border border-base-content/[0.08] bg-base-100 p-4 shadow-soft sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="min-w-0">
          <Tag tone={tone}>{title}</Tag>
        </h2>
        <Link to={all.to} className="link link-hover shrink-0 text-sm font-medium text-secondary">
          {all.label}
        </Link>
      </div>
      {children}
    </section>
  );
}
