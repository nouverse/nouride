/**
 * A bot's profile through the control API (`routes/gateway-profile.ts`): who may change it, what an update leaves as it
 * was, and what is kept of one. The bots are stand-ins with a name, a bio and a picture of their own, and each answers for
 * a field as its test says; the settings are the real writer on a real `config.toml`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { SecretStore } from "@nouride/secrets";
import { addLogSink, type BotProfile, type Gateway, type GatewayName, type GlobalConfig, type LogEntry, type ProfileChange, type ProfileField, type ProfileLimits, type ProfileOutcome, type ProfileWritten } from "@nouride/shared";
import type { ConnectionProfile, GatewayInstance, ProfileUpdated } from "@nouride/wire";
import { botProfilesState } from "@/commons/daemon-state.ts";
import type { StateRows } from "@/commons/daemon-state.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { BotProfiles } from "@/modules/gateways/bot-profile.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { registerGatewayProfileRoutes } from "@/modules/web/control/routes/gateway-profile.ts";
import { registerGatewayRoutes } from "@/modules/web/control/routes/gateways.ts";
import { FakeGateway, stateRows } from "../helpers.ts";

const TOKEN = "5550001111:AAH-a-made-up-token-of-a-bot";
const LIMITS: ProfileLimits = { name: { min: 1, max: 64, without: [], not: [] }, bio: { max: 120 }, nameWithPicture: false };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]).toString("base64");
const TAKEN = { state: "taken" } as const;

/** A bot on a platform of the test's: it keeps what it takes, and answers for a field as `answers` says. */
class StandInBot extends FakeGateway {
  profile: Omit<BotProfile, "limits"> = { name: "a bot", bio: "As it was made", pictureId: "photo-0" };
  answers: Partial<Record<ProfileField, ProfileOutcome>> = {};
  readonly asked: ProfileChange[] = [];
  /** What it is held at before it answers, for what happens meanwhile. */
  before: () => Promise<void> = async () => {};
  noAnswer: Error | null = null;

  constructor(id: string, platform: GatewayName, selfId: string) {
    super(id, platform);
    this.selfId = selfId;
  }

  readProfile = async (): Promise<BotProfile> => {
    if (this.noAnswer) throw this.noAnswer;
    return { ...this.profile, limits: LIMITS };
  };

  writeProfile = async (change: ProfileChange): Promise<ProfileWritten> => {
    this.asked.push(change);
    await this.before();
    const fields: ProfileWritten["fields"] = {};
    for (const field of Object.keys(change) as ProfileField[]) fields[field] = this.answers[field] ?? TAKEN;
    if (fields.name?.state === "taken") this.profile.name = change.name!;
    if (fields.bio?.state === "taken") this.profile.bio = change.bio!;
    if (fields.picture?.state !== "taken") return { fields };
    this.profile.pictureId = `photo-${this.asked.length}`;
    return { fields, pictureId: this.profile.pictureId };
  };
}

let dir: string;
let config: GlobalConfig;
let settings: SettingsService;
let rows: StateRows;
let profiles: BotProfiles;
let control: Hono<{ Variables: { principal: unknown } }>;
let telegram: StandInBot;
let discord: StandInBot;
let role = "admin";
let now = 1_000;
const gateways = new Map<string, Gateway>();
const audited: Record<string, unknown>[] = [];
const said: LogEntry[] = [];
addLogSink((entry) => void said.push(entry));

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "nouride-bot-profile-"));
  mkdirSync(join(dir, "agents", "nix"), { recursive: true });
  writeFileSync(join(dir, "agents", "nix", "agent.toml"), '[agent]\nid = "nix"\ndisplay_name = "Nix"\n');
  writeFileSync(join(dir, "agents", "nix", "IDENTITY.md"), "- **Name:** Nix\n- **Headline:** Software engineer\n");
  writeFileSync(join(dir, "config.toml"), `[daemon]\nname = "nouride"\ndata_dir = "${dir}"\n`);
  config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = dir;
  config.gateways = [];
  const secrets = await SecretStore.open(dir, {});
  const providers = new ProviderRegistry(config.providers, secrets);
  settings = new SettingsService({
    config,
    configPath: join(dir, "config.toml"),
    secrets,
    providers,
    gatewayStatus: () => gateways,
    retireGateway: async (id) => ({ stopped: gateways.delete(id), loggedOut: false }),
    forgetGateway: (id) => profiles.forget(id),
  });
  for (const platform of ["telegram", "discord"] as const) await connect(platform);
  await settings.saveGateway({ platform: "whatsapp", name: "home", agent: "nix", enabled: true, actor: "test" });
  telegram = new StandInBot("telegram:nix", "telegram", "111");
  discord = new StandInBot("discord:nix", "discord", "222");
  for (const gateway of [telegram, discord, new FakeGateway("whatsapp:home", "whatsapp")]) gateways.set(gateway.id, gateway);
  rows = stateRows();
  profiles = new BotProfiles(rows, gateways, () => now);
  control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role, user: { id: `usr_${role}`, username: role } });
    await next();
  });
  const deps = { ctx: { config, gateways }, settings, profiles, audit: { record: (row: Record<string, unknown>) => audited.push(row) } };
  registerGatewayRoutes(control as never, deps as never);
  registerGatewayProfileRoutes(control as never, deps as never);
});

afterEach(() => {
  gateways.clear();
  audited.length = 0;
  said.length = 0;
  role = "admin";
  now = 1_000;
  rmSync(dir, { recursive: true, force: true });
});

const connect = async (platform: "telegram" | "discord") => expect(await settings.saveGateway({ platform, name: "nix", agent: "nix", enabled: true, token: TOKEN, actor: "test" })).toMatchObject({ ok: true });
const url = (id: string) => `/gateways/${encodeURIComponent(id)}/profile`;
const answered = async <T>(res: Response | Promise<Response>) => ({ status: (await res).status, body: (await (await res).json()) as T & { plain?: string; error?: string } });
const read = (id = "telegram:nix") => answered<ConnectionProfile>(control.request(url(id)));
const update = (body: unknown, id = "telegram:nix", headers: Record<string, string> = {}) =>
  answered<ProfileUpdated>(control.request(url(id), { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
/** What each connection's card is told of its bot's profile, by connection. */
const cards = async () => Object.fromEntries((await answered<{ gateways: GatewayInstance[] }>(control.request("/gateways"))).body.gateways.map((gateway) => [gateway.id, gateway.profile]));
/** Every file of the agent's pack and of the settings, as it is on disk. */
const files = () => Object.fromEntries([...readdirSync(join(dir, "agents", "nix")).map((name) => join("agents", "nix", name)), "config.toml"].map((name) => [name, readFileSync(join(dir, name), "utf8")]));

describe("who has one to change", () => {
  test("an admin: an operator is refused both ways, and no card offers it to them", async () => {
    expect(await cards()).toEqual({ "telegram:nix": {}, "discord:nix": {}, "whatsapp:home": undefined });
    role = "operator";
    expect(await cards()).toEqual({ "telegram:nix": undefined, "discord:nix": undefined, "whatsapp:home": undefined });
    for (const refused of [await read(), await update({ name: "Nix" })]) expect(refused).toEqual({ status: 403, body: { error: "admin only", plain: "Only an admin can change a bot's profile." } as never });
    expect(telegram.asked).toEqual([]);
    expect(audited).toEqual([]);
  });

  test("a connection with a bot: a person's own number offers none and is refused, and so is one that is gone or not up", async () => {
    telegram.status = "reconnecting";
    expect(await cards()).toEqual({ "telegram:nix": undefined, "discord:nix": {}, "whatsapp:home": undefined });
    for (const [id, status, plain] of [["whatsapp:home", 400, "no profile"], ["telegram:gone", 404, "not there any more"], ["telegram:nix", 409, "not up right now"]] as const) {
      for (const refused of [await read(id), await update({ name: "Nix" }, id)]) {
        expect(refused.status).toBe(status);
        expect(refused.body.plain).toContain(plain);
      }
    }
    expect(telegram.asked).toEqual([]);
  });

  test("a platform that does not answer is a 424 in plain words: a 502 is what the dashboard takes for Nouride being down", async () => {
    telegram.noAnswer = new Error("connect ETIMEDOUT");
    const { status, body } = await read();
    expect(status).toBe(424);
    expect(body.plain).toBe("The chat app did not answer, so what this bot shows there is not known right now. Try again in a moment.");
    expect(body.error).toContain("ETIMEDOUT");
  });
});

describe("an update", () => {
  test("changes that one bot: the agent's own name and headline, the settings and the other connection stay as they were", async () => {
    const before = files();
    expect((await update({ name: "Nix, the fox", bio: "Fixes things", picture: { jpeg: JPEG, drawn: "cat-1" } })).body).toEqual({
      fields: { name: TAKEN, bio: TAKEN, picture: TAKEN },
      profile: { bot: "111", now: { name: "Nix, the fox", bio: "Fixes things" }, limits: LIMITS, last: { at: 1_000, name: "Nix, the fox", bio: "Fixes things", cat: { drawn: "cat-1" } } },
    });
    expect(telegram.asked).toEqual([{ name: "Nix, the fox", bio: "Fixes things", picture: new Uint8Array(Buffer.from(JPEG, "base64")) }]);
    expect(files()).toEqual(before);
    expect(discord.asked).toEqual([]);
    expect((await read("discord:nix")).body).toEqual({ bot: "222", now: { name: "a bot", bio: "As it was made" }, limits: LIMITS });
    expect(await cards()).toEqual({ "telegram:nix": { updatedAt: 1_000 }, "discord:nix": {}, "whatsapp:home": undefined });
  });

  test("sends only the fields it was given, a name on one line and no space around either", async () => {
    await update({ name: "  Nix \n the  fox " });
    await update({ bio: " Fixes things\nand people \n" });
    await update({ bio: "" });
    expect(telegram.asked).toEqual([{ name: "Nix the fox" }, { bio: "Fixes things\nand people" }, { bio: "" }]);
    expect(await update({ name: 7, keepPicture: true })).toMatchObject({ status: 400 });
    expect(telegram.asked).toHaveLength(3);
  });

  test("what was taken is kept and what was refused is not, each field by itself, and what was set before stays", async () => {
    await update({ name: "Nix", bio: "First" });
    now = 2_000;
    telegram.answers = { name: { state: "refused", reason: "Bad Request: name is taken" }, picture: { state: "wait", seconds: 720 } };
    const { body } = await update({ name: "Another", bio: "Second", picture: { jpeg: JPEG, drawn: "cat-1" } });
    expect(body.fields).toEqual({ name: { state: "refused", reason: "Bad Request: name is taken" }, bio: TAKEN, picture: { state: "wait", seconds: 720 } });
    expect(body.profile).toMatchObject({ now: { name: "Nix", bio: "Second" }, last: { at: 2_000, name: "Nix", bio: "Second" } });
    // Refused, and not said to be there: still the picture chosen.
    expect(body.profile?.last?.cat).toEqual({});
  });

  test("where nothing was taken nothing is kept, and where nothing was answered nothing is said to be so", async () => {
    telegram.answers = { name: { state: "wait", seconds: 5 } };
    expect((await update({ name: "Nix" })).body.profile).toEqual({ bot: "111", now: { name: "a bot", bio: "As it was made" }, limits: LIMITS });
    telegram.answers = { name: { state: "unanswered", reason: "no answer" } };
    expect((await update({ name: "Nix" })).body).toEqual({ fields: { name: { state: "unanswered", reason: "no answer" } }, profile: null });
    expect(await cards()).toMatchObject({ "telegram:nix": {} });
    expect(rows.get("bot-profiles")).toBeNull();
  });

  test("what the platform has just taken is shown, though it still answers with what was there before", async () => {
    const stale = { ...telegram.profile, limits: LIMITS };
    telegram.readProfile = async () => stale;
    const { body } = await update({ name: "Nix", bio: "Fixes things", picture: { jpeg: JPEG, drawn: "cat-1" } });
    expect(body.profile).toMatchObject({ now: { name: "Nix", bio: "Fixes things" }, last: { cat: { drawn: "cat-1" } } });
    telegram.readProfile = async () => Promise.reject(new Error("no answer"));
    expect((await update({ name: "Nix 2" })).body).toEqual({ fields: { name: TAKEN }, profile: null });
  });

  test("is on the record: who, which connection, what became of each field, and the words that were set", async () => {
    telegram.answers = { picture: { state: "refused", reason: "too small" } };
    await update({ name: "Nix", picture: { jpeg: JPEG, drawn: "cat-1" } });
    expect(audited).toEqual([{ action: "gateway_profile_updated", actor: "admin", gatewayId: "telegram:nix", details: { name: "taken", picture: "refused", set: { name: "Nix" } } }]);
  });
});

describe("the picture", () => {
  const sent = (bytes: number[] | Uint8Array) => ({ picture: { jpeg: Buffer.from(bytes).toString("base64"), drawn: "cat-1" } });

  test("is a whole JPEG by its own bytes, and anything else is refused before the bot is asked", async () => {
    const png = [0x89, 0x50, 0x4e, 0x47, 0xff, 0xd9];
    const cut = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
    for (const body of [sent(png), sent(cut), sent([]), { picture: { jpeg: "not base64!", drawn: "cat-1" } }, { picture: { jpeg: JPEG } }, { picture: { jpeg: JPEG, drawn: "x".repeat(101) } }, { picture: "cat" }, { picture: null }]) {
      // A name beside it does not go through alone: nothing is changed by a request that is not whole.
      const { status, body: refused } = await update({ name: "Nix", ...body });
      expect([status, refused.plain]).toEqual([400, "That picture is not one a chat app takes. Nothing was changed. Reload the page and try again."]);
    }
    expect(telegram.asked).toEqual([]);
  });

  test("is of a bounded size, by its bytes and by what the request says it holds", async () => {
    const jpegOf = (bytes: number) => {
      const all = new Uint8Array(bytes).fill(1);
      all.set([0xff, 0xd8, 0xff], 0);
      all.set([0xff, 0xd9], bytes - 2);
      return sent(all);
    };
    const tooLarge = { status: 413, body: { plain: "That picture is too large. Nothing was changed." } };
    expect(await update(jpegOf(1024 * 1024 + 1))).toMatchObject(tooLarge);
    expect(await update({ name: "Nix" }, "telegram:nix", { "content-length": "9000000" })).toMatchObject(tooLarge);
    expect(telegram.asked).toEqual([]);
    expect(await update(jpegOf(1024 * 1024))).toMatchObject({ status: 200 });
  });

  test("is said to be the cat only while it is the one that was put there", async () => {
    await update(sent(Buffer.from(JPEG, "base64")));
    expect((await read()).body.last?.cat).toEqual({ drawn: "cat-1" });
    // Changed in Telegram's own app since: another picture, and what this one was drawn from is not claimed.
    telegram.profile.pictureId = "photo-of-somebody";
    expect((await read()).body.last?.cat).toEqual({});
    delete telegram.profile.pictureId;
    expect((await read()).body.last?.cat).toEqual({});
  });

  test("is not told apart where the platform names no picture, before or after", async () => {
    telegram.writeProfile = async () => ({ fields: { picture: TAKEN } });
    delete telegram.profile.pictureId;
    expect((await update(sent(Buffer.from(JPEG, "base64")))).body.profile?.last).toEqual({ at: 1_000, cat: {} });
  });

  test("that is the bot's own is kept as the choice it is: the cat is not what was last set", async () => {
    await update(sent(Buffer.from(JPEG, "base64")));
    await update({ name: "Nix" });
    expect((await read()).body.last?.cat).toEqual({ drawn: "cat-1" });
    await update({ name: "Nix 2", keepPicture: true });
    expect((await read()).body.last).toEqual({ at: 1_000, name: "Nix 2" });
  });

  // The first update's picture was refused, and the card opened the next time as if the bot's own had been chosen.
  test("that was refused, or that a browser could not give, is still the one chosen: only a person keeps the bot's own", async () => {
    telegram.answers = { picture: { state: "refused", reason: "too small" } };
    await update({ name: "Nix", ...sent(Buffer.from(JPEG, "base64")) });
    expect((await read()).body.last).toEqual({ at: 1_000, name: "Nix", cat: {} });
    expect(new BotProfiles(rows, gateways).card("telegram:nix")).toEqual({ updatedAt: 1_000 });
    await update({ name: "Nix" }, "discord:nix");
    expect((await read("discord:nix")).body.last).toEqual({ at: 1_000, name: "Nix", cat: {} });
    // Kept once, then the cat again, which the bot's app refuses: the choice is the later one.
    await update({ name: "Nix 2", keepPicture: true }, "discord:nix");
    discord.answers = telegram.answers;
    await update({ name: "Nix 3", ...sent(Buffer.from(JPEG, "base64")) }, "discord:nix");
    expect((await read("discord:nix")).body.last).toEqual({ at: 1_000, name: "Nix 3", cat: {} });
  });
});

describe("what is kept", () => {
  test("goes with the connection: made again, with the same bot, it opens as new", async () => {
    await update({ name: "Nix" });
    await update({ name: "Nix" }, "discord:nix");
    expect((await control.request("/gateways/telegram%3Anix", { method: "DELETE" })).status).toBe(200);
    await connect("telegram");
    gateways.set("telegram:nix", telegram);
    expect((await read()).body).not.toHaveProperty("last");
    expect(await cards()).toMatchObject({ "telegram:nix": {}, "discord:nix": { updatedAt: 1_000 } });
  });

  test("is that bot's: with another bot's key nothing of the first is shown, and its own update starts afresh", async () => {
    await update({ name: "Nix", bio: "Fixes things", picture: { jpeg: JPEG, drawn: "cat-1" } });
    telegram.selfId = "333";
    // Whose it is comes with it: a page still open on the first bot's starts over.
    expect((await read()).body).toEqual({ bot: "333", now: { name: "Nix", bio: "Fixes things" }, limits: LIMITS });
    expect(await cards()).toMatchObject({ "telegram:nix": {} });
    now = 3_000;
    expect((await update({ bio: "Another bot" })).body.profile?.last).toEqual({ at: 3_000, bio: "Another bot", cat: {} });
  });

  test("is nothing for a connection removed while the platform was answering", async () => {
    telegram.before = async () => void (await settings.removeGateway("telegram:nix", "test"));
    expect((await update({ name: "Nix" })).status).toBe(200);
    expect(rows.get("bot-profiles")).toBeNull();
  });

  test("is there after a restart, and an entry that is not whole is left out alone", async () => {
    await update({ name: "Nix" });
    const kept = JSON.parse(rows.get("bot-profiles")!) as Record<string, unknown>;
    rows.set("bot-profiles", JSON.stringify({ ...kept, "discord:nix": { bot: "222", at: "yesterday" }, "discord:other": null }));
    expect(new BotProfiles(rows, gateways).card("telegram:nix")).toEqual({ updatedAt: 1_000 });
    expect(Object.keys(botProfilesState(rows).load())).toEqual(["telegram:nix"]);
  });
});

test("no answer, no record and no log line holds the bot's token, whatever went wrong", async () => {
  // As grammY's own failure is: its message names the call, and what it nests names the address, the token in it.
  const failure = Object.assign(new Error("Network request for 'getMyName' failed!"), { error: new Error(`request to https://api.telegram.org/bot${TOKEN}/getMyName failed`) });
  const answers: unknown[] = [await read(), await update({ name: "Nix", bio: "x", picture: { jpeg: JPEG, drawn: "cat-1" } }), await cards()];
  telegram.noAnswer = failure;
  answers.push(await read(), await update({ name: "Nix 2" }));
  telegram.answers = { name: { state: "unanswered", reason: String(failure) } };
  answers.push(await update({ name: "Nix 3" }));
  expect(answers[3]).toMatchObject({ status: 424, body: { error: expect.stringContaining("getMyName") } });
  const all = JSON.stringify([answers, audited, said, rows.get("bot-profiles")]);
  expect(all).toContain("Nix 2");
  expect(all).not.toContain(TOKEN);
  expect(all).not.toContain("AAH-");
});
