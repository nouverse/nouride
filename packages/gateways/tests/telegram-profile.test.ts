/**
 * A Telegram bot's profile (`Gateway.readProfile`, `Gateway.writeProfile`): each field by its own call, at Telegram's own
 * limits, and an answer for each. A limit is answered with its wait. grammY's own retry for a send waits one out, which
 * here would leave the card a person is looking at hanging for as long as Telegram said: minutes, or a day for a name.
 */

import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Bot } from "grammy";
import type { Gateway } from "@nouride/shared";
import { DiscordGateway } from "../src/channels/discord/gateway.ts";
import { TelegramGateway } from "../src/channels/telegram/gateway.ts";
import { readTelegramProfile, writeTelegramProfile } from "../src/channels/telegram/profile.ts";
import { WhatsAppGateway } from "../src/channels/whatsapp/gateway.ts";
import { serveHttp } from "../../runtime/tests/fixtures/proxy-rig.ts";
import { ME, startedTelegram, type ApiAnswer } from "./telegram-harness.ts";
import { eventually } from "./wait.ts";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const TAKEN = { state: "taken" } as const;

describe("written", () => {
  let answers: Record<string, () => ApiAnswer>;
  let telegram: Awaited<ReturnType<typeof startedTelegram>>;
  const asked = () => telegram.calls.map((call) => call.method);
  const photos = (id: string | null): ApiAnswer => ({ result: { total_count: id ? 1 : 0, photos: id ? [[{ file_unique_id: `${id}-small` }, { file_unique_id: id }]] : [] } });

  beforeEach(async () => {
    answers = { getUserProfilePhotos: () => photos("cat1") };
    telegram = await startedTelegram((call) => answers[call.method]?.() ?? { result: true });
  });
  afterEach(async () => await telegram.restore());

  test("each field goes to its own call, and a field that was not given is not touched", async () => {
    expect(await telegram.gateway.writeProfile({ name: "Nix" })).toEqual({ fields: { name: TAKEN } });
    expect(telegram.calls.map((call) => [call.method, call.payload])).toEqual([["setMyName", { name: "Nix" }]]);

    telegram.calls.length = 0;
    expect(await telegram.gateway.writeProfile({ bio: "Software engineer" })).toEqual({ fields: { bio: TAKEN } });
    expect(telegram.calls.map((call) => [call.method, call.payload])).toEqual([["setMyShortDescription", { short_description: "Software engineer" }]]);

    telegram.calls.length = 0;
    expect(await telegram.gateway.writeProfile({ picture: JPEG })).toEqual({ fields: { picture: TAKEN }, pictureId: "cat1" });
    expect(asked()).toEqual(["setMyProfilePhoto", "getUserProfilePhotos"]);
    expect(telegram.calls[0]!.payload).toMatchObject({ photo: { type: "static" } });
    expect(telegram.calls[1]!.payload).toEqual({ user_id: ME.id, limit: 1 });
  });

  test("an empty bio is sent, which takes the line away", async () => {
    expect(await telegram.gateway.writeProfile({ bio: "" })).toEqual({ fields: { bio: TAKEN } });
    expect(telegram.calls[0]!.payload).toEqual({ short_description: "" });
  });

  test("a limit is answered with the wait Telegram named, asked once and not waited out, and the other fields are still sent", async () => {
    answers.setMyName = () => ({ refused: { code: 429, description: "Too Many Requests: retry after 720", parameters: { retry_after: 720 } } });
    expect(await telegram.gateway.writeProfile({ name: "Nix", bio: "Software engineer", picture: JPEG })).toEqual({
      fields: { name: { state: "wait", seconds: 720 }, bio: TAKEN, picture: TAKEN },
      pictureId: "cat1",
    });
    expect(asked().filter((method) => method === "setMyName")).toHaveLength(1);
  });

  test("a refusal is in Telegram's words, and no answer is not said to be one", async () => {
    answers.setMyProfilePhoto = () => ({ refused: { code: 400, description: "Bad Request: PHOTO_INVALID_DIMENSIONS" } });
    answers.setMyShortDescription = () => {
      throw new Error("socket hang up");
    };
    answers.setMyName = () => ({ refused: { code: 502, description: "Bad Gateway" } });
    const { fields, pictureId } = await telegram.gateway.writeProfile({ name: "Nix", bio: "Software engineer", picture: JPEG });
    expect(fields.picture).toEqual({ state: "refused", reason: "Bad Request: PHOTO_INVALID_DIMENSIONS" });
    expect(fields.bio).toEqual({ state: "unanswered", reason: "Error: socket hang up" });
    expect(fields.name).toMatchObject({ state: "unanswered" });
    // The picture was not taken, so the one that is there is not the one just sent.
    expect(pictureId).toBeUndefined();
  });

  test("Telegram's limits are 1 to 64 characters for a name and 120 for a bio, and a text over one is refused without a call", async () => {
    const full = { name: "🦊".repeat(64), bio: "é".repeat(120) };
    expect(await telegram.gateway.writeProfile(full)).toEqual({ fields: { name: TAKEN, bio: TAKEN } });
    telegram.calls.length = 0;
    const { fields } = await telegram.gateway.writeProfile({ name: `${full.name}x`, bio: `${full.bio}x`, picture: JPEG });
    expect(fields.name).toMatchObject({ state: "refused", reason: expect.stringContaining("65") });
    expect(fields.bio).toMatchObject({ state: "refused", reason: expect.stringContaining("121") });
    // Its picture is a change of its own there.
    expect(fields.picture).toEqual(TAKEN);
    expect(asked()).toEqual(["setMyProfilePhoto", "getUserProfilePhotos"]);
    expect((await telegram.gateway.writeProfile({ name: "" })).fields.name).toMatchObject({ state: "refused" });
  });

  test("where a bot may not read its own picture, a picture that was taken has no id", async () => {
    for (const answer of [photos(null), { refused: { code: 400, description: "Bad Request: user not found" } }]) {
      answers.getUserProfilePhotos = () => answer;
      expect(await telegram.gateway.writeProfile({ picture: JPEG })).toEqual({ fields: { picture: TAKEN } });
    }
  });
});

describe("read", () => {
  test("the name, the bio and the picture's id, with Telegram's limits; a picture it may not read is left out", async () => {
    let mayRead = true;
    const telegram = await startedTelegram(({ method }) => {
      if (method === "getMyName") return { result: { name: "nix-bot" } };
      if (method === "getMyShortDescription") return { result: { short_description: "Pragmatic code" } };
      return mayRead ? { result: { total_count: 1, photos: [[{ file_unique_id: "fox1" }]] } } : { refused: { code: 400, description: "Bad Request: user not found" } };
    });
    const limits = { name: { min: 1, max: 64, without: [], not: [] }, bio: { max: 120 }, nameWithPicture: false };
    expect(await telegram.gateway.readProfile()).toEqual({ name: "nix-bot", bio: "Pragmatic code", pictureId: "fox1", limits });
    mayRead = false;
    expect(await telegram.gateway.readProfile()).toEqual({ name: "nix-bot", bio: "Pragmatic code", limits });
    await telegram.restore();
  });

  test("a connection that is not up says so", async () => {
    const gateway = new TelegramGateway({ id: "telegram:main", platform: "telegram", token: "1:a", mode: "polling" });
    await expect(gateway.readProfile()).rejects.toThrow("not connected");
    await expect(gateway.writeProfile({ name: "Nix" })).rejects.toThrow("not connected");
  });
});

test("a bot's connection has a profile, and a person's own number has none", () => {
  const whatsapp = new WhatsAppGateway({ id: "whatsapp:main", platform: "whatsapp", sessionDir: "/nowhere", encryptionKey: "a".repeat(64), openChannel: () => { throw new Error("not opened here"); } });
  const telegram = new TelegramGateway({ id: "telegram:main", platform: "telegram", token: "1:a", mode: "polling" });
  const discord = new DiscordGateway({ id: "discord:main", platform: "discord", token: "stand-in" });
  const has = (gateway: Gateway) => [typeof gateway.readProfile, typeof gateway.writeProfile];
  expect([whatsapp, telegram, discord].map(has)).toEqual([["undefined", "undefined"], ["function", "function"], ["function", "function"]]);
});

/** What Telegram's own server is sent: a picture cannot be named by an address there, only uploaded as a new file. */
describe("on the wire", () => {
  const uploads: { route: string; photo: unknown; file: Uint8Array; name: string }[] = [];
  const hung: string[] = [];
  const server = serveHttp("localhost", async (req) => {
    const route = new URL(req.url).pathname;
    if (route.startsWith("/bot2:b/")) {
      hung.push(route);
      return new Promise(() => {});
    }
    if (!route.endsWith("/setMyProfilePhoto")) return Response.json({ ok: true, result: { total_count: 0, photos: [] } });
    const form = await req.formData();
    const photo = JSON.parse(String(form.get("photo"))) as { photo: string };
    const file = form.get(photo.photo.replace("attach://", "")) as unknown as File;
    uploads.push({ route, photo, file: new Uint8Array(await file.arrayBuffer()), name: file.name });
    return Response.json({ ok: true, result: true });
  });
  afterAll(() => server.stop(true));

  test("the picture goes up as a JPEG file beside the call", async () => {
    const bot = new Bot("1:a", { botInfo: ME, client: { apiRoot: `http://localhost:${server.port}` } });
    expect(await writeTelegramProfile(bot, { picture: JPEG })).toEqual({ fields: { picture: TAKEN } });
    expect(uploads).toEqual([{ route: "/bot1:a/setMyProfilePhoto", photo: { type: "static", photo: expect.stringMatching(/^attach:\/\//) }, file: JPEG, name: "picture.jpg" }]);
  });

  test("what is said of a failure never holds the bot's token, which is in every call's address", async () => {
    const bot = new Bot("3:made-up", { botInfo: ME, client: { apiRoot: "http://localhost:1" } });
    const failure: unknown = await readTelegramProfile(bot).catch((err: unknown) => err);
    // grammY keeps the failed request inside its own error, address and all: what is said is that error's message alone.
    expect(String((failure as { error: unknown }).error)).toContain("bot3:made-up/getMy");
    const written = await writeTelegramProfile(bot, { name: "Nix", bio: "Software engineer", picture: JPEG });
    expect(written.fields).toMatchObject({ name: { state: "unanswered" }, bio: { state: "unanswered" }, picture: { state: "unanswered" } });
    expect(`${String(failure)} ${JSON.stringify(written)}`).not.toContain("made-up");
  });

  test("a Telegram that does not answer is given up on once for the whole update, and what was not sent yet is not sent after", async () => {
    const deadline = new AbortController();
    const timeout = spyOn(AbortSignal, "timeout").mockImplementation(() => deadline.signal);
    const bot = new Bot("2:b", { botInfo: ME, client: { apiRoot: `http://localhost:${server.port}` } });
    const written = writeTelegramProfile(bot, { name: "Nix", bio: "Software engineer", picture: JPEG });
    await eventually(() => hung.length === 1, 2_000, "the name to be sent");
    deadline.abort();
    expect((await written).fields).toMatchObject({ name: { state: "unanswered" }, bio: { state: "unanswered" }, picture: { state: "unanswered" } });
    expect(hung).toEqual(["/bot2:b/setMyName"]);
    timeout.mockRestore();
  });
});
