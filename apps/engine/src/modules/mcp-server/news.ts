/**
 * What happens here that an app is told of as it does, where it keeps a stream open to hear (`web/mcp/listening.ts`): an
 * agent ended its turn in a conversation of the app's, a question waits for its person, a mission stands otherwise.
 *
 * It says that there is something to read, and never more than a read would. What of it a connection may know is each
 * permission's own to decide (`ToolGroup.news`), as that connection stands at the moment. Nothing is kept for one that
 * was not listening: it reads how things stand when it is back.
 */

/** The conversation something happened in. */
export interface Place {
  gatewayId: string;
  chatId: string;
}

export type Happened =
  /** A turn ended, however it did. */
  | { kind: "turn"; turn: string; at: Place }
  /** A question was put to a person: a call waits for their yes. */
  | { kind: "question"; id: string; at: Place }
  /** A mission stands otherwise than it did. */
  | { kind: "mission"; id: string };

/** Hear of each as it happens, until the function this returns is called (`boot/app-news.ts`). */
export type Happenings = (hear: (happened: Happened) => void) => () => void;

/** How much something matters, the least first, in the words MCP has for it (`logging/setLevel`). */
export const LEVELS = ["debug", "info", "notice", "warning", "error", "critical", "alert", "emergency"] as const;
export type Level = (typeof LEVELS)[number];

/** One thing an app is told: in words, for whoever reads its log, and as data, under the names a read gives it. */
export interface News {
  level: Level;
  data: { event: "conversation" | "approval" | "mission"; text: string } & Record<string, unknown>;
}
