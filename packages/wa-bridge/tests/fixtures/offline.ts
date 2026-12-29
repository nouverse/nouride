/**
 * What Baileys hands over for the time a number was not connected, run as its own process by `connection.test.ts`,
 * since it stands Baileys in for the whole module graph. Prints what reached the channel, as JSON on the last line.
 */

import { mock } from "bun:test";
import * as baileys from "@whiskeysockets/baileys";

const listeners = new Map<string, (payload: unknown) => void>();
mock.module("@whiskeysockets/baileys", () => ({
  ...baileys,
  fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1], isLatest: true }),
  default: () => ({
    ev: { on: (name: string, listener: (payload: unknown) => void) => listeners.set(name, listener), removeAllListeners: (name: string) => listeners.delete(name) },
    end: () => {},
    user: { id: "628000000001:1@s.whatsapp.net" },
    groupFetchAllParticipating: async () => ({}),
  }),
}));

const { Connection } = await import("../../src/connection.ts");
const { eventually } = await import("../wait.ts");

const heard: { id?: string; text?: string; timestamp?: number }[] = [];
const connection = new Connection({
  emit: (event) => void (event.type === "message" && heard.push({ id: event.id, text: event.text, timestamp: event.timestamp })),
  note: () => {},
  exit: (code) => {
    throw new Error(`asked to exit with ${code}`);
  },
});
await connection.start(process.argv[2]!, "a".repeat(64));
listeners.get("connection.update")!({ connection: "open" });

const from = (remoteJid: string, id: string, text: string, fromMe = false) => ({ key: { remoteJid, id, fromMe }, message: { conversation: text }, messageTimestamp: 1_700_000_000 });
listeners.get("messages.upsert")!({
  type: "append",
  messages: [
    from("628111@s.whatsapp.net", "A1", "sent during the restart"),
    from("628111@s.whatsapp.net", "A2", "typed on the number's own phone", true),
    from("120363000000000001@newsletter", "A3", "a channel's post"),
    from("status@broadcast", "A4", "a status"),
  ],
});
// The last, and one the bridge takes: what came before it has been handed up or left.
listeners.get("messages.upsert")!({ type: "notify", messages: [from("628111@s.whatsapp.net", "A5", "sent now")] });
await eventually(() => heard.some((event) => event.id === "A5"), 10_000);
connection.stop();
console.log(JSON.stringify(heard.map((event) => ({ ...event, quoted: connection.quoted("628111@s.whatsapp.net", event.id!)?.message?.conversation }))));
process.exit(0);
