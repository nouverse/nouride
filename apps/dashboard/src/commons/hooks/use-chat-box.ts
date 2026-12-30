/**
 * The box of the chat on screen, by its name (`lib/chat-box.ts`): the person reading and the chat they are in.
 *
 * A new chat can be written in before the page knows which agent it starts with (`known`). What was typed meanwhile is
 * that chat's: it moves to the agent's box once there is one.
 */

import { useLayoutEffect, useRef } from "react";
import { useToast } from "@/commons/components/ui/toast";
import type { Outcome } from "@/commons/hooks/use-conversation";
import { boxOf, bringTyped, moveBox, type BoxChat, type Outgoing } from "@/commons/lib/chat-box";
import { useWho } from "@/commons/lib/session";

export interface ChatBox {
  box: string;
  known: boolean;
  /** What is told of a message on its way from this chat, by the name of whoever it is to. */
  outcomeOf: (message: Outgoing, to: string) => Outcome;
}

/** The box a person was typing in as its chat began, and the one they go on in: the conversation's its first message started. */
let typedOver: { from: string; to: string } | null = null;
const typing = (): boolean => document.activeElement?.hasAttribute("data-composer") ?? false;

/**
 * Whether the keyboard is to be put in this box, asked once as it is drawn: a person was typing as its chat began. The
 * page is drawn anew at the conversation's address, and the box with it: what they typed on went nowhere, and a phone
 * put its keyboard away. What they typed while the page changed stands in the box before, and is brought along.
 */
export function goesOnTyping(box: string): boolean {
  if (typedOver?.to !== box) return false;
  bringTyped(typedOver.from, box);
  typedOver = null;
  return !typing();
}

export function useChatBox({ roomChatId, sessionId, agentId }: BoxChat): ChatBox {
  const who = useWho();
  const toast = useToast();
  const box = boxOf(who, { roomChatId, sessionId, agentId });
  const begun = roomChatId !== undefined || sessionId !== undefined;
  const known = begun || Boolean(agentId);
  const last = useRef({ box, known });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { box, known };
    if (!was.known && known && !begun) moveBox(was.box, box);
  }, [box, known, begun]);
  return {
    box,
    known,
    outcomeOf: (message, to) => ({ here, sessionId: started, error }) => {
      const next = started && !begun ? boxOf(who, { sessionId: started }) : undefined;
      message.outcome(!error, next);
      // A new chat's first message has a conversation: what was written after it goes on there.
      if (next && !error) {
        moveBox(box, next);
        if (here && typing()) typedOver = { from: box, to: next };
      }
      // Its own chat says why under the words put back. Anywhere else the person takes it for sent.
      if (error && !here) toast.error(`Your message to ${to} was not sent. It is back in its chat`, error);
    },
  };
}
