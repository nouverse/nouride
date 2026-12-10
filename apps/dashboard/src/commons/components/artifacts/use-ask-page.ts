/**
 * Asking the agent of the conversation a page came from, from the page itself: a change ("make the red bolder"), or
 * Share. Sent into that conversation as the person's own message, as the chat's box sends one, and followed there by
 * the message's id (`ChatTurn.messageId`) until its turn ends: while it works the page says so, with the step it is on
 * and for how long; once it is done, what the agent answered. The page loads again by itself when the file changes
 * (`ArtifactView`), whichever conversation changed it. A yes the agent waits for in that conversation is asked here too:
 * full screen there is no chat beside the page, and the first walk sat on "waiting for approval" with no way to answer.
 */

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ApprovalRequest, LiveTurn } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { newestStep } from "@/commons/lib/steps";

export interface AskedTurn {
  /** At work, with the step it is on and since when; done, with what it answered. */
  state: "sending" | "working" | "done" | "failed";
  step?: string;
  startedAt?: number;
  reply?: string;
}

/** How often its turn is read while it works: a step a second, as the chat reads one. */
const POLL_MS = 1_000;

export function useAskPage(from: string | undefined) {
  const [asked, setAsked] = useState<AskedTurn | null>(null);
  const waiting = useRef<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: (text: string) => api.chatSend({ text, sessionId: from! }),
    onMutate: () => setAsked({ state: "sending" }),
    onSuccess: (sent) => {
      waiting.current = sent.messageId;
      setChatId(sent.chatId);
      setAsked({ state: "working" });
    },
    onError: () => setAsked({ state: "failed" }),
  });

  useEffect(() => {
    if (!from || asked?.state !== "working") return;
    let stopped = false;
    const read = async () => {
      try {
        const { turn } = await api.live(from, 0);
        if (stopped || !turn || turn.messageId !== waiting.current) return;
        setAsked(turnSaid(turn));
      } catch {
        // A read that fails is tried again at the next tick: the daemon may be restarting under the page.
      }
    };
    void read();
    const timer = setInterval(() => void read(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [from, asked?.state]);

  const working = asked?.state === "working";
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, enabled: working, refetchInterval: working ? POLL_MS : false, retry: false });
  const waitsFor: ApprovalRequest[] = working && chatId ? (approvals.data?.pending ?? []).filter((request) => request.chatId === chatId) : [];

  return { asked, waitsFor, ask: (text: string) => from && send.mutate(text), dismiss: () => setAsked(null) };
}

/** A turn as the page says it: at work on its newest step, or done with its answer. */
function turnSaid(turn: LiveTurn): AskedTurn {
  if (turn.status === "running") return { state: "working", step: newestStep(turn.steps), startedAt: turn.startedAt };
  if (turn.status === "done") return { state: "done", reply: turn.reply.trim() };
  return { state: "failed", ...(turn.error ? { reply: turn.error } : {}) };
}
