/**
 * Who a request's model is told it answers: the sender's name, whether this daemon authenticated it, the person of the
 * household it matched, and whether the install names anyone at all.
 *
 * One place, because it was gathered three times and one of them not at all: a turn's request and `/prompt`'s
 * rendering each built these, and a side question (`/btw`) built none, so its model answered somebody it knew nothing
 * of, in the one chat where the agent's own turns knew the person and their notes.
 */

import type { MessageEnvelope } from "@nouride/shared";
import type { TurnContext } from "./turn-context.ts";

export interface SenderFields {
  senderName?: string;
  senderVerified?: true;
  person?: { name: string; notes?: string };
  peopleConfigured?: true;
  /** The app that wrote this, connected by the person above: the words are its own (`MessageEnvelope.app`). */
  app?: string;
}

/**
 * The sender fields of a request made for `envelope`. `asPerson` is whose turn it is where that is not the envelope's
 * own sender: a mission's turn answers the person who started it.
 */
export function senderFields(ctx: Pick<TurnContext, "personFor" | "deps">, envelope: MessageEnvelope, asPerson: MessageEnvelope = envelope): SenderFields {
  const known = ctx.personFor(asPerson);
  return {
    /**
     * An *unverified* display name stays group-only: in a DM there is nobody else in the room, so a name the sender
     * chose for themselves adds nothing but a chance to be misread as identification.
     *
     * A verified one is the opposite. It means this daemon authenticated the account the message came from (the
     * dashboard), and withholding it left the agent knowing nothing about who it was talking to in the one surface
     * where the operator actually sits.
     */
    ...((envelope.chatType !== "dm" || envelope.senderVerified) && envelope.senderName ? { senderName: envelope.senderName } : {}),
    ...(envelope.senderVerified ? { senderVerified: true as const } : {}),
    // The *matched* person goes everywhere, DMs included: a household talks to its agent in DMs.
    ...(known ? { person: known } : {}),
    // Told even when nobody matched, because that is when it changes what the model should do.
    ...(ctx.deps.config.people.length > 0 ? { peopleConfigured: true as const } : {}),
    ...(envelope.app ? { app: envelope.app.name } : {}),
  };
}
