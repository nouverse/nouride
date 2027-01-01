/**
 * Community and Pro beside each other, one under the other on a phone, and the one this Nouride has marked. The words,
 * the picture and the price of each are the Vault's as they are now, so whoever reads this page has read what the
 * Vault says before they go there. Where the Vault gives none now they are the last it gave, with the day its price is
 * from; and before it ever gave any, this release's own, with the way to the price in its place.
 */

import { useState, type ReactNode } from "react";
import { Check, ExternalLink, Plus } from "lucide-react";
import type { LicenseEdition, LicenseShown, NouRate } from "@nouride/wire";
import { control } from "@/commons/lib/api.client";
import { DOCS_URL } from "@/commons/lib/docs";
import { cn } from "@/commons/lib/utils";
import { dollars, grouped, rateNow, rupiah } from "../nou";
import { CARRIED } from "../release-copy";
import type { LicenseActions } from "../use-license";
import { editionNow, notOnSaleSaid, priceSaid, type Choosing } from "../words";
import { Nou } from "./Nou";
import { ProFoot } from "./ProFoot";

export function Editions({ status, actions }: { status: Choosing; actions: LicenseActions }) {
  const now = editionNow(status);
  const { community, pro } = status;
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <EditionCard which="community" edition={drawnAs("community", community)} here={now === "community"} price={<Price under={<OwnLicense />}>Free</Price>} />
      <EditionCard
        which="pro"
        edition={drawnAs("pro", pro)}
        here={now === "pro"}
        price={<ProPrice shown={pro} rate={rateNow(status)} />}
        first="Everything in Community"
        foot={<ProFoot status={status} actions={actions} />}
      />
    </div>
  );
}

const NAMES = { community: "Community", pro: "Pro" } as const;

/** What a card draws of its edition, whoever's words they are. */
interface Drawn extends Pick<LicenseEdition, "description" | "benefits"> {
  picture: { src: string; alt: string } | null;
}

/** Null where it is not on sale: there is nothing to say of it then but that. */
function drawnAs(which: keyof typeof NAMES, shown: LicenseShown): Drawn | null {
  if (shown.from === "release") return CARRIED[which];
  const { edition } = shown;
  return edition && { ...edition, picture: edition.picture && { src: `${control}/license/picture/${which}?v=${edition.picture.v}`, alt: edition.picture.alt } };
}

function EditionCard({
  which,
  edition,
  here,
  price,
  first,
  foot,
}: {
  which: keyof typeof NAMES;
  edition: Drawn | null;
  here: boolean;
  price: ReactNode;
  /** What it has of the other one, before what it brings itself. */
  first?: string;
  foot?: ReactNode;
}) {
  return (
    <section data-edition={which} className={cn("flex flex-col overflow-hidden rounded-[22px] border bg-base-100 shadow-soft", here ? "border-secondary ring-1 ring-secondary" : "border-base-content/[0.08]")}>
      {edition?.picture && <Picture {...edition.picture} here={here} />}
      <div className="flex flex-1 flex-col p-5 sm:px-6 sm:py-[1.375rem]">
        <div className="flex min-h-[1.875rem] items-center justify-between gap-2.5">
          <h2 className="text-xl text-base-content">{NAMES[which]}</h2>
          {here && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary/[0.13] py-1 pl-2.5 pr-3 text-[13px] font-bold text-secondary">
              <Check size={14} strokeWidth={2.5} aria-hidden="true" /> You have this
            </span>
          )}
        </div>
        {price}
        {edition?.description && <p className="mt-3.5 text-[15px] leading-relaxed text-base-content">{edition.description}</p>}
        {edition && edition.benefits.length > 0 && (
          <ul className="mt-4 grid gap-2.5 border-t border-base-content/[0.08] pt-4 text-sm leading-normal text-base-content">
            {first && <Benefit icon={Plus} said={first} className="font-bold" />}
            {edition.benefits.map((said) => (
              <Benefit key={said} icon={Check} said={said} />
            ))}
          </ul>
        )}
        {foot}
      </div>
    </section>
  );
}

function Benefit({ icon: Icon, said, className }: { icon: typeof Check; said: string; className?: string }) {
  return (
    <li className={cn("flex gap-2.5", className)}>
      <Icon size={17} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{said}</span>
    </li>
  );
}

/** Its place is kept while it is on its way, and given up where it does not come. */
function Picture({ src, alt, here }: { src: string; alt: string; here: boolean }) {
  const [missing, setMissing] = useState<string | null>(null);
  if (missing === src) return null;
  return (
    <img
      src={src}
      alt={alt}
      decoding="async"
      className={cn("block aspect-video w-full border-b border-base-content/[0.08] bg-base-200 object-cover", here && "max-md:aspect-[2/1]")}
      onError={() => setMissing(src)}
    />
  );
}

function Price({ under, children }: { under: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-3.5">
      <p className="text-[26px] font-bold leading-tight tracking-[-0.015em] tabular-nums text-base-content">{children}</p>
      <p className="mt-0.5 text-[13px] leading-relaxed text-base-content/65">{under}</p>
    </div>
  );
}

/** The terms Community is free under, in the manual: a link as high as a finger, on a line as high as its words. */
function OwnLicense() {
  return (
    <>
      Under the{" "}
      <a href={`${DOCS_URL}/docs/reference/license/`} target="_blank" rel="noreferrer" className="-my-3 inline-block whitespace-nowrap py-3 text-secondary hover:underline">
        FSL-1.1 license
        <ExternalLink size={12} className="ml-1 inline align-[-1px]" aria-hidden="true" />
      </a>
    </>
  );
}

function ProPrice({ shown, rate }: { shown: LicenseShown; rate: NouRate }) {
  if (shown.from === "release") {
    return (
      <Price under={priceSaid(shown, false)}>
        <a href={CARRIED.pro.url} target="_blank" rel="noreferrer" className="-my-1.5 inline-flex min-h-11 items-center gap-1.5 align-top text-[15px] tracking-normal text-secondary hover:underline">
          See the price in the Vault <ExternalLink size={16} aria-hidden="true" />
        </a>
      </Price>
    );
  }
  if (!shown.edition) return <p className="mt-3.5 text-[15px] leading-relaxed text-base-content/65">{notOnSaleSaid(shown)}</p>;
  const { price } = shown.edition;
  return <Price under={priceSaid(shown, price === null)}>{price ? <InNou {...price} rate={rate} /> : "Free"}</Price>;
}

/** In NOU, which opens what that is, and in the two currencies it is sold for: one `or` the other, as each is its own price. */
function InNou({ credits, was, rate }: NonNullable<LicenseEdition["price"]> & { rate: NouRate }) {
  return (
    <>
      {was && (
        <>
          <s className="text-lg font-semibold text-base-content/65">
            <span className="sr-only">Before: </span>
            {grouped(was)}
          </s>{" "}
        </>
      )}
      {grouped(credits)}{" "}
      <span className="text-[15px] font-semibold tracking-normal text-base-content/65">
        <Nou rate={rate} /> · {dollars(credits, rate)} <span className="whitespace-nowrap">or {rupiah(credits, rate)}</span>
      </span>
    </>
  );
}
