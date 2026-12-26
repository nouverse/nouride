/** What a room is called wherever it is named: by the name it was given, or by its agents where it has none. */
export function roomName(room: { title?: string | undefined; members: readonly (string | { agentId: string })[] }, nameOf: (agentId: string) => string): string {
  return room.title || room.members.map((member) => nameOf(typeof member === "string" ? member : member.agentId)).join(", ");
}
