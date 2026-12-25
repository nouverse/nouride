/**
 * Community and Pro beside each other, one under the other on a phone, and the one this Nouride has marked. The words,
 * the picture and the price of each are the Vault's as they are now, so whoever reads this page has read what the
 * Vault says before they go there.
 */

import { useState, type ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import type { LicenseEdition, LicenseStatus } from "@nouride/wire";
import { control } from "@/commons/lib/api.client";
import { cn } from "@/commons/lib/utils";
import type { LicenseActions } from "../use-license";
import { editionNow } from "../words";
import { ProFoot } from "./ProFoot";

export function Editions({ status, actions }: { status: LicenseStatus; actions: LicenseActions }) {
  const now = editionNow(status);
  const { community, pro } = status;
  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
      <EditionCard which="community" edition={community} here={now === "community"} price={<Price amount="Free" once="No license needed" />} />
      <EditionCard
        which="pro"
        edition={pro}
        here={now === "pro"}
        price={pro ? <ProPrice price={pro.price} /> : <p className="mt-3.5 text-[15px] leading-relaxed text-base-content/65">Pro is not on sale just now.</p>}
        first="Everything in Community"
        foot={<ProFoot status={status} actions={actions} />}
      />
    </div>
  );
}

const NAMES = { community: "Community", pro: "Pro" } as const;

function EditionCard({
  which,
  edition,
  here,
  price,
  first,
  foot,
}: {
  which: keyof typeof NAMES;
  edition: LicenseEdition | null;
  here: boolean;
  price: ReactNode;
  /** What it has of the other one, before what it brings itself. */
  first?: string;
  foot?: ReactNode;
}) {
  return (
    <section data-edition={which} className={cn("flex flex-col overflow-hidden rounded-[22px] border bg-base-100 shadow-soft", here ? "border-secondary ring-1 ring-secondary" : "border-base-content/[0.08]")}>
      {edition?.picture && <Picture which={which} picture={edition.picture} here={here} />}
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
function Picture({ which, picture, here }: { which: keyof typeof NAMES; picture: NonNullable<LicenseEdition["picture"]>; here: boolean }) {
  const [missing, setMissing] = useState<string | null>(null);
  if (missing === picture.v) return null;
  return (
    <img
      src={`${control}/license/picture/${which}?v=${picture.v}`}
      alt={picture.alt}
      decoding="async"
      className={cn("block aspect-video w-full border-b border-base-content/[0.08] bg-base-200 object-cover", here && "max-md:aspect-[2/1]")}
      onError={() => setMissing(picture.v)}
    />
  );
}

function Price({ amount, unit, was, once }: { amount: string; unit?: string; was?: string | undefined; once: string }) {
  return (
    <div className="mt-3.5">
      <p className="flex flex-wrap items-baseline gap-x-2 text-[26px] font-bold leading-tight tracking-[-0.015em] tabular-nums text-base-content">
        {was && (
          <s className="text-lg font-semibold text-base-content/65">
            <span className="sr-only">Before: </span>
            {was}
          </s>
        )}
        {amount}
        {unit && <span className="text-[15px] font-semibold tracking-normal text-base-content/65">{unit}</span>}
      </p>
      <p className="mt-0.5 text-[13px] leading-relaxed text-base-content/65">{once}</p>
    </div>
  );
}

/** `1000` as `1,000`: a whole number that may hold more digits than a number does. */
const grouped = (credits: string): string => BigInt(credits).toLocaleString("en-US");

function ProPrice({ price }: { price: LicenseEdition["price"] }) {
  if (!price) return <Price amount="Free" once="For one machine" />;
  return <Price amount={grouped(price.credits)} unit={`${price.unit} ${price.fiat}`.trim()} was={price.was ? grouped(price.was) : undefined} once="Pay once, for one machine" />;
}
