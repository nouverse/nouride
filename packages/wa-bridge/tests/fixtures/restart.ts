/**
 * The bridge's connection hosted the way the daemon hosts it: one module, started, stopped, and started again —
 * run as its own process by `connection.test.ts`, because it replaces Baileys for the whole module graph and a test
 * run is one process.
 *
 * Prints the sockets opened and the version each was opened as, as JSON on the last line.
 */

import { mock } from "bun:test";
import * as baileys from "@whiskeysockets/baileys";

let opened = 0;
const versions: unknown[] = [];
mock.module("@whiskeysockets/baileys", () => ({
  ...baileys,
  // Two answers that differ, as on the day the library's repository was behind WhatsApp: its own is the one to open as.
  fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 7], isLatest: true }),
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 1], isLatest: true }),
  default: (config: { version?: unknown }) => {
    opened += 1;
    versions.push(config.version);
    return { ev: { on: () => {}, removeAllListeners: () => {} }, end: () => {}, user: undefined };
  },
}));

const { Connection } = await import("../../src/connection.ts");
const { speaker } = await import("../../src/say.ts");
const connection = new Connection(speaker({ write: () => {}, exit: () => {} }, ""));

const dir = process.argv[2]!;
const key = "a".repeat(64);

await connection.start(dir, key);
const first = opened;
// What the in-process host does when the gateway restarts a bridge: `shutdown`, then a new `hello`.
connection.stop();
await connection.start(dir, key);
connection.stop();

console.log(JSON.stringify({ first, total: opened, versions }));
