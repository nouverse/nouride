/**
 * The keys an app gets for an admin's yes (OAuth 2.1's token endpoint), over real HTTP: what they open and for how long,
 * how they are renewed, and that one which was used, stolen, given back or taken away is worth nothing from the next
 * call on. How an app comes to a yes is `sign-in.test.ts`'s.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { AppSignInStore } from "@/modules/mcp-server/sign-in.store.ts";
import { eventually } from "../helpers.ts";
import { type AppBench, appBench } from "./app-bench.ts";
import { joins, listens } from "./app-listener.ts";
import { appAt, BACK, broughtBack, challengeOf, letIn, newVerifier, renews, signedIn, yes } from "./sign-in-app.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let b: AppBench | undefined;
/** How far the daemon's clock is ahead of this one. */
let ahead = 0;
afterEach(async () => {
  await b?.close();
  b = undefined;
  ahead = 0;
});
const start = async (given: Parameters<typeof appBench>[0] = {}): Promise<AppBench> => (b = await appBench({ now: () => Date.now() + ahead, ...given }));
const audited = (...actions: string[]) => (b!.audit.flush(), b!.audit.recent(500).filter((row) => actions.includes(row.action)).reverse().map(({ action, actor, details }) => ({ action, actor, details })));
/** What a key opens: the tools it is offered, or the status it is turned away with. */
const opens = async (key: string) => {
  const { status, result } = await b!.rpc(key, "tools/list");
  return status === 200 ? (result!.tools as { name: string }[]).map((tool) => tool.name) : status;
};
const connected = () => b!.tokens.list().map(({ id, person, agents, scopes }) => ({ id, person, agents, scopes }));
const OVER = { status: 400, error: "invalid_grant" };

describe("the code that tells an app of its yes", () => {
  test("gives keys to whoever asked for it and can prove that, and to nobody else", async () => {
    await start();
    const { app, client, grant } = await letIn(b!);
    const other = (await app.registers()).client_id;
    const refused = [
      [{ code_verifier: undefined }, OVER],
      [{ code_verifier: newVerifier() }, OVER],
      [{ code_verifier: grant.code_verifier.slice(0, 42) }, OVER],
      // The proof is not what the browser carried by.
      [{ code_verifier: challengeOf(grant.code_verifier) }, OVER],
      [{ client_id: other }, OVER],
      [{ client_id: undefined }, { status: 401, error: "invalid_client" }],
      [{ client_id: "0".repeat(32) }, { status: 401, error: "invalid_client" }],
      [{ redirect_uri: "http://127.0.0.1:5555/callback" }, OVER],
      [{ code: undefined }, OVER],
      [{ code: newVerifier() }, OVER],
      [{ resource: "https://elsewhere.example.com/mcp" }, { status: 400, error: "invalid_target" }],
      [{ grant_type: undefined }, { status: 400, error: "unsupported_grant_type" }],
      [{ grant_type: "password" }, { status: 400, error: "unsupported_grant_type" }],
      [{ grant_type: "client_credentials" }, { status: 400, error: "unsupported_grant_type" }],
      [{ grant_type: "refresh_token" }, OVER],
    ] as const;
    for (const [said, answer] of refused) expect([said, await app.comes({ ...grant, ...said })]).toMatchObject([said, answer]);
    // What is said twice could be read as either.
    expect(await app.comes({ ...grant, code_verifier: undefined }, `&code_verifier=${grant.code_verifier}&code_verifier=${newVerifier()}`)).toMatchObject(OVER);
    expect(connected()).toEqual([]);

    const keys = await app.comes({ ...grant, resource: b!.url });
    expect(keys).toEqual({
      status: 200,
      access_token: expect.stringMatching(/^nmcp_[A-Za-z0-9_-]{43}$/),
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: expect.stringMatching(/^nmcr_[A-Za-z0-9_-]{86}$/),
      scope: "agents",
    });
    expect(connected()).toEqual([{ id: expect.any(String), person: "mira", agents: ["nova"], scopes: ["agents"] }]);
    const { id } = connected()[0]!;
    const access = { person: "mira", agents: ["nova"], scopes: ["agents"] };
    expect(audited("mcp_sign_in_allowed", "mcp_token_created")).toEqual([
      { action: "mcp_sign_in_allowed", actor: "mira", details: { client, name: "Zed", to: "127.0.0.1:43117", ...access, lasts_days: 90 } },
      { action: "mcp_token_created", actor: "mira", details: { id, ...access, label: "zed", expires_at: expect.any(Number) } },
    ]);
  });

  test("is an answer with nothing in it to be kept on the way", async () => {
    await start();
    const { app, grant } = await letIn(b!);
    const response = await app.at("/oauth/token", { method: "POST", body: new URLSearchParams(grant) });
    expect([response.status, response.headers.get("cache-control"), response.headers.get("pragma")]).toEqual([200, "no-store", "no-cache"]);
  });

  test("is over after two minutes", async () => {
    await start();
    const [quick, slow] = [await letIn(b!), await letIn(b!)];
    ahead = 2 * MINUTE - 5 * SECOND;
    expect((await quick.app.comes(quick.grant)).status).toBe(200);
    ahead = 2 * MINUTE + SECOND;
    expect(await slow.app.comes(slow.grant)).toMatchObject(OVER);
    expect(connected()).toHaveLength(1);
  });

  test("waits for its own app, however many others are let in meanwhile", async () => {
    const { signIn } = await start();
    const { app, client, grant } = await letIn(b!);
    const other = (await app.registers()).client_id;
    const query = new URLSearchParams({ response_type: "code", client_id: other, redirect_uri: BACK, code_challenge: "a".repeat(43), code_challenge_method: "S256" });
    const others = Array.from({ length: 500 }, () => {
      const { id } = signIn.ask(query, new URL(b!.url).origin, "203.0.113.7") as { id: string };
      return broughtBack(signIn.answer(id, yes(), "mira")!.to).code!;
    });
    expect(new Set(others).size).toBe(500);
    expect(await app.comes(grant)).toMatchObject({ status: 200 });
    expect(client).not.toBe(other);
  });

  test("brought twice, was somebody else's once: the connection it made is over for both", async () => {
    await start();
    const { app, grant, keys, id } = await signedIn(b!);
    expect(await opens(keys.access_token)).toContain("agent_ask");
    ahead = 9 * MINUTE;
    // Without its proof it is not even known for the one it was.
    expect(await app.comes({ ...grant, client_id: (await app.registers()).client_id })).toMatchObject(OVER);
    expect(await opens(keys.access_token)).toContain("agent_ask");
    expect(await app.comes(grant)).toMatchObject({ ...OVER, error_description: expect.stringContaining("used before, so the app was disconnected") });
    expect(await opens(keys.access_token)).toBe(401);
    expect(await renews(app, grant.client_id, keys.refresh_token)).toMatchObject(OVER);
    expect(connected()).toEqual([]);
    expect(audited("mcp_token_revoked")).toEqual([{ action: "mcp_token_revoked", actor: "mcp:zed", details: { id, used_twice: "code" } }]);
  });
});

describe("the key an app calls with", () => {
  test("opens what was said yes to and no more, for an hour", async () => {
    await start({ turns: [{ text: "Hello." }] });
    const { keys, id } = await signedIn(b!, { said: yes({ access: { scopes: ["agents", "personas"] } }) });
    expect(keys.scope).toBe("agents personas");
    const offered = await opens(keys.access_token);
    expect(offered).toEqual(expect.arrayContaining(["agent_ask", "persona_read"]));
    for (const tool of ["command_run", "nouride_run", "secret_set", "approval_answer", "mission_draft"]) expect(offered).not.toContain(tool);
    expect((await b!.call(keys.access_token, "agent_ask", { agent: "nova", message: "Hi", wait: 20 })).data).toMatchObject({ state: "done", reply: "Hello." });
    // Another agent is not there for it, and what it may do is changed where it stands.
    expect(await b!.call(keys.access_token, "agent_ask", { agent: "kelana", message: "Hi" })).toMatchObject({ isError: true });
    b!.tokens.change(id, { scopes: ["personas"] }, b!.now());
    expect(await opens(keys.access_token)).not.toContain("agent_ask");

    ahead = HOUR - 5 * SECOND;
    expect(await opens(keys.access_token)).toContain("persona_read");
    ahead = HOUR + SECOND;
    expect(await opens(keys.access_token)).toBe(401);
    expect(connected()).toHaveLength(1);
  });

  test("never lasts longer than its connection, and neither does what renews it", async () => {
    await start();
    const { app, client, keys } = await signedIn(b!, { said: yes({ access: { lastsDays: 1 } }) });
    ahead = DAY - 10 * MINUTE;
    const last = await renews(app, client, keys.refresh_token);
    expect(last.expires_in).toBeWithin(10 * 60 - 5, 10 * 60 + 1);
    ahead = DAY + SECOND;
    expect(await opens(last.access_token)).toBe(401);
    expect(await renews(app, client, last.refresh_token)).toMatchObject(OVER);
    // It is on the page still, as over, and one that was given a longer time since goes on.
    expect(connected()).toHaveLength(1);
    b!.tokens.change(b!.tokens.list()[0]!.id, { lastsDays: 90 }, b!.now());
    expect(await renews(app, client, last.refresh_token)).toMatchObject({ status: 200, expires_in: 3600 });
  });
});

describe("the key that renews it", () => {
  test("is good once, and gives another; the short key from before goes on to its own end", async () => {
    await start();
    const { app, client, keys } = await signedIn(b!);
    ahead = 30 * MINUTE;
    const second = await renews(app, client, keys.refresh_token);
    expect(second).toMatchObject({ status: 200, expires_in: 3600, scope: "agents" });
    expect(new Set([keys.access_token, second.access_token, keys.refresh_token, second.refresh_token]).size).toBe(4);
    for (const key of [keys.access_token, second.access_token]) expect(await opens(key)).toContain("agent_ask");
    ahead = HOUR + MINUTE;
    expect([await opens(keys.access_token), await opens(second.access_token)]).toEqual([401, expect.arrayContaining(["agent_ask"])]);
    // Days later, with nobody near: it is renewed for as long as the connection stands.
    ahead = 60 * DAY;
    const third = await renews(app, client, second.refresh_token);
    expect(await opens(third.access_token)).toContain("agent_ask");
    expect(connected()).toHaveLength(1);
  });

  test("brought again at once by an app whose answer was lost, gives that same answer", async () => {
    await start();
    const { app, client, keys } = await signedIn(b!);
    const first = await renews(app, client, keys.refresh_token);
    ahead = 25 * SECOND;
    const again = await renews(app, client, keys.refresh_token);
    expect(again).toEqual({ ...first, expires_in: expect.any(Number) as never });
    expect(again.expires_in).toBeWithin(3570, 3580);
    // It is that app's answer alone, and no way around an end of the connection.
    expect(await renews(app, (await app.registers()).client_id, keys.refresh_token)).toMatchObject(OVER);
    expect(await opens(first.access_token)).toContain("agent_ask");
    b!.tokens.revoke(b!.tokens.list()[0]!.id, b!.now());
    expect(await renews(app, client, keys.refresh_token)).toMatchObject(OVER);
  });

  test("brought again by an app whose answer was lost, whatever another app renews meanwhile", async () => {
    const { signIn } = await start();
    const [one, busy] = [await signedIn(b!), await signedIn(b!, { said: yes({ access: { person: "rio" } }) })];
    const first = await renews(one.app, one.client, one.keys.refresh_token);
    let renewed = busy.keys.refresh_token;
    for (let n = 0; n < 500; n++) {
      const form = new URLSearchParams({ grant_type: "refresh_token", client_id: busy.client, refresh_token: renewed });
      renewed = (signIn.keysFor(form, new URL(b!.url).origin) as { refresh_token: string }).refresh_token;
    }
    expect(await renews(one.app, one.client, one.keys.refresh_token)).toMatchObject({ status: 200, access_token: first.access_token, refresh_token: first.refresh_token });
    expect(connected()).toHaveLength(2);
  });

  test("brought again later, was somebody else's once: the connection is over for both", async () => {
    await start();
    const { app, client, keys, id } = await signedIn(b!);
    const second = await renews(app, client, keys.refresh_token);
    const third = await renews(app, client, second.refresh_token);
    ahead = 31 * SECOND;
    expect(await opens(third.access_token)).toContain("agent_ask");
    expect(await renews(app, client, keys.refresh_token)).toMatchObject({ ...OVER, error_description: expect.stringContaining("used before, so the app was disconnected") });
    for (const key of [keys, second, third]) expect(await opens(key.access_token)).toBe(401);
    expect(await renews(app, client, third.refresh_token)).toMatchObject(OVER);
    expect(connected()).toEqual([]);
    expect(audited("mcp_token_revoked")).toEqual([{ action: "mcp_token_revoked", actor: "mcp:zed", details: { id, used_twice: "refresh_token" } }]);
  });

  test("is worth nothing to another app, nor one that was made up, and neither ends anything", async () => {
    await start();
    const { app, client, keys } = await signedIn(b!);
    const other = await signedIn(b!, { said: yes({ access: { person: "rio" } }) });
    const madeUp = [`${keys.refresh_token.slice(0, -1)}${keys.refresh_token.endsWith("A") ? "B" : "A"}x`, `nmcr_${"A".repeat(86)}`, keys.refresh_token.slice(0, 48), keys.access_token, "", b!.connect().value];
    for (const value of madeUp) expect([value, await renews(app, client, value)]).toMatchObject([value, OVER]);
    expect(await renews(app, other.client, keys.refresh_token)).toMatchObject(OVER);
    expect(await app.comes({ grant_type: "refresh_token", client_id: client, refresh_token: keys.refresh_token, resource: "https://elsewhere.example.com" })).toMatchObject({ status: 400, error: "invalid_target" });
    expect(await app.comes({ grant_type: "refresh_token", refresh_token: keys.refresh_token })).toMatchObject({ status: 401, error: "invalid_client" });
    // Its first half is its own and its second is not: that is a guess at one, by somebody who saw half of it.
    expect(await renews(app, client, keys.refresh_token)).toMatchObject({ status: 200 });
    for (const key of [keys, other.keys]) expect(await opens(key.access_token)).toContain("agent_ask");
  });

  test("opens nothing by itself", async () => {
    const { keys } = await signedIn(await start());
    expect(await opens(keys.refresh_token)).toBe(401);
    expect(await opens(keys.refresh_token.replace("nmcr_", "nmcp_"))).toBe(401);
  });
});

describe("an app that is out", () => {
  test("by whoever disconnects it: from its next call on, whatever it holds", async () => {
    await start();
    const { app, client, keys, id } = await signedIn(b!);
    const second = await renews(app, client, keys.refresh_token);
    b!.tokens.revoke(id, b!.now());
    for (const key of [keys, second]) {
      expect(await opens(key.access_token)).toBe(401);
      expect(await renews(app, client, key.refresh_token)).toMatchObject(OVER);
      // Nor is anything written for it any more.
      expect(new AppSignInStore(b!.bench.db).renew(key.refresh_token, client, b!.now())).toBeNull();
    }
    // It may ask again, and is another connection if it is let in.
    const again = await signedIn(b!, { client });
    expect(again.id).not.toBe(id);
    expect(connected()).toHaveLength(1);
  });

  test("because the person it acts for is gone from here", async () => {
    await start();
    const { app, client, keys } = await signedIn(b!);
    b!.tokens.revokeFor("mira", b!.now());
    expect(await opens(keys.access_token)).toBe(401);
    expect(await renews(app, client, keys.refresh_token)).toMatchObject(OVER);
  });

  test("by its own word: what renews its keys given back is the connection's end, a short key only that key's", async () => {
    await start();
    const { app, client, keys, id } = await signedIn(b!);
    const other = await signedIn(b!, { said: yes({ access: { person: "rio" } }) });
    const second = await renews(app, client, keys.refresh_token);
    // Whatever it is, giving it back is said to have worked: what is not known here opens nothing here.
    for (const token of ["", "nmcp_nothing", other.keys.access_token, other.keys.refresh_token]) expect(await app.givesBack({ client_id: client, token })).toBe(200);
    expect(await app.givesBack({ client_id: other.client, token: second.refresh_token })).toBe(200);
    for (const key of [keys, second, other.keys]) expect(await opens(key.access_token)).toContain("agent_ask");

    expect(await app.givesBack({ client_id: client, token: keys.access_token })).toBe(200);
    expect([await opens(keys.access_token), await opens(second.access_token)]).toEqual([401, expect.arrayContaining(["agent_ask"])]);
    expect(await app.givesBack({ client_id: client, token: second.refresh_token })).toBe(200);
    expect(await opens(second.access_token)).toBe(401);
    expect(await renews(app, client, second.refresh_token)).toMatchObject(OVER);
    expect(connected()).toMatchObject([{ person: "rio" }]);
    expect(audited("mcp_token_revoked")).toEqual([{ action: "mcp_token_revoked", actor: "mcp:zed", details: { id } }]);
  });

  test("hears nothing more on the stream it had open, nor on one whose key has run out", async () => {
    await start({ everyMs: { progress: 20, stream: 20 } });
    const { app, client, keys, id } = await signedIn(b!);
    const second = await renews(app, client, keys.refresh_token);
    ahead = 30 * MINUTE;
    const third = await renews(app, client, second.refresh_token);
    const [short, fresh] = [await listens(b!, second.access_token, await joins(b!, second.access_token)), await listens(b!, third.access_token, await joins(b!, third.access_token))];
    expect([short.status, fresh.status]).toEqual([200, 200]);
    ahead = HOUR + MINUTE;
    await eventually(() => short.over, 4_000, "the stream of a key past its hour to end");
    expect(fresh.over).toBe(false);
    b!.tokens.revoke(id, b!.now());
    await eventually(() => fresh.over, 4_000, "the stream of an app that was disconnected to end");
  });
});

describe("which connection an app is let in to", () => {
  test("its own from before, for the same person, with what is said yes to now; its keys from before are over", async () => {
    await start();
    const { app, client, keys, id } = await signedIn(b!);
    const again = await signedIn(b!, { client, said: yes({ access: { agents: ["kelana"], scopes: ["agents", "personas"], lastsDays: null } }) });
    expect(again.id).toBe(id);
    expect(connected()).toEqual([{ id, person: "mira", agents: ["kelana"], scopes: ["agents", "personas"] }]);
    expect(b!.tokens.list()[0]!.expiresAt).toBeNull();
    expect(await opens(keys.access_token)).toBe(401);
    expect(await renews(app, client, keys.refresh_token)).toMatchObject(OVER);
    expect(await opens(again.keys.access_token)).toContain("persona_read");
    expect(audited("mcp_token_created", "mcp_token_changed").map((row) => [row.action, (row.details as { id: string }).id])).toEqual([["mcp_token_created", id], ["mcp_token_changed", id]]);
  });

  test("not even an answer that was held for an app that lost it, once another was signed in there", async () => {
    await start();
    const { app, client, keys } = await signedIn(b!);
    await renews(app, client, keys.refresh_token);
    await signedIn(b!, { client });
    expect(await renews(app, client, keys.refresh_token)).toMatchObject(OVER);
    expect(connected()).toHaveLength(1);
  });

  test("one of its own for each person, and for each app that says who it is anew", async () => {
    await start();
    const { client, keys, id } = await signedIn(b!);
    const rio = await signedIn(b!, { client, said: yes({ access: { person: "rio" } }) });
    const other = await signedIn(b!);
    expect(new Set([id, rio.id, other.id]).size).toBe(3);
    expect(connected().map((one) => one.person)).toEqual(["mira", "rio", "mira"]);
    for (const key of [keys, rio.keys, other.keys]) expect(await opens(key.access_token)).toContain("agent_ask");
  });

  test("the one that was made for it beforehand, which keeps its name and its card", async () => {
    await start();
    const waiting = b!.tokens.awaiting({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "chatgpt", app: "chatgpt", name: "ChatGPT", now: b!.now(), lastsDays: 90 });
    expect(waiting).toMatchObject({ signsIn: true, lastUsedAt: null, name: "ChatGPT" });
    const { app } = await letIn(b!);
    const { client_id: client } = await app.registers({ client_name: "openai-mcp", redirect_uris: [BACK] });
    const { keys, id } = await signedIn(b!, { client, said: yes({ connection: waiting.id, access: { agents: ["nova", "kelana"] } }) });
    expect(id).toBe(waiting.id);
    expect(b!.tokens.list()).toMatchObject([{ id, name: "ChatGPT", app: "chatgpt", label: "chatgpt", agents: ["nova", "kelana"] }]);
    await joins(b!, keys.access_token);
    expect(b!.tokens.nameOf(id)).toBe("ChatGPT");
    // The app comes again some day, with nothing said of which: it is that one it goes on with.
    expect((await signedIn(b!, { client })).id).toBe(id);
  });

  test("one that is set up again, which waits to be signed in to anew while what its app holds goes on", async () => {
    await start();
    const { app, client, keys, id } = await signedIn(b!);
    expect(await opens(keys.access_token)).toContain("agent_ask");
    ahead = MINUTE;
    // There is no key for anybody to put in it, and to look at how it is set up gives it no more time.
    expect(b!.tokens.renew(id, b!.now())).toEqual({ value: null, token: expect.objectContaining({ id, renewing: true, lastUsedAt: expect.any(Number), expiresAt: b!.tokens.list()[0]!.expiresAt }) as never });
    expect(b!.tokens.list()[0]!.expiresAt).toBeLessThan(b!.now() + 90 * DAY - 30 * SECOND);
    const second = await renews(app, client, keys.refresh_token);
    expect(await opens(second.access_token)).toContain("agent_ask");
    expect(b!.tokens.list()).toMatchObject([{ id, renewing: true }]);

    // Its app says who it is anew, as after it was taken out of the app and put there again.
    const { keys: anew, client: other } = await signedIn(b!, { said: yes({ connection: id }) });
    expect(other).not.toBe(client);
    expect(b!.tokens.list()).toMatchObject([{ id, renewing: false, lastUsedAt: null }]);
    expect(await opens(second.access_token)).toBe(401);
    expect(await renews(app, client, second.refresh_token)).toMatchObject(OVER);
    expect(await opens(anew.access_token)).toContain("agent_ask");
    expect(b!.tokens.list()[0]!.lastUsedAt).toBeWithin(b!.now() - 10 * SECOND, b!.now() + 1);
  });

  test("none, where the one it was let in to was disconnected before it came", async () => {
    await start();
    const waiting = b!.tokens.awaiting({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "chatgpt", now: b!.now(), lastsDays: 90 });
    const { app, grant } = await letIn(b!, { said: yes({ connection: waiting.id }) });
    b!.tokens.revoke(waiting.id, b!.now());
    expect(await app.comes(grant)).toMatchObject(OVER);
    expect(connected()).toEqual([]);
  });

  test("under the name the admin gave it, else its own, else the one its first call gives", async () => {
    await start();
    const named = async (client_name: string | undefined, said = yes()) => {
      const app = appAt(b!);
      const { client_id: client } = await app.registers({ client_name, redirect_uris: [BACK] });
      const { keys, id } = await signedIn(b!, { client, said });
      const before = b!.tokens.nameOf(id);
      await joins(b!, keys.access_token);
      return [before, b!.tokens.nameOf(id), b!.tokens.list().find((one) => one.id === id)!.label];
    };
    expect(await named("openai-mcp", yes({ name: "ChatGPT", app: "chatgpt" }))).toEqual(["ChatGPT", "ChatGPT", "chatgpt"]);
    expect(await named("Claude Code (home)")).toEqual(["Claude Code", "Claude Code", "claude_code"]);
    expect(await named(undefined)).toEqual(["New app", "Zed", "zed"]);
  });
});

describe("what comes in from anywhere", () => {
  test("is a hundred and twenty a minute from one address at most, for keys and giving them back alike", async () => {
    await start();
    const one = appAt(b!, { "x-test-from": "203.0.113.7" });
    const all = await Promise.all(Array.from({ length: 120 }, async (_, n) => (n % 2 ? one.givesBack({ token: "x" }) : (await one.comes({})).status)));
    expect(all.filter((status) => status === 429)).toEqual([]);
    const late = await one.at("/oauth/token", { method: "POST" });
    expect([late.status, late.headers.get("retry-after")]).toEqual([429, "1"]);
    expect((await appAt(b!, { "x-test-from": "203.0.113.8" }).comes({})).status).toBe(401);
  });

  test("is not read past sixteen thousand characters, whatever it says of its length", async () => {
    await start();
    const { at } = appAt(b!);
    const long = JSON.stringify({ redirect_uris: [BACK], pad: "x".repeat(16 * 1024) });
    const unsaid = () => new ReadableStream({ start: (stream) => (stream.enqueue(new TextEncoder().encode(long.slice(0, 9_000))), stream.enqueue(new TextEncoder().encode(long.slice(9_000))), stream.close()) });
    for (const where of ["/oauth/register", "/oauth/token", "/oauth/revoke"]) {
      for (const body of [long, unsaid()]) {
        const response = await at(where, { method: "POST", body });
        expect([where, response.status, ((await response.json()) as { error: string }).error]).toEqual([where, 413, "invalid_request"]);
      }
    }
    expect(b!.bench.db.prepare("SELECT id FROM mcp_clients").all()).toEqual([]);
    // Letters of several bytes come through whole, however they were cut on the way.
    const bytes = new TextEncoder().encode(JSON.stringify({ client_name: "日本語", redirect_uris: [BACK] }));
    const cut = new ReadableStream({ start: (stream) => (stream.enqueue(bytes.slice(0, 18)), stream.enqueue(bytes.slice(18)), stream.close()) });
    expect(((await (await at("/oauth/register", { method: "POST", body: cut })).json()) as { client_name: string }).client_name).toBe("日本語");
  });
});

test("no key, no code and no proof is written down anywhere", async () => {
  await start();
  const { app, client, grant, keys, id } = await signedIn(b!);
  const second = await renews(app, client, keys.refresh_token);
  await opens(second.access_token);
  b!.signIn.answer((await app.asks(client)).id!, null, "mira");
  b!.audit.flush();
  const kept = JSON.stringify(["mcp_tokens", "mcp_clients", "mcp_access", "audit_log"].map((table) => b!.bench.db.prepare(`SELECT * FROM ${table}`).all()));
  expect(kept).toContain(id);
  for (const secret of [grant.code, grant.code_verifier, keys.access_token, keys.refresh_token, second.access_token, second.refresh_token, second.refresh_token.slice(0, 48)]) expect(kept).not.toContain(secret);
  expect(kept).not.toMatch(/nmcp_|nmcr_/);
  // A key that ran out is not kept as a fingerprint either.
  ahead = 2 * HOUR;
  await renews(app, client, second.refresh_token);
  expect(b!.bench.db.prepare("SELECT hash FROM mcp_access").all()).toHaveLength(1);
});

test("what was asked at one address is answered under it, and is no yes at another", async () => {
  await start();
  const proxied = appAt(b!, { "x-forwarded-host": "home.example.com", "x-forwarded-proto": "https" });
  const { client_id: client } = await proxied.registers();
  const verifier = newVerifier();
  const { id } = await proxied.asks(client, { code_challenge: challengeOf(verifier), resource: "https://home.example.com/mcp" });
  const { code, iss } = broughtBack(b!.signIn.answer(id!, yes(), "mira")!.to);
  expect(iss).toBe("https://home.example.com");
  const grant = { grant_type: "authorization_code", client_id: client, code: code!, code_verifier: verifier };
  expect(await appAt(b!).comes({ ...grant, resource: "https://home.example.com/mcp" })).toMatchObject({ status: 400, error: "invalid_target" });
  // OAuth 2.1 leaves the redirect out here: the proof is what counts.
  expect(await proxied.comes({ ...grant, resource: "https://home.example.com/mcp" })).toMatchObject({ status: 200 });
});
