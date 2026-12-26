/**
 * What the messages of a conversation can do, handed down to each of them. The conversation says which message is its
 * newest and how one is answered, and shows the sheet with a message's buttons (`Messages.tsx`); the Chats page says
 * what a room's can do besides (`use-room-topics.tsx`). Where nobody says, a message is copied and nothing else.
 */

import { createContext, useContext } from "react";
import type { SaidMessage } from "./said";

export interface MessageActs {
  /** The newest message, whose row always shows. */
  last?: string | undefined;
  /** From a tablet's width, where … is a menu under its button; narrower it is the sheet. */
  wide: boolean;
  /** Answers it: it stands over the box until what is written there is sent. Absent where nothing can be written. */
  reply?: ((said: SaidMessage) => void) | undefined;
  /** Shows the sheet: with everything, as a hold asks for it, or with what … has. Absent where there is none. */
  show?: (said: SaidMessage, what: "all" | "more") => void;
}

const MessageActsContext = createContext<MessageActs>({ wide: true });
export const MessageActsProvider = MessageActsContext.Provider;
export const useMessageActs = (): MessageActs => useContext(MessageActsContext);

export interface RoomActions {
  isPinned: (id: string) => boolean;
  /** None for an account that only looks. */
  may?: { startTopic: (message: SaidMessage) => void; togglePin: (id: string) => void };
}

/** Null outside a room: topics and pins are a room's. */
const RoomActionsContext = createContext<RoomActions | null>(null);
export const RoomActionsProvider = RoomActionsContext.Provider;
export const useRoomActions = (): RoomActions | null => useContext(RoomActionsContext);
