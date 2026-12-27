/**
 * A Discord bot's profile (`Gateway.readProfile`, `Gateway.writeProfile`), against a REST API of the test's own: the name
 * and the picture in one request, the bio in the application's, and a limit answered with its wait. discord.js waits a
 * limit out in silence, for every route it calls. The profile's two answer at once instead, and those two alone: a reply
 * to a person still waits for the direct message it opens.
 */

import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Client, Events, Routes } from "discord.js";
import { DiscordGateway } from "../src/channels/discord/gateway.ts";
import { serveHttp } from "../../runtime/tests/fixtures/proxy-rig.ts";
import { eventually } from "./wait.ts";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
const TAKEN = { state: "taken" } as const;
const BOT = { id: "42", username: "nix-dev", avatar: "fox1", discriminator: "0" };

let asked: { call: string; body: unknown }[] = [];
let answers: Record<string, () => Response | Promise<Response>> = {};
const server = serveHttp("localhost", async (req) => {
  const call = `${req.method} ${new URL(req.url).pathname.replace(/^\/api\/v\d+/, "")}`;
  asked.push({ call, body: req.method === "GET" ? null : await req.json() });
  return answers[call]?.() ?? Response.json({ message: "Not Found", code: 0 }, { status: 404 });
});
afterAll(() => server.stop(true));

/** Discord's 429, a bucket that is spent, or with `left` a limit of its own under a bucket that is not. */
const tooMany = (seconds: number, left = 0) =>
  Response.json(
    { message: "You are being rate limited.", retry_after: seconds, global: false },
    { status: 429, headers: { "Retry-After": String(seconds), "X-RateLimit-Limit": "2", "X-RateLimit-Remaining": String(left), "X-RateLimit-Reset-After": left > 0 ? "1" : String(seconds), "X-RateLimit-Bucket": "b1" } },
  );
/** A form Discord will not take, with what it says of one field. */
const badForm = (field: string, code: string, message: string) => Response.json({ code: 50035, message: "Invalid Form Body", errors: { [field]: { _errors: [{ code, message }] } } }, { status: 400 });

let gateway: DiscordGateway;
let client: Client;
let login: ReturnType<typeof spyOn>;
beforeEach(async () => {
  asked = [];
  answers = {
    "GET /users/@me": () => Response.json(BOT),
    "GET /applications/@me": () => Response.json({ id: "42", description: "Pragmatic code" }),
    "PATCH /users/@me": () => Response.json({ ...BOT, avatar: "cat1" }),
    "PATCH /applications/@me": () => Response.json({ id: "42", description: "" }),
  };
  login = spyOn(Client.prototype, "login").mockImplementation(async function (this: Client) {
    client = this;
    this.rest.setToken("stand-in");
    this.rest.options.api = `http://localhost:${server.port}/api`;
    (this as { user: unknown }).user = { id: BOT.id };
    this.emit(Events.ClientReady, this as never);
    return "stand-in";
  });
  gateway = new DiscordGateway({ id: "discord:main", platform: "discord", token: "stand-in", resilience: { healthCheckIntervalMs: 3_600_000 } });
  await gateway.start();
});
afterEach(async () => {
  await gateway.stop();
  login.mockRestore();
});

describe("written", () => {
  test("the name and the picture go in one request and the bio in the application's, and a field that was not given is not touched", async () => {
    expect(await gateway.writeProfile({ name: "Nix" })).toEqual({ fields: { name: TAKEN } });
    expect(await gateway.writeProfile({ bio: "Software engineer" })).toEqual({ fields: { bio: TAKEN } });
    expect(await gateway.writeProfile({ picture: JPEG })).toEqual({ fields: { picture: TAKEN }, pictureId: "cat1" });
    expect(await gateway.writeProfile({ name: "Nix", bio: "", picture: JPEG })).toEqual({ fields: { name: TAKEN, bio: TAKEN, picture: TAKEN }, pictureId: "cat1" });
    const avatar = "data:image/jpeg;base64,/9j/4AECA//Z";
    expect(asked).toEqual([
      { call: "PATCH /users/@me", body: { username: "Nix" } },
      { call: "PATCH /applications/@me", body: { description: "Software engineer" } },
      { call: "PATCH /users/@me", body: { avatar } },
      { call: "PATCH /users/@me", body: { username: "Nix", avatar } },
      { call: "PATCH /applications/@me", body: { description: "" } },
    ]);
  });

  test("a limit is answered with the wait Discord named, for the name and the picture both, and the bio is still sent", async () => {
    answers["PATCH /users/@me"] = () => tooMany(720);
    expect(await gateway.writeProfile({ name: "Nix", bio: "Software engineer", picture: JPEG })).toEqual({ fields: { name: { state: "wait", seconds: 720 }, picture: { state: "wait", seconds: 720 }, bio: TAKEN } });
    expect(asked.map(({ call }) => call)).toEqual(["PATCH /users/@me", "PATCH /applications/@me"]);
  });

  test("a limit discord.js already knows of is answered the same way, and Discord is not asked", async () => {
    answers["PATCH /users/@me"] = () => Response.json(BOT, { headers: { "X-RateLimit-Limit": "2", "X-RateLimit-Remaining": "0", "X-RateLimit-Reset-After": "600", "X-RateLimit-Bucket": "b2" } });
    // The first answer names the bucket, and the second is the first one counted in it.
    await gateway.writeProfile({ name: "Nix" });
    await gateway.writeProfile({ name: "Nix" });
    asked = [];
    expect(await gateway.writeProfile({ name: "Nix" })).toEqual({ fields: { name: { state: "wait", seconds: 600 } } });
    expect(asked).toEqual([]);
  });

  test("a limit longer than its bucket's own reset is said as long as it is", async () => {
    answers["PATCH /applications/@me"] = () => tooMany(3_600, 1);
    expect(await gateway.writeProfile({ bio: "Software engineer" })).toEqual({ fields: { bio: { state: "wait", seconds: 3_600 } } });
  });

  test("a name changed too often comes as a refused form: a wait, with no time where Discord names none", async () => {
    answers["PATCH /users/@me"] = () => badForm("username", "USERNAME_RATE_LIMIT", "You are changing your username or Discord Tag too fast. Try again later.");
    expect(await gateway.writeProfile({ name: "Nix" })).toEqual({ fields: { name: { state: "wait" } } });
  });

  test("a refusal is in Discord's words and is the name's and the picture's together, and no answer is not said to be one", async () => {
    answers["PATCH /users/@me"] = () => badForm("username", "USERNAME_TOO_MANY_USERS", "Too many users have this username, please try another.");
    answers["PATCH /applications/@me"] = () => new Response("bad gateway", { status: 502 });
    const { fields, pictureId } = await gateway.writeProfile({ name: "Nix", bio: "Software engineer", picture: JPEG });
    expect(fields.name).toEqual({ state: "refused", reason: expect.stringContaining("Too many users have this username") });
    expect(fields.picture).toEqual(fields.name!);
    expect(fields.bio).toMatchObject({ state: "unanswered" });
    expect(pictureId).toBeUndefined();
  });

  test("Discord's limits are 2 to 32 characters for a name and 400 for a bio, with the words a name may not hold or be", async () => {
    for (const name of ["ab", "x".repeat(32), "nowhere", "everyone here"]) expect((await gateway.writeProfile({ name })).fields.name, name).toEqual(TAKEN);
    expect((await gateway.writeProfile({ bio: "é".repeat(400) })).fields.bio).toEqual(TAKEN);
    asked = [];
    for (const name of ["a", "", "x".repeat(33), "My Discord bot", "a@b", "a#b", "a:b", "a```b", "Everyone", "here"]) {
      // Refused with the name: Discord takes the two as one, so neither is sent.
      const { fields } = await gateway.writeProfile({ name, picture: JPEG });
      expect(fields.name, name).toMatchObject({ state: "refused" });
      expect(fields.picture, name).toEqual(fields.name!);
    }
    expect((await gateway.writeProfile({ bio: "x".repeat(401) })).fields.bio).toMatchObject({ state: "refused", reason: expect.stringContaining("401") });
    expect(asked).toEqual([]);
  });

  test("a Discord that does not answer is given up on once for the whole update, and what was not sent yet is not sent after", async () => {
    const deadline = new AbortController();
    const timeout = spyOn(AbortSignal, "timeout").mockImplementation(() => deadline.signal);
    answers["PATCH /users/@me"] = () => new Promise(() => {});
    const written = gateway.writeProfile({ name: "Nix", bio: "Software engineer" });
    await eventually(() => asked.length === 1, 2_000, "the name to be sent");
    deadline.abort();
    expect((await written).fields).toMatchObject({ name: { state: "unanswered" }, bio: { state: "unanswered" } });
    expect(asked).toHaveLength(1);
    timeout.mockRestore();
  });

  test("a direct message opened under a limit still waits and is opened", async () => {
    let first = true;
    answers["POST /users/@me/channels"] = () => {
      if (!first) return Response.json({ id: "900", type: 1 });
      first = false;
      return tooMany(0.05);
    };
    expect(await client.rest.post(Routes.userChannels(), { body: { recipient_id: "5" } })).toEqual({ id: "900", type: 1 });
    expect(asked).toHaveLength(2);
  });
});

describe("read", () => {
  test("the name and the picture's id from the account, the bio from the application, with Discord's limits", async () => {
    const limits = { name: { min: 2, max: 32, without: ["@", "#", ":", "```", "discord"], not: ["everyone", "here"] }, bio: { max: 400 }, nameWithPicture: true };
    expect(await gateway.readProfile()).toEqual({ name: "nix-dev", bio: "Pragmatic code", pictureId: "fox1", limits });
    answers["GET /users/@me"] = () => Response.json({ ...BOT, avatar: null });
    expect(await gateway.readProfile()).toEqual({ name: "nix-dev", bio: "Pragmatic code", limits });
  });

  test("a read under a limit fails at once, and so does one on a connection that is not up", async () => {
    answers["GET /applications/@me"] = () => tooMany(720);
    await expect(gateway.readProfile()).rejects.toThrow();
    const down = new DiscordGateway({ id: "discord:other", platform: "discord", token: "stand-in" });
    await expect(down.readProfile()).rejects.toThrow("not connected");
    await expect(down.writeProfile({ name: "Nix" })).rejects.toThrow("not connected");
  });
});
