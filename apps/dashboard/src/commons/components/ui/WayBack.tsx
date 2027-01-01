/** The way back to the page a page was opened from, over its title: where it goes, by name. */

import { Link, type LinkProps } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/commons/lib/utils";

export function WayBack({ children, className, ...to }: Pick<LinkProps, "to" | "params" | "search"> & { children: string; className?: string | undefined }) {
  return (
    <Link {...to} className={cn("btn btn-ghost btn-sm -ml-2 shrink-0 gap-1 self-start font-medium text-base-content/70 hover:text-base-content by-finger:min-h-11", className)}>
      <ChevronLeft size={16} aria-hidden="true" />
      {children}
    </Link>
  );
}
