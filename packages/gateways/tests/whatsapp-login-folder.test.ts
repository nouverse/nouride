/**
 * A WhatsApp number's login folder (`login-folder.ts`). An old login taken out of the way for a new link: all or
 * nothing, beside itself, and what could not be removed said rather than left half done. One removed with its
 * connection: every file the bridge writes, by the bridge's own hand here, and nothing else that is in the folder by
 * then. On real folders; the ones whose permissions refuse a removal are skipped for root, which removes what it likes.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KEY_KINDS, useEncryptedAuthState } from "../../wa-bridge/src/auth.ts";
import { HeldFiles, heldRef } from "../../wa-bridge/src/held.ts";
import { clearLogin, holdsMoreThanLogin, removeWhatsAppLogin } from "../src/channels/whatsapp/login-folder.ts";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) {
    for (const path of [dir, ...readdirSync(dir, { recursive: true }).map((entry) => join(dir, String(entry)))]) {
      try {
        chmodSync(path, 0o755);
      } catch {
        // Gone already.
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A data folder with one number's login in it. */
function aLogin() {
  const parent = mkdtempSync(join(tmpdir(), "wa-login-"));
  made.push(parent);
  const folder = join(parent, "whatsapp-shop");
  mkdirSync(join(folder, "held"), { recursive: true });
  writeFileSync(join(folder, "creds.enc"), "the old link");
  writeFileSync(join(folder, "held", "3EB0A1-0a1b2c3d.enc"), "a photo not asked for yet");
  return { parent, folder };
}
const asRoot = process.getuid?.() === 0;

describe("an old WhatsApp login cleared for a new link", () => {
  test("is moved away whole and removed, leaving nothing beside it", () => {
    const { parent, folder } = aLogin();
    expect(clearLogin(folder, 1)).toEqual({ ok: true });
    expect(readdirSync(parent)).toEqual([]);
  });

  test("written with a slash at its end, is moved beside itself, not into itself", () => {
    const { parent, folder } = aLogin();
    expect(clearLogin(`${folder}/`, 1)).toEqual({ ok: true });
    expect(readdirSync(parent)).toEqual([]);
  });

  test("not there, is nothing to clear", () => {
    const { parent } = aLogin();
    expect(clearLogin(join(parent, "whatsapp-none"), 1)).toEqual({ ok: true });
  });

  test.skipIf(asRoot)("with a file in it that cannot be removed, is out of the way all the same, and where it was left is said", () => {
    const { parent, folder } = aLogin();
    chmodSync(join(folder, "held"), 0o555);
    expect(clearLogin(folder, 1)).toEqual({ ok: true, left: `${folder}.logged-out-1` });
    // The folder's name is free for the new link: nothing old of it is where the new login goes.
    expect(existsSync(folder)).toBe(false);
    expect(readdirSync(parent)).toEqual(["whatsapp-shop.logged-out-1"]);
  });

  test.skipIf(asRoot)("that cannot be moved (a mount of its own), is emptied where it is", () => {
    const { parent, folder } = aLogin();
    chmodSync(parent, 0o555);
    expect(clearLogin(folder, 1)).toEqual({ ok: true });
    expect([existsSync(folder), readdirSync(folder)]).toEqual([true, []]);
  });

  test.skipIf(asRoot)("that can be neither moved nor emptied, is said, with what stopped it", () => {
    const { parent, folder } = aLogin();
    chmodSync(folder, 0o555);
    chmodSync(parent, 0o555);
    const cleared = clearLogin(folder, 1);
    expect(cleared.ok).toBe(false);
    expect(cleared.ok ? "" : cleared.reason).toStartWith("its old login could not be removed: ");
    // Its credentials stay, so all of it does: the number is started again on it.
    expect(filesIn(folder)).toEqual(["creds.enc", "held/3EB0A1-0a1b2c3d.enc"]);
  });

  test("a link to the login's real place is emptied there, the link kept: the login is not moved off its volume", () => {
    const { parent, folder } = aLogin();
    const link = join(parent, "whatsapp-linked");
    symlinkSync(folder, link);
    expect(clearLogin(link, 1)).toEqual({ ok: true });
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readdirSync(folder)).toEqual([]);
    expect(readdirSync(parent).sort()).toEqual(["whatsapp-linked", "whatsapp-shop"]);
  });

  test.skipIf(asRoot)("that cannot be moved and is emptied part of the way, is broken all the same: the link goes on, what was left said", () => {
    const { parent, folder } = aLogin();
    // What it holds may not be removed; its credentials may.
    chmodSync(join(folder, "held"), 0o555);
    chmodSync(parent, 0o555);
    expect(clearLogin(folder, 1)).toEqual({ ok: true, left: folder });
    expect(readdirSync(folder)).toEqual(["held"]);
  });

  test.skipIf(asRoot)("on a volume of its own, is emptied where it is: what nobody may see into there is not moved with it", () => {
    const { parent, folder } = aLogin();
    const recovered = join(folder, "lost+found");
    mkdirSync(recovered);
    writeFileSync(join(recovered, "#12"), "somebody's, found again");
    chmodSync(recovered, 0o000);
    expect(clearLogin(folder, 1)).toEqual({ ok: true });
    expect({ parent: readdirSync(parent), folder: readdirSync(folder) }).toEqual({ parent: ["whatsapp-shop"], folder: ["lost+found"] });
    chmodSync(recovered, 0o700);
    expect(readdirSync(recovered)).toEqual(["#12"]);
  });

  test("with other things in its folder, goes out from among them: the folder is not moved, and they stay", () => {
    const { parent, folder } = aLogin();
    const theirs = somebodysThings(parent, folder);
    expect(clearLogin(folder, 1)).toEqual({ ok: true });
    expect(filesIn(folder)).toEqual(theirs);
    expect(readdirSync(parent).sort()).toEqual(["elsewhere", "whatsapp-shop"]);
  });
});

/** Every path in `folder` but the folders' own, sorted; a link is itself and not what it leads to. */
const filesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? filesIn(join(folder, one.name)).map((inside) => join(one.name, inside)) : [one.name])).sort();

/** A login as the bridge itself leaves one after a while, with a key of each kind, a message held, a file fetched and a write cut off. */
async function asTheBridgeWritesIt(folder: string) {
  const auth = await useEncryptedAuthState(folder, "a".repeat(64), () => {});
  await auth.saveCreds();
  for (const kind of KEY_KINDS) await auth.state.keys.set({ [kind]: { "628111.0": Buffer.from([1]), "62822:3@s.whatsapp.net": Buffer.from([2]) } } as never);
  const held = new HeldFiles(join(folder, "held"), new Uint8Array(32).fill(7), () => {});
  for (const id of ["3EB0A1", "AC::weird/id", undefined]) held.hold(heldRef(id), { message: {} as never, at: Date.now(), mimeType: "image/jpeg" });
  mkdirSync(join(folder, "media"), { recursive: true });
  for (const name of [`media/${crypto.randomUUID()}.jpg`, "sent-ids", "client-version.json", "creds.enc.tmp", "held/3EB0A1-0a1b2c3d.enc.tmp"]) writeFileSync(join(folder, name), "x");
}

/** Things of somebody's in `folder`, near a login's names and not of one, and a link among them to files `elsewhere`; what they are. */
function somebodysThings(parent: string, folder: string): string[] {
  const elsewhere = join(parent, "elsewhere");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, "pre-key-1.enc"), "another login's");
  for (const dir of ["held", "media", "keys"]) mkdirSync(join(folder, dir), { recursive: true });
  const theirs = ["secrets.enc", "creds.json", "creds", "session.enc", "photo.jpg", "media/holiday.jpg", "held/secrets.enc", "held/notes.txt", "keys/pre-key-1.enc"];
  for (const name of theirs) writeFileSync(join(folder, name), "theirs");
  symlinkSync(join(elsewhere, "pre-key-1.enc"), join(folder, "pre-key-9.enc"));
  symlinkSync(elsewhere, join(folder, "session-9.enc"));
  symlinkSync(join(elsewhere, "pre-key-1.enc"), join(folder, "held", "3EB0B2-0a1b2c3d.enc"));
  return [...theirs, "pre-key-9.enc", "session-9.enc", "held/3EB0B2-0a1b2c3d.enc"].sort();
}

describe("a WhatsApp login removed with its connection", () => {
  test("goes whole, every file the bridge writes, and its folder with it", async () => {
    const { parent, folder } = aLogin();
    await asTheBridgeWritesIt(folder);
    expect(filesIn(folder).length).toBeGreaterThan(2 * KEY_KINDS.length);
    expect(holdsMoreThanLogin(folder)).toBe(false);
    expect(removeWhatsAppLogin(folder)).toEqual({ left: 0 });
    expect(readdirSync(parent)).toEqual([]);
  });

  test("goes out from among whatever else is in the folder by then: that stays, a link and what it points at too, and how much is said", async () => {
    const { parent, folder } = aLogin();
    await asTheBridgeWritesIt(folder);
    const theirs = somebodysThings(parent, folder);
    expect(holdsMoreThanLogin(folder)).toBe(true);
    // The folder `keys` is one thing of theirs, whatever is in it.
    expect(removeWhatsAppLogin(folder)).toEqual({ left: theirs.length });
    expect(filesIn(folder)).toEqual(theirs);
    expect(readdirSync(join(parent, "elsewhere"))).toEqual(["pre-key-1.enc"]);
  });

  test("is not looked for through a link where a folder of its own goes: what that points at stays", () => {
    const { parent, folder } = aLogin();
    const others = join(parent, "others");
    mkdirSync(others);
    for (const name of ["3EB0A1-0a1b2c3d.enc", `${crypto.randomUUID()}.jpg`]) writeFileSync(join(others, name), "another number's");
    rmSync(join(folder, "held"), { recursive: true });
    for (const name of ["held", "media"]) symlinkSync(others, join(folder, name));
    expect(removeWhatsAppLogin(folder)).toEqual({ left: 2 });
    expect({ folder: readdirSync(folder).sort(), others: readdirSync(others).length }).toEqual({ folder: ["held", "media"], others: 2 });
  });

  test("named through a link, goes from where that leads, and the link with it", () => {
    const { parent, folder } = aLogin();
    const link = join(parent, "whatsapp-linked");
    symlinkSync(folder, link);
    expect(removeWhatsAppLogin(link)).toEqual({ left: 0 });
    expect({ parent: readdirSync(parent), folder: readdirSync(folder) }).toEqual({ parent: ["whatsapp-shop"], folder: [] });
    // With somebody's file there too, the link is their way to it.
    symlinkSync(folder, link);
    for (const name of ["creds.enc", "photo.jpg"]) writeFileSync(join(folder, name), "x");
    expect(removeWhatsAppLogin(link)).toEqual({ left: 1 });
    expect(readdirSync(link)).toEqual(["photo.jpg"]);
  });

  test("on a volume of its own is a login all the same: what the file system made at its root is nobody's, until something is in it", async () => {
    const { parent, folder } = aLogin();
    await asTheBridgeWritesIt(folder);
    const recovered = join(folder, "lost+found");
    mkdirSync(recovered);
    expect(holdsMoreThanLogin(folder)).toBe(false);
    if (!asRoot) {
      // As it is on a real one: only root looks in.
      chmodSync(recovered, 0o000);
      expect(holdsMoreThanLogin(folder)).toBe(false);
      chmodSync(recovered, 0o700);
    }
    writeFileSync(join(recovered, "#12"), "somebody's, found again");
    expect(holdsMoreThanLogin(folder)).toBe(true);
    expect(removeWhatsAppLogin(folder)).toEqual({ left: 1 });
    expect(filesIn(folder)).toEqual(["lost+found/#12"]);
    rmSync(join(recovered, "#12"));
    writeFileSync(join(folder, "creds.enc"), "a new link");
    expect(removeWhatsAppLogin(folder)).toEqual({ left: 0 });
    expect(readdirSync(folder)).toEqual(["lost+found"]);
    // A folder of another name is somebody's, empty or not, and so is a file or a link of this one.
    mkdirSync(join(folder, "photos"));
    expect(holdsMoreThanLogin(folder)).toBe(true);
    rmSync(join(folder, "photos"), { recursive: true });
    rmSync(recovered, { recursive: true });
    writeFileSync(recovered, "a note");
    expect(holdsMoreThanLogin(folder)).toBe(true);
    rmSync(recovered);
    mkdirSync(join(parent, "elsewhere"));
    symlinkSync(join(parent, "elsewhere"), recovered);
    expect(holdsMoreThanLogin(folder)).toBe(true);
  });

  test("where there is none, or a file is in its place, nothing is removed", () => {
    const { parent, folder } = aLogin();
    expect(removeWhatsAppLogin(join(parent, "none"))).toEqual({ left: 0 });
    writeFileSync(join(parent, "note"), "mine");
    expect(removeWhatsAppLogin(join(parent, "note"))).toEqual({ left: 0 });
    expect({ parent: readdirSync(parent).sort(), folder: readdirSync(folder).sort() }).toEqual({ parent: ["note", "whatsapp-shop"], folder: ["creds.enc", "held"] });
  });
});
