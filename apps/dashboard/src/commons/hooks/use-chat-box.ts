/**
 * The box of the chat on screen, by its name (`lib/chat-box.ts`): the person reading and the chat they are in.
 *
 * A new chat can be written in before the page knows which agent it starts with (`known`). What was typed meanwhile is
 * that chat's: it moves to the agent's box once there is one.
 */

import { useLayoutEffect, useRef } from "react";
import { useToast } from "@/commons/components/ui/toast";
import type { Outcome } from "@/commons/hooks/use-conversation";
import { boxOf, moveBox, type BoxChat, type Outgoing } from "@/commons/lib/chat-box";
import { useWho } from "@/commons/lib/session";

export interface ChatBox {
  box: string;
  known: boolean;
  /** What is told of a message on its way from this chat, by the name of whoever it is to. */
  outcomeOf: (message: Outgoing, to: string) => Outcome;
}

export function useChatBox({ roomChatId, sessionId, agentId, chatId }: BoxChat): ChatBox {
  const who = useWho();
  const toast = useToast();
  const box = boxOf(who, { roomChatId, sessionId, agentId, chatId });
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
      message.outcome(!error);
      // A new chat's first message has a conversation: what was written after it goes on there.
      if (started && !begun) moveBox(box, boxOf(who, { sessionId: started }));
      // Its own chat says why under the words put back. Anywhere else the person takes it for sent.
      if (error && !here) toast.error(`Your message to ${to} was not sent. It is back in its chat`, error);
    },
  };
}
