import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "@/commons/lib/utils";
import { CONTACT } from "../words";

/** A card of this page: what it is about, what is said of it, and what can be done. */
export function Panel({ title, said, badge, tone, children }: { title: string; said?: ReactNode; badge?: ReactNode; tone?: "warn"; children?: ReactNode }) {
  return (
    <section className={cn("rounded-[22px] border bg-base-100 p-5 shadow-soft sm:px-6 sm:py-[1.375rem]", tone ? "border-warning/40" : "border-base-content/[0.08]")}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {/* Fredoka draws a V close up against the space before it: kerned, "The Vault" reads as one word. */}
        <h2 className="text-lg text-base-content [font-kerning:none]">{title}</h2>
        {badge}
      </div>
      {said && <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-base-content/65">{said}</p>}
      {children}
    </section>
  );
}

/** What is wrong with the license, over everything else. */
export function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="status" className="flex items-center gap-3.5 rounded-[18px] border border-warning/20 bg-warning/10 px-4 py-3.5 sm:px-5">
      <CircleAlert size={22} className="shrink-0 text-warning max-sm:hidden" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-[15px] leading-relaxed text-base-content">
        <p className="font-bold">{title}</p>
        <p>{children}</p>
      </div>
    </div>
  );
}

/** Nouverse's address, ending the sentence it stands in. */
export function WriteTo({ after }: { after: string }) {
  return (
    <>
      {" "}
      {after}{" "}
      <a className="link" href={`mailto:${CONTACT}`}>
        {CONTACT}
      </a>
      .
    </>
  );
}
