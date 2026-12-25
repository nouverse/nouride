/**
 * What can be done with one message of a room: start a topic from it, answer it, pin it. The Chats page gives these to
 * the room it has open (`use-room-topics.tsx`); where nobody gives them, a message is drawn with no menu.
 */

import { createContext, useContext } from "react";

export interface SaidMessage {
  /** Its entry in the stream: the person's message id, or the agent's turn id. */
  id: string;
  who: string;
  text: string;
  at: number;
  from: "agent" | "person";
}

export interface RoomActions {
  startTopic: (message: SaidMessage) => void;
  reply: (message: SaidMessage) => void;
  togglePin: (message: SaidMessage) => void;
  isPinned: (id: string) => boolean;
}

const RoomActionsContext = createContext<RoomActions | null>(null);
export const RoomActionsProvider = RoomActionsContext.Provider;
export const useRoomActions = (): RoomActions | null => useContext(RoomActionsContext);
