/**
 * A number's held files (`held.ts`): what the daemon has not asked for yet, kept in the number's own folder so a restart
 * keeps it, encrypted as the login is, and let go by its time and by the newest kept.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proto } from "@whiskeysockets/baileys";
import { HELD_FOR_MS, HELD_MAX, HeldFiles, heldRef } from "../src/held.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wa-held-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const KEY = new Uint8Array(32).fill(7);
/** A message as Baileys hands it up: WhatsApp's protobuf object, whose JSON turns its bytes into text. */
const message = (id: string) => proto.WebMessageInfo.fromObject({ key: { remoteJid: "628111@s.whatsapp.net", id, fromMe: false }, message: { imageMessage: { mimetype: "image/jpeg", mediaKey: new Uint8Array([1, 2, 3, 250]) } } }) as never;
/** A ref as `heldRef` makes one, with an end that is the same each time. */
const ref = (id: string) => `${id}-0a1b2c3d`;
const files = () => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".enc")) : []);

test("held, then read back by a new start on the same folder: the message whole, its key's bytes too", () => {
  let now = 1_000_000;
  const notes: string[] = [];
  const first = new HeldFiles(dir, KEY, (said) => void notes.push(said), () => now);
  first.load();
  first.hold("m1-00000abc", { message: message("m1"), at: now, mimeType: "image/jpeg", fileName: "a.jpg" });
  expect(files()).toHaveLength(1);
  // What is on disk is not the message in clear: the key that opens the photo is not readable there.
  expect(readFileSync(join(dir, files()[0]!)).includes(Buffer.from("imageMessage"))).toBe(false);

  now += 60_000;
  const second = new HeldFiles(dir, KEY, (said) => void notes.push(said), () => now);
  second.load();
  const back = second.get("m1-00000abc");
  expect(back).toMatchObject({ at: 1_000_000, mimeType: "image/jpeg", fileName: "a.jpg" });
  // Its key read back as bytes, not as text: the request to the sender's phone for an aged file hashes those bytes.
  const key = (back!.message as { message: { imageMessage: { mediaKey: unknown } } }).message.imageMessage.mediaKey;
  expect(key instanceof Uint8Array).toBe(true);
  expect(Buffer.from(key as Uint8Array)).toEqual(Buffer.from([1, 2, 3, 250]));
  // Asked for again, it is there again.
  expect(second.get("m1-00000abc")).toBeDefined();
  expect(notes).toEqual([]);
});

test("past its time it is let go, in memory and on disk, and a start does not read it back", () => {
  let now = 5_000_000;
  const held = new HeldFiles(dir, KEY, () => {}, () => now);
  held.load();
  held.hold(ref("old"), { message: message("old"), at: now, mimeType: "image/jpeg" });
  now += HELD_FOR_MS + 1;
  expect(new HeldFiles(dir, KEY, () => {}, () => now).get(ref("old"))).toBeUndefined();
  const restarted = new HeldFiles(dir, KEY, () => {}, () => now);
  restarted.load();
  expect(restarted.get(ref("old"))).toBeUndefined();
  expect(files()).toEqual([]);
  // And one still in its time when asked, gone when its time is up.
  held.hold(ref("new"), { message: message("new"), at: now, mimeType: "image/jpeg" });
  expect(held.get(ref("new"))).toBeDefined();
  now += HELD_FOR_MS + 1;
  expect(held.get(ref("new"))).toBeUndefined();
  expect(files()).toEqual([]);
});

test("the newest are kept: past the most, the oldest goes, from disk too", () => {
  const now = 9_000_000;
  const held = new HeldFiles(dir, KEY, () => {}, () => now);
  held.load();
  for (let n = 0; n <= HELD_MAX; n++) held.hold(ref(`m${n}`), { message: message(`m${n}`), at: now, mimeType: "image/jpeg" });
  expect(held.size).toBe(HELD_MAX);
  expect(held.get(ref("m0"))).toBeUndefined();
  expect(held.get(ref(`m${HELD_MAX}`))).toBeDefined();
  expect(files()).toHaveLength(HELD_MAX);
});

test("a file another login's key wrote, or a half-written one, is said and let go; the rest are read", () => {
  const now = 2_000_000;
  const held = new HeldFiles(dir, KEY, () => {}, () => now);
  held.load();
  held.hold(ref("good"), { message: message("good"), at: now, mimeType: "image/jpeg" });
  new HeldFiles(dir, new Uint8Array(32).fill(9), () => {}, () => now).hold(ref("other"), { message: message("other"), at: now, mimeType: "image/jpeg" });
  writeFileSync(join(dir, `${ref("half")}.enc`), "not a sealed file");
  writeFileSync(join(dir, `${ref("cut")}.enc.tmp`), "a write a crash cut off");
  const notes: string[] = [];
  const restarted = new HeldFiles(dir, KEY, (said) => void notes.push(said), () => now);
  restarted.load();
  expect(restarted.get(ref("good"))).toBeDefined();
  expect(restarted.get(ref("other"))).toBeUndefined();
  expect(notes).toEqual(["a held file could not be read back, and is let go", "a held file could not be read back, and is let go"]);
  expect(files()).toEqual([`${ref("good")}.enc`]);
  expect(existsSync(join(dir, `${ref("cut")}.enc.tmp`))).toBe(false);
});

test("only its own files are read or let go: whatever else is in the folder stays as it is, and unsaid", () => {
  const theirs = ["cut.tmp", "keys-0a1b2c3d.enc.txt", "notes.txt", "secrets.enc"];
  for (const name of theirs) writeFileSync(join(dir, name), "theirs");
  const notes: string[] = [];
  const held = new HeldFiles(dir, KEY, (said) => void notes.push(said), () => 1);
  held.load();
  expect({ size: held.size, notes, there: readdirSync(dir).sort() }).toEqual({ size: 0, notes: [], there: theirs });
  // And a ref made for a message is one of its own, with an id or without.
  held.hold(heldRef("3EB0A1"), { message: message("3EB0A1"), at: 1, mimeType: "image/jpeg" });
  held.hold(heldRef(null), { message: message("x"), at: 1, mimeType: "image/jpeg" });
  const again = new HeldFiles(dir, KEY, () => {}, () => 1);
  again.load();
  expect(again.size).toBe(2);
});

test("through a link in the folder's place nothing is read back or let go, whatever the names there, and that is said", () => {
  const now = 3_000_000;
  const elsewhere = join(dir, "backups");
  mkdirSync(elsewhere);
  // Named as a held file is, by chance: a day written as eight figures.
  for (const name of ["backup-20261225.enc", "backup-20261226.enc.tmp"]) writeFileSync(join(elsewhere, name), "theirs");
  new HeldFiles(elsewhere, KEY, () => {}, () => now).hold(ref("m1"), { message: message("m1"), at: now, mimeType: "image/jpeg" });
  symlinkSync(elsewhere, join(dir, "held"));
  const notes: string[] = [];
  const held = new HeldFiles(join(dir, "held"), KEY, (said) => void notes.push(said), () => now + HELD_FOR_MS + 1);
  held.load();
  expect({ size: held.size, notes, there: readdirSync(elsewhere).sort() }).toEqual({
    size: 0,
    notes: ["the folder for held files is a link: nothing behind it is read back or let go"],
    there: ["backup-20261225.enc", "backup-20261226.enc.tmp", `${ref("m1")}.enc`],
  });
});
