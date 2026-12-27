/**
 * Where what an agent makes in a connected app's conversation is told, and whose it is.
 *
 * Nobody reads that conversation but the app, and nothing an app writes is its person's yes. So a mission drafted there
 * and an automation proposed there are put in front of that person, in their own chat and with the app named: the card
 * they start it from goes where the one who may press it is.
 */

export interface AppPlace {
  /** Whose app it is, as People writes the account the conversation was opened for. */
  owner: string;
  /** The app, by the name its person gave it. */
  app: string;
  /** Their own chat, by the id the platform gives it, and who they are there. Null with none on a connection that is up. */
  chat: { gatewayId: string; chatId: string; senderId: string } | null;
}

/** The place for a conversation, or null for one that is no app's. */
export type PlaceForApp = (at: { gatewayId: string; chatId: string }) => AppPlace | null;
