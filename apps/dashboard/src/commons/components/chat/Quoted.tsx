/**
 * The message another one answers, on one line with who said it: over the words of the one that answers it (`Quoted`),
 * and over the box while that one is written (`Answering`).
 */

import { useState } from "react";
import { Reply, X } from "lucide-react";
import type { QuotedMessage } from "@nouride/wire";
import { useToast } from "@/commons/components/ui/toast";
import { useAgentFaces } from "@/commons/hooks/use-agent-face";
import { goToMessage } from "@/commons/lib/go-to-message";
import { preview, type Answered } from "@/commons/lib/said";
import { useReader } from "@/commons/lib/session";
import { cn } from "@/commons/lib/utils";

type Writer = Pick<QuotedMessage, "agentId" | "name">;

/** Who wrote it, as the reader calls them. Null for the reader: in a chat of the dashboard's own, whoever has no name there too. */
function useWriterOf(): (message: Writer) => string | null {
  const faceOf = useAgentFaces();
  const user = useReader()?.user;
  const mine = user?.displayName?.trim() || user?.username?.trim();
  return ({ agentId, name }) => (agentId ? faceOf(agentId).name : !name || name === mine ? null : name);
}

/** What screen readers hear before the line: drawn, its place and its mark say it. */
const Heard = () => <span className="sr-only">In answer to </span>;
const WHO = "mr-1.5 font-semibold text-base-content";
const LINE =
  "relative block w-full truncate py-px pl-[13px] text-left text-[13px] leading-normal text-base-content/70 not-last:mb-[7px] before:absolute before:top-0.5 before:left-0 before:h-5 before:w-[3px] before:rounded-full before:bg-secondary";
/** A finger's height, most of it taken from the bubble's own padding. */
const PRESSED = "by-finger:-mt-2 by-finger:min-h-11 by-finger:py-[11px] by-finger:not-last:mb-0 by-finger:before:top-3";

/**
 * `here`: in a conversation of the dashboard's own, where a press goes to the message. On a chat app the page does not
 * know its messages by the ids the app gives them, so there it is a line to read.
 */
export function Quoted({ quoted, here = false }: { quoted: QuotedMessage[] | undefined; here?: boolean }) {
  if (!quoted?.length) return null;
  return here ? <QuotedHere quoted={quoted} /> : quoted.map((one, index) => (
    <p key={index} className={LINE} data-quoted="">
      <Heard />
      <b className={WHO}>{one.name?.trim() || "Someone"}</b>
      {preview(one.text)}
    </p>
  ));
}

function QuotedHere({ quoted }: { quoted: QuotedMessage[] }) {
  const writerOf = useWriterOf();
  const toast = useToast();
  /** The one on its way: an older message is read first, and the line pressed shows that it was. */
  const [going, setGoing] = useState<string | null>(null);
  const go = async (id: string | undefined) => {
    setGoing(id ?? null);
    if (!id || !(await goToMessage(id))) toast.info("That message is not on this page any more.");
    setGoing(null);
  };
  return quoted.map((one, index) => (
    <button key={index} type="button" className={cn(LINE, PRESSED, going === one.id && going && "animate-pulse")} aria-busy={going === one.id && going ? true : undefined} onClick={() => void go(one.id)} data-quoted={one.id}>
      <Heard />
      <b className={WHO}>{writerOf(one) ?? "You"}</b>
      {preview(one.text)}
    </button>
  ));
}

export function Answering({ message, onDrop }: { message: Answered; onDrop: () => void }) {
  const writerOf = useWriterOf();
  return (
    <div className="flex items-center gap-2.5 border-b border-base-content/[0.08] py-1 pr-1.5 pl-4" data-answering={message.id}>
      <Reply size={17} className="shrink-0 text-secondary" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate text-[13px] text-base-content/70">
        <Heard />
        <b className={WHO}>{writerOf(message) ?? "Your message"}</b>
        {preview(message.text)}
      </p>
      <button type="button" className="btn btn-ghost btn-square size-9 shrink-0 rounded-[12px] text-base-content/65 hover:text-base-content by-finger:size-11" aria-label="Do not reply to it" onClick={onDrop}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
