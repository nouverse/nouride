/**
 * NOU beside a price in it. A press says what it is and what it costs: under it from a tablet's width up, and in a
 * sheet on a phone (`PopoverSheet`). It is Nouverse's own word, and this price is the first place many read it.
 */

import { useRef, useState } from "react";
import { ExternalLink, Info } from "lucide-react";
import type { NouRate } from "@nouride/wire";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { cn } from "@/commons/lib/utils";
import { ABOUT_NOU, dollars, rupiah } from "../nou";

export function Nou({ rate }: { rate: NouRate }) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* As tall as a finger, in a line of words that is no taller for it. */}
      <button
        ref={button}
        type="button"
        aria-label="NOU: what is it?"
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn("-my-[11px] -ml-1.5 inline-flex min-h-11 items-center gap-1 rounded-[10px] px-1.5 font-bold text-secondary decoration-2 underline-offset-4 hover:underline", open && "underline")}
        onClick={() => setOpen((was) => !was)}
      >
        NOU <Info size={15} aria-hidden="true" />
      </button>
      <PopoverSheet open={open} onClose={() => setOpen(false)} anchor={button} label="What is NOU?" width={320} align="start">
        <WhatIsNou rate={rate} />
      </PopoverSheet>
    </>
  );
}

/** Enough of it for a price in dollars with no cents. */
const SOME = "10";

function WhatIsNou({ rate }: { rate: NouRate }) {
  return (
    <div className="px-5 pb-2.5 pt-[1.125rem] text-sm leading-normal text-base-content max-md:px-4 max-md:pt-0 max-md:text-[15px]">
      <h2 className="mb-2 text-[17px] max-md:hidden">What is NOU?</h2>
      <p>NOU is Nouverse's credit. You top it up at Nouverse, then pay with it for anything there.</p>
      <p className="mt-3.5 font-bold">{SOME} NOU costs</p>
      <dl className="mt-1.5 divide-y divide-base-content/[0.08] rounded-[14px] bg-base-content/[0.05] px-3.5 py-1 tabular-nums">
        <Rate of="US dollar" amount={dollars(SOME, rate)} />
        <Rate of="Indonesian rupiah" amount={rupiah(SOME, rate)} />
      </dl>
      <p className="mt-2">We use regional pricing. The rupiah price is set for Indonesia and does not follow the exchange rate.</p>
      <p className="mt-2 text-base-content/65">Credits you buy do not expire while your account is active. A payment fee may be added at checkout.</p>
      <a href={ABOUT_NOU} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-11 items-center gap-1.5 font-bold text-secondary hover:underline">
        More about NOU <ExternalLink size={16} aria-hidden="true" />
      </a>
    </div>
  );
}

function Rate({ of, amount }: { of: string; amount: string }) {
  return (
    <div className="flex justify-between gap-3 py-2">
      <dt className="text-base-content/65">{of}</dt>
      <dd className="font-bold">{amount}</dd>
    </div>
  );
}
