/**
 * Two connections in one process, as a daemon with two WhatsApp numbers holds them: run as its own process by
 * `connection.test.ts`, because it stands Baileys in for the whole module graph and a test run is one process.
 *
 * Each socket Baileys would have opened is a stand-in whose events the script fires by hand: signed in, a message, a
 * photo, a close that asks for a restart, a 401, a save of its credentials. Each connection speaks to a stand-in of its
 * own too, which keeps its events and what it says of each reconnect. One number is put through each of them, then
 * unlinked and stopped, and after each the other is looked at: still signed in, its socket not ended, its listeners
 * still counting, its login still on disk, and its channel holding only its own events.
 *
 * Prints what was seen at each step, as JSON on the last line.
 */

import { mock } from "bun:test";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as baileys from "@whiskeysockets/baileys";
import { sleep } from "../wait.ts";

interface StandIn {
  listeners: Map<string, (payload: unknown) => void>;
  auth: unknown;
  /** The version it was opened as. */
  version: string;
  ended: boolean;
  loggedOut: boolean;
  fire(name: string, payload: unknown): void;
}

const sockets: StandIn[] = [];
/** Where a step holds the network's answer for the version, as a slow network does: open until it is let go. */
let versionHeld: Promise<void> | null = null;
/** The times the version was asked for: once for each socket opened, a number's first and every one after it. */
let versionAsks = 0;
/** Downloads running at once, and the most there were. */
const downloads = { live: 0, most: 0 };
/** A sticker of two frames, as WhatsApp serves one. */
const movingSticker = Buffer.from("UklGRrwAAABXRUJQVlA4WAoAAAASAAAAEwAAEwAAQU5JTQYAAAAAAAAAAABBTk1GRgAAAAAAAAIAAA0AAAwAAGQAAANWUDhMLQAAAC8NAAMQDzAewz0e8x/wUBMASMP2JAJR7N+CCJzuzw4R/Y/kasNPvP6fGF4tGQBBTk1GQgAAAAIAAAIAAAwAAAwAAGQAAABWUDhMKgAAAC8MAAMQDzCgQzE88x/wUBIAaMNHEoH+7ZDsq3WI6H8UNm+/8fK/sb25EA==", "base64");
/** The groups a socket's number is in, where a step says; elsewhere the ask is never answered, as a slow network's. */
let groupsOfNumber: Record<string, unknown> | null = null;
mock.module("@whiskeysockets/baileys", () => ({
  ...baileys,
  fetchLatestWaWebVersion: async () => {
    versionAsks += 1;
    if (versionHeld) await versionHeld;
    return { version: [2, 3000, 1], isLatest: true };
  },
  // Another version than the page's, as the library's repository holds on most days.
  fetchLatestBaileysVersion: async () => ({ version: [2, 3000, 2], isLatest: true }),
  // A photo's bytes, as Baileys would have fetched them: a stream of them, a step apart, counted while they run.
  downloadMediaMessage: async (message: { message?: { stickerMessage?: unknown } }) =>
    (async function* () {
      if (message.message?.stickerMessage) {
        yield movingSticker;
        return;
      }
      downloads.live += 1;
      downloads.most = Math.max(downloads.most, downloads.live);
      await sleep(20);
      yield Buffer.from("a photo's ");
      yield Buffer.from("bytes");
      downloads.live -= 1;
    })(),
  default: (config: { auth: unknown; version: number[] }) => {
    const listeners = new Map<string, (payload: unknown) => void>();
    const standIn: StandIn = { listeners, auth: config.auth, version: config.version.join("."), ended: false, loggedOut: false, fire: (name, payload) => listeners.get(name)?.(payload) };
    sockets.push(standIn);
    return {
      ev: { on: (name: string, listener: (payload: unknown) => void) => listeners.set(name, listener), removeAllListeners: (name: string) => listeners.delete(name) },
      end: () => void (standIn.ended = true),
      logout: async () => void (standIn.loggedOut = true),
      groupFetchAllParticipating: () => (groupsOfNumber ? Promise.resolve(groupsOfNumber) : new Promise(() => {})),
      user: { id: `62800000000${sockets.length}:1@s.whatsapp.net` },
    };
  },
}));

const { Connection } = await import("../../src/connection.ts");
const { eventually } = await import("../wait.ts");

const [shopDir, homeDir] = [process.argv[2]!, process.argv[3]!];
const key = "a".repeat(64);

/** A connection with the events it handed up, by type, and what it noted of its reconnects. */
function number() {
  const events: { type: string; status?: string; text?: string; reason?: string; media?: { path: string; kind?: string; held?: string; recorded?: true; fileName?: string }; ids?: string[]; action?: string; chatId?: string; people?: { id: string }[] }[] = [];
  const waits: { in_ms: number; attempt: number }[] = [];
  const notes: string[] = [];
  const connection = new Connection({
    emit: (event) => void events.push(event as (typeof events)[number]),
    note: (said, detail) => void (said === "reconnecting" ? waits.push(detail as (typeof waits)[number]) : notes.push(said)),
    exit: (code) => {
      throw new Error(`a connection asked to exit with ${code}`);
    },
  });
  const said = () => events.splice(0).map((event) => (event.type === "status" ? `status:${event.status}` : event.type === "message" ? `message:${event.text}` : event.type === "groups" ? `groups:${event.ids?.join(",")}` : event.type === "participants" ? `participants:${event.action}:${event.chatId}:${event.people?.map((one) => one.id).join(",")}` : event.type));
  return { connection, events, said, notes, waited: () => waits.splice(0).map((wait) => `try ${wait.attempt} in ${wait.in_ms} ms`) };
}

const message = (text: string) => ({ type: "notify", messages: [{ key: { remoteJid: "628111@s.whatsapp.net", id: `m-${text}`, fromMe: false }, message: { conversation: text }, messageTimestamp: 1, pushName: "Budi" }] });
/** Whether it came to hold in time: a step that does not is written down as one, and the run goes on to its end. */
const came = (holds: () => boolean) => eventually(holds, 10_000).then(() => true, () => false);
/** A message is forwarded off the socket's own event, a step later: waited for by what it leaves on the channel. */
const heard = (of: ReturnType<typeof number>) => came(() => of.events.some((event) => event.type === "message"));
const saved = (dir: string) => existsSync(dir) && readdirSync(dir).some((name) => name === "creds.enc");
const photo = { type: "notify", messages: [{ key: { remoteJid: "628111@s.whatsapp.net", id: "m-photo", fromMe: false }, message: { imageMessage: { mimetype: "image/jpeg", caption: "a photo" } }, messageTimestamp: 2, pushName: "Budi" }] };
const closedToRestart = { connection: "close", lastDisconnect: { error: { output: { statusCode: 515 } } } };
/** The newest socket opened on a login: a number's own, whichever order the two reconnected in. */
const newestOn = (auth: unknown) => sockets.findLast((socket) => socket.auth === auth)!;

// ── two started in the same moment each open a socket: one's connect in progress does not hold the other's back
const [first, second] = [number(), number()];
await Promise.all([first.connection.start(`${shopDir}-together`, key), second.connection.start(`${homeDir}-together`, key)]);
const seen: Record<string, unknown> = { startedTogether: sockets.length };
first.connection.stop();
second.connection.stop();
sockets.length = 0;

const shop = number();
const home = number();
// A file a fetch left in the media folder two days ago, nobody to read it, and one of today's.
mkdirSync(join(shopDir, "media"), { recursive: true });
const [left, today] = [`${crypto.randomUUID()}.jpg`, `${crypto.randomUUID()}.jpg`];
writeFileSync(join(shopDir, "media", today), "new");
// And one as old that no fetch named: somebody's, in a folder they gave the number.
for (const name of [left, "holiday.jpg"]) {
  writeFileSync(join(shopDir, "media", name), "old");
  utimesSync(join(shopDir, "media", name), new Date(Date.now() - 2 * 86_400_000), new Date(Date.now() - 2 * 86_400_000));
}
await shop.connection.start(shopDir, key);
seen.leftFilesSwept = { old: existsSync(join(shopDir, "media", left)), today: existsSync(join(shopDir, "media", today)), somebodys: existsSync(join(shopDir, "media", "holiday.jpg")) };
await home.connection.start(homeDir, key);
const [shopFirst, homeSocket] = [sockets[0]!, sockets[1]!];
Object.assign(seen, { ownLogins: shopFirst.auth !== homeSocket.auth, socketsAtStart: sockets.length });

// ── signed in, one after the other
shopFirst.fire("connection.update", { connection: "open" });
seen.shopSignedIn = { shop: shop.said(), home: home.said(), linked: [shop.connection.isLinked(), home.connection.isLinked()] };
homeSocket.fire("connection.update", { connection: "open" });
home.said();

// ── a message for one
shopFirst.fire("messages.upsert", message("for the shop"));
await heard(shop);
seen.aMessage = { shop: shop.said(), home: home.said() };
// The daemon's own words from another of its numbers, by the id it chose before sending (`sent-here.ts`), and a
// person's, from the same address: only the first is marked.
const ownId = shop.connection.idToSend();
shopFirst.fire("messages.upsert", { type: "notify", messages: [{ key: { remoteJid: "628222@s.whatsapp.net", id: ownId, fromMe: false }, message: { conversation: "from the other number" }, messageTimestamp: 3, pushName: "Nora" }] });
shopFirst.fire("messages.upsert", { type: "notify", messages: [{ key: { remoteJid: "628222@s.whatsapp.net", id: "typed-on-the-phone", fromMe: false }, message: { conversation: "typed on its phone" }, messageTimestamp: 4, pushName: "Nora" }] });
await came(() => shop.events.filter((event) => event.type === "message").length === 2);
// Written down in the number's own folder too, for the next start to read back.
seen.ownSendKept = await came(() => existsSync(join(shopDir, "sent-ids")) && readFileSync(join(shopDir, "sent-ids"), "utf8").includes(` ${ownId}\n`));
seen.ownWords = shop.events.splice(0).filter((event) => event.type === "message").map((event) => `${event.text}:${(event as { sentHere?: boolean }).sentHere === true}`);

// ── each saves its own credentials
shopFirst.fire("creds.update", {});
homeSocket.fire("creds.update", {});
await came(() => saved(shopDir) && saved(homeDir));
seen.bothSaved = [saved(shopDir), saved(homeDir)];

// ── one is told to restart, and reconnects: the other's socket and listeners are as they were
shopFirst.fire("connection.update", closedToRestart);
const reconnected = await came(() => sockets.length === 3);
homeSocket.fire("messages.upsert", message("for the home, after the shop reconnected"));
await heard(home);
seen.aReconnect = { reconnected, shop: shop.said(), home: home.said(), shopsOldSocketEnded: shopFirst.ended, homesSocketEnded: homeSocket.ended, homeLinked: home.connection.isLinked() };

// ── a photo for the one that reconnected is kept in its own folder
newestOn(shopFirst.auth).fire("connection.update", { connection: "open" });
shop.said();
newestOn(shopFirst.auth).fire("messages.upsert", photo);
await heard(shop);
homeSocket.fire("messages.upsert", photo);
await heard(home);
/**
 * The photo held, not downloaded, then asked for by its ref: where it lands, whether it was on disk before, whether it is
 * there for a second agent asking, and whether a connection started again on the same folder (a restart) still has it.
 */
const keptIn = async (of: typeof shop, folder: string) => {
  const media = of.events.splice(0).find((event) => event.type === "message")?.media;
  const before = media?.path ?? "";
  const path = media?.held ? await of.connection.fetchMedia(media.held) : "";
  const where = path.startsWith(`${shopDir}/`) ? "the shop's folder" : path.startsWith(`${homeDir}/`) ? "the home's folder" : `elsewhere: ${path}`;
  const again = media?.held ? await of.connection.fetchMedia(media.held).then((second) => (second !== path ? "fetched twice, to a file of its own" : "the same file"), (err: Error) => err.message) : "";
  const restarted = number().connection;
  await restarted.start(folder, key);
  const afterRestart = media?.held ? await restarted.fetchMedia(media.held).then(() => "fetched", (err: Error) => err.message) : "";
  restarted.stop();
  const onDisk = existsSync(join(folder, "held")) ? readdirSync(join(folder, "held")).filter((name) => name.endsWith(".enc")).length : 0;
  return { before, where, again, afterRestart, onDisk };
};
const shopsSockets = sockets.length;
seen.aPhotoEach = { shops: await keptIn(shop, shopDir), homes: await keptIn(home, homeDir) };
// A burst of five photos fetched together: two downloads at a time, each written whole.
for (let n = 0; n < 5; n++) newestOn(shopFirst.auth).fire("messages.upsert", { ...photo, messages: [{ ...photo.messages[0]!, key: { ...photo.messages[0]!.key, id: `m-burst-${n}` } }] });
await came(() => shop.events.filter((event) => event.type === "message").length === 5);
const refs = shop.events.splice(0).flatMap((event) => (event.type === "message" && event.media?.held ? [event.media.held] : []));
downloads.most = 0;
const burst = await Promise.all(refs.map((ref) => shop.connection.fetchMedia(ref)));
seen.aBurst = { fetched: burst.length, atOnce: downloads.most, whole: burst.every((path) => readFileSync(path, "utf8") === "a photo's bytes") };
// The two restarted connections opened sockets of their own: put away, so the count below is the run's own.
sockets.length = shopsSockets;
shop.waited();

// ── a voice note, a song and a round video note for one: which of them were recorded as they were sent is handed up
const sound = (id: string, content: Record<string, unknown>) => ({ key: { remoteJid: "628111@s.whatsapp.net", id, fromMe: false }, message: content, messageTimestamp: 5, pushName: "Budi" });
const recordings = [sound("m-voice", { audioMessage: { mimetype: "audio/ogg", ptt: true } }), sound("m-song", { audioMessage: { mimetype: "audio/mpeg" } }), sound("m-round", { ptvMessage: { mimetype: "video/mp4" } })];
newestOn(shopFirst.auth).fire("messages.upsert", { type: "notify", messages: recordings });
await came(() => shop.events.filter((event) => event.type === "message").length === 3);
seen.recorded = shop.events.splice(0).filter((event) => event.type === "message").map((event) => `${event.media?.kind}:${event.media?.recorded === true}`);

// ── a sticker that moves, fetched: the picture it begins with, whole, under a picture's name
newestOn(shopFirst.auth).fire("messages.upsert", { type: "notify", messages: [sound("m-sticker", { stickerMessage: { mimetype: "image/webp", isAnimated: true } })] });
await heard(shop);
const stickers = shop.events.splice(0).find((event) => event.type === "message")?.media;
const sticker = await shop.connection.fetchMedia(stickers?.held ?? "").then((path) => ({ path, bytes: readFileSync(path) }), () => ({ path: "", bytes: Buffer.alloc(0) }));
seen.aSticker = { kind: stickers?.kind, named: stickers?.fileName, saved: sticker.path.split(".").at(-1), frames: sticker.bytes.toString("latin1").split("ANMF").length - 1, begins: sticker.bytes.subarray(0, 4).toString(), bytes: sticker.bytes.byteLength };

// ── both are told to restart at once: each reconnects, on its own timer
newestOn(shopFirst.auth).fire("connection.update", closedToRestart);
homeSocket.fire("connection.update", closedToRestart);
const bothReconnected = await came(() => sockets.length === 5);
const [shopNow, homeNow] = [newestOn(shopFirst.auth), newestOn(homeSocket.auth)];
seen.bothAtOnce = { bothReconnected, aSocketEach: shopNow !== homeNow && sockets.indexOf(shopNow) >= 3 && sockets.indexOf(homeNow) >= 3, shopWaited: shop.waited(), homeWaited: home.waited() };
shopNow.fire("connection.update", { connection: "open" });
homeNow.fire("connection.update", { connection: "open" });
shop.said();
home.said();

// ── one is refused by WhatsApp (401): it says so and stops alone
shopNow.fire("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 401 } } } });
seen.aRefusal = { shop: shop.said(), home: home.said(), homeLinked: home.connection.isLinked(), homesSocketEnded: homeNow.ended, shopsLoginKept: saved(shopDir) };

// ── one is unlinked: its login is deleted, the other's is not
await shop.connection.logout();
seen.aLogout = { shopsLogin: saved(shopDir), homesLogin: saved(homeDir), homeLinked: home.connection.isLinked() };

// ── one is stopped: the other still takes a message, and still reconnects when it is told to
shop.connection.stop();
homeNow.fire("messages.upsert", message("for the home, after the shop stopped"));
await heard(home);
const before = sockets.length;
homeNow.fire("connection.update", closedToRestart);
const homeReconnected = await came(() => sockets.length === before + 1);
seen.aStop = { home: home.said(), homeReconnected, onItsOwnLogin: newestOn(homeSocket.auth) === sockets.at(-1), sockets: sockets.length };

home.connection.stop();

// ── stopped while its connect waits on the network for the version: once the answer comes, no socket is opened
const late = number();
let answer!: () => void;
versionHeld = new Promise<void>((resolve) => (answer = resolve));
const countBefore = sockets.length;
const connecting = late.connection.start(`${homeDir}-late`, key);
await came(() => existsSync(`${homeDir}-late`));
late.connection.stop();
answer();
await connecting;
versionHeld = null;
// A turn of the loop for anything the connect would still do once resumed.
await new Promise((resolve) => setImmediate(resolve));
seen.stoppedWhileConnecting = { socketsOpened: sockets.length - countBefore, linked: late.connection.isLinked(), said: late.said() };

// ── the groups a number is in: asked once it is linked, then kept by the joins and leaves WhatsApp reports of it
const grouped = number();
groupsOfNumber = { "g-shop@g.us": {}, "g-family@g.us": {} };
await grouped.connection.start(`${homeDir}-groups`, key);
const groupSocket = sockets.at(-1)!;
groupSocket.fire("connection.update", { connection: "open" });
await came(() => grouped.events.some((event) => event.type === "groups"));
const fetchedGroups = grouped.said().filter((line) => line.startsWith("groups:"));
groupSocket.fire("groups.upsert", [{ id: "g-new@g.us", subject: "a new one" }]);
// Its own number removed from one, then somebody else removed from another: the first changes the groups it is in,
// the second is said as that person's going.
groupSocket.fire("group-participants.update", { id: "g-family@g.us", author: "x@s.whatsapp.net", participants: [{ id: `62800000000${sockets.length}@s.whatsapp.net` }], action: "remove" });
groupSocket.fire("group-participants.update", { id: "g-shop@g.us", author: "x@s.whatsapp.net", participants: [{ id: "628999@s.whatsapp.net" }], action: "remove" });
seen.itsGroups = { fetched: fetchedGroups, after: grouped.said() };

// ── its login cannot be written: the save's failure is said, as this number's, and nothing is left unhandled
const unhandled: string[] = [];
process.on("unhandledRejection", (err) => void unhandled.push(String(err)));
chmodSync(`${homeDir}-groups`, 0o500);
groupSocket.fire("creds.update", {});
await came(() => grouped.notes.includes("could not save the session's credentials") || unhandled.length > 0);
chmodSync(`${homeDir}-groups`, 0o700);
seen.aSaveThatFails = { said: grouped.notes.filter((line) => line.startsWith("could not save")), unhandled: unhandled.length };
grouped.connection.stop();
groupsOfNumber = null;

// ── a media folder whose old files cannot be removed: said, and the number connects all the same
const swept = number();
const sweepDir = `${homeDir}-sweep`;
mkdirSync(join(sweepDir, "media"), { recursive: true });
writeFileSync(join(sweepDir, "media", left), "old");
utimesSync(join(sweepDir, "media", left), new Date(Date.now() - 2 * 86_400_000), new Date(Date.now() - 2 * 86_400_000));
chmodSync(join(sweepDir, "media"), 0o500);
const socketsBeforeSweep = sockets.length;
await swept.connection.start(sweepDir, key).catch((err: Error) => void swept.notes.push(err.message));
chmodSync(join(sweepDir, "media"), 0o700);
seen.aSweepThatFails = { said: swept.notes.filter((line) => line.startsWith("old files")), socketsOpened: sockets.length - socketsBeforeSweep };
swept.connection.stop();

// ── a media folder that is a link to somebody's: a file there named as a fetched one is, and as old, stays
const lentDir = `${homeDir}-lent`;
const theirs = `${homeDir}-theirs`;
for (const made of [lentDir, theirs]) mkdirSync(made, { recursive: true });
writeFileSync(join(theirs, left), "somebody's");
utimesSync(join(theirs, left), new Date(Date.now() - 2 * 86_400_000), new Date(Date.now() - 2 * 86_400_000));
symlinkSync(theirs, join(lentDir, "media"));
const lent = number();
const socketsBeforeLent = sockets.length;
await lent.connection.start(lentDir, key);
seen.aLinkInTheMediaFolder = { theirs: existsSync(join(theirs, left)), socketsOpened: sockets.length - socketsBeforeLent };
lent.connection.stop();

// ── a fetch whose media folder cannot be made fails alone: it keeps no download's place from the fetches after it
const holder = number();
const unmadeDir = `${homeDir}-unmade`;
await holder.connection.start(unmadeDir, key);
sockets.at(-1)!.fire("connection.update", { connection: "open" });
sockets.at(-1)!.fire("messages.upsert", photo);
await heard(holder);
const heldRef = holder.events.find((event) => event.type === "message")?.media?.held ?? "";
holder.connection.stop();
// Started again on the folder with a file where its media folder goes: each fetch tries to make it, and cannot.
rmSync(join(unmadeDir, "media"), { recursive: true, force: true });
writeFileSync(join(unmadeDir, "media"), "not a folder");
const unmade = number();
await unmade.connection.start(unmadeDir, key).catch(() => undefined);
const failedFetches = await Promise.all([unmade.connection.fetchMedia(heldRef), unmade.connection.fetchMedia(heldRef)].map((fetch) => fetch.then(() => "fetched", () => "failed")));
rmSync(join(unmadeDir, "media"));
let fetchedAfter = "still waiting for a download's place";
void unmade.connection.fetchMedia(heldRef).then(() => (fetchedAfter = "fetched"), (err: Error) => (fetchedAfter = err.message));
await came(() => fetchedAfter !== "still waiting for a download's place");
seen.aFolderThatCannotBeMade = { failedFetches, fetchedAfter };
unmade.connection.stop();

// ── its record of what it sent: written to again after a stop and a start, and kept to its day while it runs
const sender = number();
const sendDir = `${homeDir}-sends`;
await sender.connection.start(sendDir, key);
sender.connection.stop();
await sender.connection.start(sendDir, key);
const sentFile = join(sendDir, "sent-ids");
const idAfterRestart = sender.connection.idToSend();
const writtenAfterRestart = await came(() => readFileSync(sentFile, "utf8").includes(` ${idAfterRestart}\n`));
// A line two days old, as a number that has run that long holds: the next keeping, a few thousand sends on, drops it.
appendFileSync(sentFile, `${Date.now() - 2 * 86_400_000} an-old-id\n`);
let lastId = "";
for (let n = 0; n < 5_000; n++) lastId = sender.connection.idToSend();
const keptToItsDay = await came(() => {
  const text = readFileSync(sentFile, "utf8");
  return text.includes(` ${lastId}\n`) && !text.includes("an-old-id");
});
seen.itsSends = { writtenAfterRestart, keptToItsDay };
sender.connection.stop();

// ── the version WhatsApp accepted is kept in the number's folder; closed later for that version, which WhatsApp
//    accepts no more, the row is told so in words and the next socket asks again and names another
const refused = number();
const refusedDir = `${homeDir}-refused`;
await refused.connection.start(refusedDir, key);
const accepted = sockets.at(-1)!;
accepted.fire("connection.update", { connection: "open" });
const keptVersion = existsSync(join(refusedDir, "client-version.json")) ? readFileSync(join(refusedDir, "client-version.json"), "utf8") : "nothing kept";
refused.events.length = 0;
const [socketsBeforeRefusal, asksBeforeRefusal] = [sockets.length, versionAsks];
accepted.fire("connection.update", { connection: "close", lastDisconnect: { error: Object.assign(new Error("Connection Failure"), { output: { statusCode: 405 } }) } });
const triedAgain = await came(() => sockets.length === socketsBeforeRefusal + 1);
seen.aVersionRefused = {
  kept: keptVersion,
  said: refused.events.splice(0).map((event) => `${event.status}: ${event.reason}`),
  triedAgain,
  askedAgain: versionAsks - asksBeforeRefusal,
  openedAs: [accepted.version, sockets.at(-1)!.version],
};
refused.connection.stop();
console.log(JSON.stringify(seen));
process.exit(0);
