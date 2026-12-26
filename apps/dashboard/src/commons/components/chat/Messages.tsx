/**
 * A conversation's messages, with what each can do: around the stream wherever one is drawn. It says which message is
 * the newest, and holds the one sheet they share, "This message": what a finger held on one brings up, and on a phone
 * what its … does. Where neither can happen there is none.
 */

import { useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, Reply } from "lucide-react";
import { Sheet } from "@/commons/components/ui/Sheet";
import { SheetRow } from "@/commons/components/ui/SheetRow";
import { useToast } from "@/commons/components/ui/toast";
import { useTouch, useWide } from "@/commons/hooks/use-wide";
import { copyText } from "@/commons/lib/clipboard";
import { MessageActsProvider, useMessageActs, useRoomActions, type MessageActs } from "@/commons/lib/message-acts";
import type { SaidMessage } from "@/commons/lib/said";
import { replyTo, roomActsOf } from "./MessageRow";

interface Shown {
  said: SaidMessage;
  what: "all" | "more";
}

/** `onReply`: puts a message over the box, to be answered. Left out where nothing can be written. */
export function Messages({ last, onReply, children }: { last: string | undefined; onReply?: MessageActs["reply"]; children: ReactNode }) {
  const wide = useWide();
  const hasSheet = useTouch() || !wide;
  const [shown, setShown] = useState<Shown | null>(null);
  const acts = useMemo<MessageActs>(() => ({ last, wide, reply: onReply, ...(hasSheet ? { show: (said, what) => setShown({ said, what }) } : {}) }), [last, wide, onReply, hasSheet]);
  return (
    <MessageActsProvider value={acts}>
      {children}
      {hasSheet ? <MessageSheet shown={shown} onClose={() => setShown(null)} /> : null}
    </MessageActsProvider>
  );
}

function MessageSheet({ shown, onClose }: { shown: Shown | null; onClose: () => void }) {
  const { reply } = useMessageActs();
  const room = useRoomActions();
  const toast = useToast();
  // Still drawn as it goes, with what it held.
  const last = useRef(shown);
  if (shown) last.current = shown;
  const at = last.current;

  const copy = async (text: string) => {
    if (await copyText(text)) toast.success("Copied");
    else toast.error("Could not copy the message", new Error("This browser did not allow it."));
  };
  const answer = at && replyTo(at.said, reply);
  const rows = !at
    ? []
    : [
        ...(at.what === "all" && answer ? [{ title: "Reply", icon: <Reply size={16} aria-hidden="true" />, press: answer }] : []),
        ...(at.what === "all" && at.said.text ? [{ title: "Copy", icon: <Copy size={16} aria-hidden="true" />, press: () => void copy(at.said.text) }] : []),
        ...roomActsOf(at.said, room),
      ];
  return (
    <Sheet open={shown !== null} onClose={onClose} label="This message" lazy>
      <div className="flex flex-col px-3 pt-1 pb-4">
        {rows.map(({ title, icon, press }) => (
          <SheetRow key={title} icon={icon} title={title} onClick={() => (onClose(), press())} />
        ))}
      </div>
    </Sheet>
  );
}
