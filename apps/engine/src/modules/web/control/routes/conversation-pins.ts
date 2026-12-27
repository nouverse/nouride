/**
 * A conversation pinned in its agent's History, and taken off again:
 *
 *   PUT    /sessions/:id/pin
 *   DELETE /sessions/:id/pin
 *
 * The pin is the account's own, on a conversation it may open: the list of an agent's conversations gives it back to
 * that account alone (`pinned` of `GET /sessions?agent=`). What History lists can be pinned: a private chat, here or on a
 * chat app, and an automation's own.
 */

import { sessionIdFor } from "@nouride/shared";
import { CONVERSATION_PINS_MAX } from "@/modules/sessions/conversation-pins.store.ts";
import { atLeast, type Principal } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { conversationToChange, isNamed } from "../conversation.ts";
import { readerOf, type Reader } from "../whose.ts";

const NO_ACCOUNT = { error: "pins are an account's own, and the control token has none", plain: "Sign in with an account to pin conversations: each account has pins of its own." };

export function registerConversationPinRoutes(control: ControlApp, deps: ControlDeps): void {
  /** The conversation meant and whose pin it is, or why it cannot be pinned by this account. */
  const asked = (principal: Principal, reader: Reader, id: string) => {
    const { sessions, conversationPins: pins } = deps;
    if (!sessions || !pins) return { refused: { error: "not available" }, status: 501 as const };
    if (!atLeast(principal, "operator")) return { refused: { error: "operator only" }, status: 403 as const };
    const account = principal.user?.id;
    if (!account) return { refused: NO_ACCOUNT, status: 403 as const };
    const conversation = conversationToChange({ ...deps, sessions }, reader, id);
    if (!conversation) return { refused: { error: "no such conversation", plain: "That conversation is not there any more. Reload the page." }, status: 404 as const };
    if (!isNamed(deps, conversation)) {
      return { refused: { error: "a room, a group and a mission are in no agent's History", plain: "Only a conversation in an agent's History can be pinned there." }, status: 400 as const };
    }
    return { pins, account, agentId: conversation.agentId, sessionId: sessionIdFor(conversation) };
  };

  control.put("/sessions/:id/pin", (c) => {
    const pin = asked(c.get("principal"), readerOf(c.get("principal"), deps.ctx.config.people), c.req.param("id"));
    if ("refused" in pin) return c.json(pin.refused, pin.status);
    if (!pin.pins.add(pin.account, pin.agentId, pin.sessionId)) {
      return c.json({ error: `an account pins ${CONVERSATION_PINS_MAX} conversations with an agent`, plain: `You have ${CONVERSATION_PINS_MAX} conversations pinned here, as many as fit. Take one off first.` }, 409);
    }
    return c.json({ pinned: true } satisfies { pinned: boolean });
  });

  control.delete("/sessions/:id/pin", (c) => {
    const pin = asked(c.get("principal"), readerOf(c.get("principal"), deps.ctx.config.people), c.req.param("id"));
    if ("refused" in pin) return c.json(pin.refused, pin.status);
    pin.pins.remove(pin.account, pin.sessionId);
    return c.json({ pinned: false } satisfies { pinned: boolean });
  });
}
