/**
 * Which edition this Nouride is, beside its version, wherever a page says it: the badge of the pictures on the License
 * page, Community on lavender and Pro on peach, in one size, so it is known by its colour from any page. An edition
 * with no picture there keeps its word on the plain ground.
 */

import { cn } from "@/commons/lib/utils";

const GROUNDS: Readonly<Record<string, string>> = {
  Community: "bg-lavender text-[var(--fill-ink)]",
  Pro: "bg-[var(--fill-primary)] text-[var(--fill-ink)]",
};

/** `edition` is the word a person reads (`useEditionHere`, `editionLabel`), null where the daemon does not know its own. */
export function EditionBadge({ edition }: { edition: string | null }) {
  if (!edition) return null;
  return (
    <span
      data-edition-badge={edition}
      className={cn("inline-block shrink-0 whitespace-nowrap rounded-full px-2 py-1 align-middle font-display text-[11px] font-medium leading-none tracking-normal", GROUNDS[edition] ?? "bg-base-300 text-base-content")}
    >
      {edition}
    </span>
  );
}
