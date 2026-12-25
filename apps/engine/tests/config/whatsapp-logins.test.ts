/**
 * Each WhatsApp number's login is in a folder of its own, through the settings a dashboard or a command saves.
 *
 * A daemon holds a connection for each number. Removing one takes its login and no other's, and a second connection
 * is not saved onto the folder another keeps its login in: two sockets on one login write the same credentials, and
 * WhatsApp closes both. Where the folder defaults, and the loader's own refusal, are `config-memory.test.ts`.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";

let dir: string;
let configPath: string;
let secrets: SecretStore;
let settings: SettingsService;
let deps: ConstructorParameters<typeof SettingsService>[0];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nouride-whatsapp-logins-"));
  configPath = join(dir, "config.toml");
  writeFileSync(configPath, '[daemon]\nname = "nouride"\n');
  const config: GlobalConfig = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.gateways = [];
  secrets = await SecretStore.open(dir, {});
  deps = {
    config,
    configPath,
    secrets,
    providers: new ProviderRegistry(config.providers, secrets),
    gatewayStatus: () => new Map(),
    retireGateway: async () => ({ stopped: true, loggedOut: true }),
  };
  settings = new SettingsService(deps);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const read = () => readFileSync(configPath, "utf8");

test("removing one connection takes its login and no other's", async () => {
  await settings.saveGateway({ platform: "whatsapp", name: "main", enabled: true, actor: "test" });
  await settings.saveGateway({ platform: "whatsapp", name: "shop", enabled: true, actor: "test" });
  const folder = (id: string) => settings.gateways().find((gateway) => gateway.id === id)!.sessionDir!;
  const [main, shop] = [folder("whatsapp:main"), folder("whatsapp:shop")];
  expect(main).not.toBe(shop);
  for (const login of [main, shop]) {
    mkdirSync(login, { recursive: true });
    writeFileSync(join(login, "creds.enc"), "encrypted-login-bytes");
  }
  expect(await settings.removeGateway("whatsapp:shop", "test")).toMatchObject({ ok: true });
  expect({ shop: existsSync(shop), main: existsSync(join(main, "creds.enc")) }).toEqual({ shop: false, main: true });
  expect(await secrets.resolve("whatsapp-main-key")).toBeDefined();
});

test("a number removed whose phone was not told says so; one logged out from it does not", async () => {
  // Read by a second reader of the branch: a number not linked at the time was said to be logged out, and its phone
  // went on listing it under Linked devices.
  let told = false;
  const service = new SettingsService({ ...deps, retireGateway: async () => ({ stopped: true, loggedOut: told }) });
  for (const name of ["shop", "home"]) {
    await service.saveGateway({ platform: "whatsapp", name, enabled: true, actor: "test" });
    const login = service.gateways().find((gateway) => gateway.id === `whatsapp:${name}`)!.sessionDir!;
    mkdirSync(login, { recursive: true });
    writeFileSync(join(login, "creds.enc"), "encrypted-login-bytes");
  }
  expect(await service.removeGateway("whatsapp:shop", "test")).toEqual({ ok: true, restartRequired: false, stillOnThePhone: true });
  told = true;
  expect(await service.removeGateway("whatsapp:home", "test")).toEqual({ ok: true, restartRequired: false });
});

test("a folder with other files in it is not taken for a login, since it goes with the connection", async () => {
  const photos = join(dir, "photos");
  mkdirSync(photos);
  writeFileSync(join(photos, "one.jpg"), "a picture");
  const before = read();
  const why = "and a WhatsApp login needs a folder of its own, which is deleted with the connection. Give an empty one, or one that is not there yet";
  for (const [sessionDir, said] of [
    [photos, `${photos} has other files in it`],
    // Named beside config.toml, as the loader reads it.
    ["photos", `${photos} has other files in it`],
    [join(photos, "one.jpg"), `${join(photos, "one.jpg")} is a file`],
  ] as const) {
    expect(await settings.saveGateway({ platform: "whatsapp", name: "shop", enabled: true, sessionDir, actor: "test" })).toEqual({ ok: false, error: `${said}, ${why}` });
  }
  expect(read()).toBe(before);
  // Nor is a number that is linked already moved to one.
  await settings.saveGateway({ platform: "whatsapp", name: "shop", enabled: true, actor: "test" });
  expect(await settings.saveGateway({ platform: "whatsapp", name: "shop", enabled: true, sessionDir: photos, actor: "test" })).toMatchObject({ ok: false });
  expect(await settings.removeGateway("whatsapp:shop", "test")).toMatchObject({ ok: true });
  expect(readFileSync(join(photos, "one.jpg"), "utf8")).toBe("a picture");
});

test("nor is one with a login in it and more, by a `creds.enc` put there", async () => {
  const photos = join(dir, "photos");
  mkdirSync(photos);
  for (const name of ["creds.enc", "one.jpg"]) writeFileSync(join(photos, name), "x");
  expect(await settings.saveGateway({ platform: "whatsapp", name: "shop", enabled: true, sessionDir: photos, actor: "test" })).toMatchObject({ ok: false, error: expect.stringContaining(`${photos} has other files in it`) });
});

test("what a folder somebody named holds by the time its connection is removed stays, but for the login", async () => {
  // Read by a second reader: the folder was asked about when the connection was saved and deleted whole when it was
  // removed. Filled in between, or reached through a link that led elsewhere by then, somebody's files went with it.
  const [filled, there, then] = [join(dir, "wa", "shop"), join(dir, "there"), join(dir, "then")];
  for (const folder of [there, join(then, "login")]) mkdirSync(folder, { recursive: true });
  symlinkSync(there, join(dir, "link"));
  await settings.saveGateway({ platform: "whatsapp", name: "filled", enabled: true, sessionDir: filled, actor: "test" });
  await settings.saveGateway({ platform: "whatsapp", name: "linked", enabled: true, sessionDir: join(dir, "link", "login"), actor: "test" });
  mkdirSync(filled, { recursive: true });
  for (const name of ["one.jpg", "secrets.enc"]) for (const folder of [filled, join(then, "login")]) writeFileSync(join(folder, name), "somebody's");
  writeFileSync(join(filled, "creds.enc"), "encrypted-login-bytes");
  rmSync(join(dir, "link"));
  symlinkSync(then, join(dir, "link"));
  // Linked at the time, and its phone not told: said, read before the login goes.
  const untold = new SettingsService({ ...deps, retireGateway: async () => ({ stopped: true, loggedOut: false }) });
  expect(await untold.removeGateway("whatsapp:filled", "test")).toEqual({ ok: true, restartRequired: false, stillOnThePhone: true });
  expect(await settings.removeGateway("whatsapp:linked", "test")).toMatchObject({ ok: true });
  expect({ filled: readdirSync(filled).sort(), then: readdirSync(join(then, "login")).sort() }).toEqual({ filled: ["one.jpg", "secrets.enc"], then: ["one.jpg", "secrets.enc"] });
});

test("a folder somebody named goes with its connection where a login was all it held", async () => {
  const login = join(dir, "wa");
  await settings.saveGateway({ platform: "whatsapp", name: "shop", enabled: true, sessionDir: login, actor: "test" });
  mkdirSync(join(login, "held"), { recursive: true });
  for (const name of ["creds.enc", "sent-ids", "pre-key-1.enc"]) writeFileSync(join(login, name), "x");
  expect(await settings.removeGateway("whatsapp:shop", "test")).toMatchObject({ ok: true });
  expect(existsSync(login)).toBe(false);
});

test("one that is not there yet, an empty one and one that holds a login are taken, and so is the one it has, whatever is in it", async () => {
  const [empty, linked, kept] = [join(dir, "empty"), join(dir, "linked"), join(dir, "kept")];
  for (const folder of [empty, linked, kept]) mkdirSync(folder);
  writeFileSync(join(linked, "creds.enc"), "encrypted-login-bytes");
  writeFileSync(join(linked, "sent-ids"), "");
  for (const sessionDir of [join(dir, "new", "login"), empty, linked]) {
    expect({ sessionDir, saved: await settings.saveGateway({ platform: "whatsapp", name: "main", enabled: true, sessionDir, actor: "test" }) }).toEqual({ sessionDir, saved: { ok: true, restartRequired: true } });
  }
  // Written by hand before this was asked: its other settings are still saved with the folder said again.
  writeFileSync(join(kept, "notes.txt"), "mine");
  writeFileSync(configPath, `[daemon]\nname = "nouride"\n\n[gateways.whatsapp.old]\nenabled = true\nencryption_key = "k"\nsession_dir = "${kept}"\n`);
  expect(await settings.saveGateway({ platform: "whatsapp", name: "old", enabled: false, sessionDir: kept, actor: "test" })).toEqual({ ok: true, restartRequired: true });
  expect(read()).toContain("enabled = false");
});

test("a second connection given the folder another keeps its login in is not saved", async () => {
  await settings.saveGateway({ platform: "whatsapp", name: "main", enabled: true, sessionDir: "/var/lib/wa", actor: "test" });
  const before = read();
  const refused = await settings.saveGateway({ platform: "whatsapp", name: "shop", enabled: true, sessionDir: "/var/lib/wa", actor: "test" });
  expect(refused).toMatchObject({ ok: false, error: expect.stringContaining("keep their login in one folder (/var/lib/wa)") });
  expect(read()).toBe(before);
});
