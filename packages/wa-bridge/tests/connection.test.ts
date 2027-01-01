/**
 * A connection started again after a stop, and two connections side by side — `src/connection.ts`.
 *
 * In the daemon the bridge is a module that stays loaded, and the gateway restarts a bridge that gave up with
 * `shutdown` and a new `hello`. `shutdown` set `stopping`, and `start` never cleared it, so the restarted bridge opened
 * nothing: live, WhatsApp took no message from an internet drop until the daemon restarted (2026-10-21).
 *
 * Run in its own process (`fixtures/restart.ts`): it stands Baileys in for the whole module graph.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wa-restart-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

test("a bridge started after a stop opens a socket again", () => {
  const run = spawnSync(process.execPath, [join(import.meta.dir, "fixtures/restart.ts"), dir], {
    encoding: "utf8",
    timeout: 30_000,
  });
  expect(run.status).toBe(0);
  const last = run.stdout.trim().split("\n").at(-1) ?? "";
  const { first, total, versions } = JSON.parse(last) as { first: number; total: number; versions: number[][] };
  expect(first).toBe(1);
  expect(total).toBe(2);
  // Each opened as the version WhatsApp's own page named, not the older one the library's repository held.
  expect(versions).toEqual([[2, 3000, 7], [2, 3000, 7]]);
}, 30_000);

/**
 * Two numbers in one daemon. The connection's state was the module's, so a second number would have shared the
 * socket, the login and the count that says which socket's events still matter: one number reconnecting would have
 * left the other deaf, and one unlinked would have deleted nothing or the wrong thing. Run in its own process
 * (`fixtures/side-by-side.ts`), with a stand-in for each socket Baileys would have opened.
 */
test("two connections side by side: a message, a photo, a reconnect, a refusal, a logout and a stop of one leave the other as it was", () => {
  const [shop, home] = [join(dir, "shop"), join(dir, "home")];
  const run = spawnSync(process.execPath, [join(import.meta.dir, "fixtures/side-by-side.ts"), shop, home], { encoding: "utf8", timeout: 30_000 });
  expect(run.status).toBe(0);
  const seen = JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "{}") as Record<string, unknown>;
  expect(seen).toEqual({
    // Started in the same moment, each opens its socket.
    startedTogether: 2,
    // A login each, and a socket each.
    ownLogins: true,
    socketsAtStart: 2,
    // One signs in: its channel says so, the other's says nothing and it is not signed in for it.
    shopSignedIn: { shop: ["ready", "status:connected"], home: [], linked: [true, false] },
    aMessage: { shop: ["message:for the shop"], home: [] },
    // From one of the install's own addresses: the daemon's words by their id, a person's on that phone without it.
    ownWords: ["from the other number:true", "typed on its phone:false"],
    ownSendKept: true,
    // A voice note and a round video note are their sender speaking; a song they picked is a file.
    recorded: ["audio:true", "audio:false", "video:true"],
    // A sticker that moves is saved as the picture it begins with: one file a model can be shown, whoever it is.
    aSticker: { kind: "image", named: "sticker.webp", saved: "webp", frames: 0, begins: "RIFF", bytes: 66 },
    bothSaved: [true, true],
    // One reconnects on a socket of its own; the other's socket is not ended and still hands its messages up.
    aReconnect: { reconnected: true, shop: ["status:connecting"], home: ["message:for the home, after the shop reconnected"], shopsOldSocketEnded: true, homesSocketEnded: false, homeLinked: true },
    // A photo for each is kept under its own login's folder, whichever connected last.
    // Held, not downloaded, until asked for; then saved in its own number's folder. Asked again (a second agent
    // answering the same message), it is downloaded again; and a connection started again on the same folder, as after
    // a restart, still holds it: the held message is written there, encrypted, one file.
    aPhotoEach: {
      shops: { before: "", where: "the shop's folder", again: "fetched twice, to a file of its own", afterRestart: "fetched", onDisk: 1 },
      homes: { before: "", where: "the home's folder", again: "fetched twice, to a file of its own", afterRestart: "fetched", onDisk: 1 },
    },
    // What a fetch left in the media folder a day ago goes at start; today's stays, and so does a file no fetch named.
    leftFilesSwept: { old: false, today: true, somebodys: true },
    // Five photos fetched together: two downloads at a time, each file written whole as its bytes arrived.
    aBurst: { fetched: 5, atOnce: 2, whole: true },
    // Both told to restart in the same moment: each reconnects, on a timer and a count of tries of its own.
    bothAtOnce: { bothReconnected: true, aSocketEach: true, shopWaited: ["try 1 in 1000 ms"], homeWaited: ["try 1 in 1000 ms"] },
    // One is refused by WhatsApp: it says so and stops, its login kept; the other is as it was.
    aRefusal: { shop: ["session_expired", "status:disconnected"], home: [], homeLinked: true, homesSocketEnded: false, shopsLoginKept: true },
    // One is unlinked: its own login is deleted, and no other's.
    aLogout: { shopsLogin: false, homesLogin: true, homeLinked: true },
    // One is stopped: the other still takes a message, and still reconnects when it is told to.
    aStop: { home: ["message:for the home, after the shop stopped", "status:connecting"], homeReconnected: true, onItsOwnLogin: true, sockets: 6 },
    // Stopped while its connect waits for the version: nothing is opened once the answer comes, and nothing is said.
    stoppedWhileConnecting: { socketsOpened: 0, linked: false, said: [] },
    // The groups it is in, asked once it is linked; then one joined and one it was removed from, each said whole. A
    // change to another's place in a group leaves them as they are, and is said as that person's.
    // Its login cannot be written: said, as this number's, and no rejection left for the daemon to catch.
    aSaveThatFails: { said: ["could not save the session's credentials"], unhandled: 0 },
    itsGroups: {
      fetched: ["groups:g-family@g.us,g-shop@g.us"],
      after: ["groups:g-family@g.us,g-new@g.us,g-shop@g.us", "groups:g-new@g.us,g-shop@g.us", "participants:remove:g-shop@g.us:628999@s.whatsapp.net"],
    },
    // A day-old file it cannot remove from its media folder: said, and it connects all the same.
    aSweepThatFails: { said: ["old files in the media folder could not be removed"], socketsOpened: 1 },
    // Its media folder a link to somebody's: a file there with a name and an age such as a fetched one has is not swept.
    aLinkInTheMediaFolder: { theirs: true, socketsOpened: 1 },
    // Two fetches whose media folder cannot be made fail, and leave no download's place taken: the next is fetched.
    aFolderThatCannotBeMade: { failedFetches: ["failed", "failed"], fetchedAfter: "fetched" },
    // What it sent is written down after a stop and a start, and the record is kept to its day while it runs.
    itsSends: { writtenAfterRestart: true, keptToItsDay: true },
    // The version it signed in as is kept in its folder. Closed later for that version: the row is told what that is,
    // and the try after asks again and opens as another, the page's and the kept one being the one just refused.
    aVersionRefused: {
      kept: "[2,3000,1]",
      said: ["connecting: WhatsApp no longer accepts the app version this connected as. The next try connects as another."],
      triedAgain: true,
      askedAgain: 1,
      openedAs: ["2.3000.1", "2.3000.2"],
    },
  });
}, 30_000);

/**
 * A message sent while the number was not connected (a restart, an update, a dropped link) is delivered by WhatsApp
 * once, with its receipt given, as `append` and not `notify`. Left there, its sender saw two ticks and got nothing.
 */
test("what was sent while the number was not connected is handed up with the time it was sent, and nothing that is not somebody writing", () => {
  const run = spawnSync(process.execPath, [join(import.meta.dir, "fixtures/offline.ts"), dir], { encoding: "utf8", timeout: 30_000 });
  expect(run.status).toBe(0);
  expect(JSON.parse(run.stdout.trim().split("\n").at(-1) ?? "[]")).toEqual([
    { id: "A1", text: "sent during the restart", timestamp: 1_700_000_000_000, quoted: "sent during the restart" },
    { id: "A5", text: "sent now", timestamp: 1_700_000_000_000, quoted: "sent now" },
  ]);
}, 30_000);
