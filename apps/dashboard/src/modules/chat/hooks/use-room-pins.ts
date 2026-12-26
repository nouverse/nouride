/** What is pinned in the open room, as the daemon keeps it for everyone who opens the room, and a press that pins or unpins. */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RoomPin } from "@nouride/wire";
import { useToast } from "@/commons/components/ui/toast";
import { api } from "@/commons/lib/api";

const NO_PINS: RoomPin[] = [];

export function useRoomPins(chatId: string | undefined): { pins: RoomPin[]; toggle: (messageId: string) => void } {
  const queryClient = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: ["rooms", chatId, "pins"], queryFn: () => api.roomPins(chatId!), enabled: Boolean(chatId), retry: false });
  const pins = list.data?.pins ?? NO_PINS;
  const change = useMutation({
    mutationFn: ({ room, messageId, pinned }: { room: string; messageId: string; pinned: boolean }) => (pinned ? api.unpinInRoom(room, messageId) : api.pinInRoom(room, messageId)),
    onSuccess: (now, { room }) => queryClient.setQueryData(["rooms", room, "pins"], now),
    onError: (error: unknown, { pinned }) => toast.error(pinned ? "Could not unpin the message" : "Could not pin the message", error),
  });
  return { pins, toggle: (messageId) => chatId && change.mutate({ room: chatId, messageId, pinned: pins.some((pin) => pin.id === messageId) }) };
}
