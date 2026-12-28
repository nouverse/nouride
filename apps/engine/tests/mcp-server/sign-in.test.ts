/**
 * An app that signs in to `/mcp` by itself (OAuth 2.1), over real HTTP. First the whole way, as this repository's own MCP
 * client goes it at any server; then by hand, as far as an admin's answer: where an app is told to sign in, who it may
 * say it is, and what it may ask. What comes after a yes is `sign-in-keys.test.ts`'s.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { authorizationRequest, discoverOAuth, exchangeCode, McpAuthRequiredError, McpClient, oauthAuth, OAuthLoginRequiredError, type OAuthTokens, refreshTokens, registerClient, streamableHttpTransport } from "@nouride/mcp";
import { addLogSink } from "@nouride/shared";
import { AppSignInStore } from "@/modules/mcp-server/sign-in.store.ts";
import { type AppBench, appBench } from "./app-bench.ts";
import { appAt, BACK, broughtBack, challengeOf, letIn, newVerifier, signedIn, yes } from "./sign-in-app.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** What the log says was wrong with each sign-in turned down, the newest last. */
const turnedDown: { error?: unknown; why?: unknown }[] = [];
addLogSink(({ message, data }) => void (message === "an app's sign-in was turned down" && turnedDown.push(data ?? {})));

let b: AppBench | undefined;
/** How far the daemon's clock is ahead of this one. */
let ahead = 0;
afterEach(async () => {
  await b?.close();
  b = undefined;
  ahead = 0;
});
const start = async (given: Parameters<typeof appBench>[0] = {}): Promise<AppBench> => (b = await appBench({ now: () => Date.now() + ahead, ...given }));
const audited = (action: string) => (b!.audit.flush(), b!.audit.recent(500).filter((row) => row.action === action));

/** This repository's own client, with what it holds for a server it signed in to. */
const clientWith = (url: string, auth: Parameters<typeof streamableHttpTransport>[0]["auth"]) => new McpClient({ name: "nouride", transport: streamableHttpTransport({ url, ...(auth ? { auth } : {}) }) });

describe("the whole way", () => {
  test("from the address alone to an answer, on through a renewed key, and out once it is disconnected", async () => {
    const { url, signIn, tokens, now } = await start({ turns: [{ text: "Hello." }, { text: "Still here." }] });
    const nothing = clientWith(url, { headers: async () => ({}), unauthorized: async () => false });
    const turnedAway = await nothing.connect().catch((err: unknown) => err);
    if (!(turnedAway instanceof McpAuthRequiredError)) throw new Error(`not asked to sign in: ${String(turnedAway)}`);

    const discovery = await discoverOAuth(url, { challenge: turnedAway.challenge });
    const client = await registerClient(discovery, { redirectUris: [BACK] });
    const request = authorizationRequest(discovery, client, { redirectUri: BACK });
    const sent = await fetch(request.url, { redirect: "manual" });
    expect(sent.status).toBe(303);
    const id = /^\/dashboard\/let-in\?asked=(s[0-9a-f]{32})$/.exec(sent.headers.get("location")!)![1]!;
    expect(signIn.asked(id)).toEqual({ name: "Nouride", host: null, before: [] });

    const back = broughtBack(signIn.answer(id, yes(), "mira")!.to);
    expect(back).toEqual({ code: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), state: request.state, iss: new URL(url).origin });
    // A yes is no connection yet: the app has to come for it.
    expect(tokens.list()).toEqual([]);
    const held: OAuthTokens[] = [await exchangeCode(discovery, client, { code: back.code!, verifier: request.verifier, redirectUri: BACK, now })];
    expect(held[0]).toMatchObject({ scope: "agents", tokenType: "Bearer" });
    expect(tokens.list()).toMatchObject([{ person: "mira", agents: ["nova"], scopes: ["agents"], label: "nouride", name: "Nouride", app: null, signsIn: true, renewing: false, lastsDays: 90 }]);

    const app = clientWith(url, oauthAuth({ tokens: held[0]!, now, refresh: (current) => refreshTokens(discovery, client, current, { now }), onTokens: (next) => void held.push(next) }));
    await app.connect();
    expect((await app.listTools()).map((tool) => tool.name)).toContain("agent_ask");
    expect(JSON.stringify(await app.callTool("agent_ask", { agent: "nova", message: "Hi", wait: 20 }))).toContain("Hello.");
    // The key is good for an hour, and the client sees to that without anybody.
    ahead = HOUR;
    expect(JSON.stringify(await app.callTool("agent_ask", { agent: "nova", message: "And now?", wait: 20 }))).toContain("Still here.");
    expect(held).toHaveLength(2);
    expect(tokens.list()).toHaveLength(1);

    tokens.revoke(tokens.list()[0]!.id, now());
    await expect(app.callTool("agents_list", {})).rejects.toBeInstanceOf(McpAuthRequiredError);
    await expect(refreshTokens(discovery, client, held[1]!)).rejects.toBeInstanceOf(OAuthLoginRequiredError);
    await app.close();
  });
});

describe("where an app is told to sign in", () => {
  const RESOURCE = "/.well-known/oauth-protected-resource";
  const SERVER = "/.well-known/oauth-authorization-server";
  const challenged = async (headers: Record<string, string> = {}, bearer?: string) => {
    const response = await appAt(b!, headers).at("/mcp", { method: "POST", body: "{}", ...(bearer ? { headers: { authorization: `Bearer ${bearer}` } } : {}) });
    return [response.status, response.headers.get("www-authenticate")];
  };
  const read = async (where: string, headers: Record<string, string> = {}) => {
    const response = await appAt(b!, headers).at(where);
    expect(response.headers.get("cache-control")).toBe("no-store");
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };

  test("at its first call without a key, and by the two addresses it then reads", async () => {
    const site = new URL((await start()).url).origin;
    const named = `resource_metadata="${site}${RESOURCE}/mcp"`;
    expect(await challenged()).toEqual([401, `Bearer realm="nouride", ${named}`]);
    expect(await challenged({}, "nmcp_nothing")).toEqual([401, `Bearer realm="nouride", error="invalid_token", ${named}`]);
    for (const where of [RESOURCE, `${RESOURCE}/mcp`]) {
      expect(await read(where)).toEqual({ status: 200, body: { resource: `${site}/mcp`, resource_name: "Nouride", authorization_servers: [site], bearer_methods_supported: ["header"] } });
    }
    expect(await read(SERVER)).toEqual({
      status: 200,
      body: {
        issuer: site,
        authorization_endpoint: `${site}/oauth/authorize`,
        token_endpoint: `${site}/oauth/token`,
        registration_endpoint: `${site}/oauth/register`,
        revocation_endpoint: `${site}/oauth/revoke`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        // PKCE, and never the kind that shows the code's proof with the request.
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        revocation_endpoint_auth_methods_supported: ["none"],
        authorization_response_iss_parameter_supported: true,
      },
    });
  });

  test("under the address the proxy in front was asked at, and on to the dashboard at its own", async () => {
    const { bench } = await start();
    const proxied = { "x-forwarded-host": "home.example.com", "x-forwarded-proto": "https" };
    const site = "https://home.example.com";
    expect(await challenged(proxied)).toEqual([401, `Bearer realm="nouride", resource_metadata="${site}${RESOURCE}/mcp"`]);
    expect((await read(RESOURCE, proxied)).body).toMatchObject({ resource: `${site}/mcp`, authorization_servers: [site] });
    expect((await read(SERVER, proxied)).body).toMatchObject({ issuer: site, token_endpoint: `${site}/oauth/token` });

    const app = appAt(b!, proxied);
    const { client_id: client } = await app.registers();
    // With no address of the dashboard's own to go by, it is where the app came in.
    expect((await app.asks(client)).location).toMatch(/^\/dashboard\/let-in\?asked=/);
    bench.config.dashboard.publicUrl = "http://192.168.0.9:8000";
    const asked = await app.asks(client, { resource: `${site}/mcp` });
    expect(asked).toMatchObject({ status: 303, location: expect.stringMatching(/^http:\/\/192\.168\.0\.9:8000\/dashboard\/let-in\?asked=/) });
    // The app is told whose answer it is by the address it knows, not by the dashboard's.
    expect(broughtBack(b!.signIn.answer(asked.id!, yes(), "mira")!.to).iss).toBe(site);
    // On this very computer, by a port somebody forwarded say, the browser is where the dashboard is too.
    expect((await appAt(b!).asks(client)).location).toMatch(/^\/dashboard\/let-in\?asked=/);
  });

  test("nowhere over plain http from another computer, where a key would be read on its way", async () => {
    await start();
    const lan = { "x-forwarded-host": "192.168.0.9:8000" };
    expect(await challenged(lan)).toEqual([401, 'Bearer realm="nouride"']);
    const words = "it connects with a key, made on Nouride's Connected apps page";
    for (const where of [RESOURCE, `${RESOURCE}/mcp`, SERVER]) {
      expect(await read(where, lan)).toEqual({ status: 404, body: { error: "not_found", error_description: expect.stringContaining(words) } });
    }
    const app = appAt(b!, lan);
    // A person sent there reads it on a page.
    expect(await app.asks("0".repeat(32))).toMatchObject({ status: 404, location: null, page: expect.stringMatching(new RegExp(`^<!doctype html>.*${words}`, "s")) });
    expect(await app.registers()).toMatchObject({ status: 404 });
    expect(await app.comes({})).toMatchObject({ status: 404 });
  });

  test("nowhere while apps are switched off, and whoever was let in waits outside with the rest", async () => {
    const { bench, rpc } = await start();
    const { app, client, keys } = await signedIn(b!);
    const { grant } = await letIn(b!, { client });
    bench.config.mcpServer.enabled = false;
    for (const where of [RESOURCE, `${RESOURCE}/mcp`, SERVER]) expect(await read(where)).toEqual({ status: 404, body: { error: "not_found", path: where } });
    expect(await app.asks(client)).toMatchObject({ status: 404, location: null, page: expect.stringContaining("All apps are paused in this Nouride.") });
    expect(await app.registers()).toMatchObject({ status: 404 });
    expect(await app.comes(grant)).toMatchObject({ status: 404 });
    expect((await rpc(keys.access_token, "tools/list")).status).toBe(404);
    bench.config.mcpServer.enabled = true;
    expect((await rpc(keys.access_token, "tools/list")).status).toBe(200);
  });

  test("an address beside them is nothing at all, and not the dashboard's page of one that is no page", async () => {
    await start();
    const { at } = appAt(b!);
    const others = [["GET", "/.well-known/openid-configuration"], ["GET", "/.well-known/oauth-protected-resource/other"], ["GET", "/oauth/token"], ["GET", "/oauth/register"], ["POST", "/oauth/authorize"], ["GET", "/oauth/keys"], ["POST", SERVER]] as const;
    for (const [method, where] of others) {
      const response = await at(where, { method });
      expect([where, response.status, await response.json()]).toEqual([where, 404, { error: "not_found", path: where }]);
    }
  });
});

describe("an app that says who it is", () => {
  test("is given an id for it, and is called what it calls itself, in letters alone", async () => {
    const app = appAt(await start());
    expect(await app.registers({ client_name: "  Zed\u202E <b>\n", redirect_uris: [BACK], scope: "admin secrets", token_endpoint_auth_method: "client_secret_post" })).toEqual({
      status: 201,
      client_id: expect.stringMatching(/^[0-9a-f]{32}$/),
      client_name: "Zed b",
      redirect_uris: [BACK],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    } as never);
    const nameless = await app.registers({ redirect_uris: [BACK] });
    expect(nameless).not.toHaveProperty("client_name");
    // Which of its servers this is goes without saying here.
    for (const [given, name] of [["Claude Code (nouride)", "Claude Code"], ["Editor (beta) for work", "Editor beta for work"], ["(nouride)", "nouride"]] as const) expect((await app.registers({ client_name: given, redirect_uris: [BACK] })).client_name).toBe(name);
    expect(b!.signIn.asked((await app.asks(nameless.client_id)).id!)).toMatchObject({ name: "", host: null });
  });

  test("names where its person may be sent back to: a site over https, or a program on their own computer", async () => {
    const app = appAt(await start());
    const fits = ["https://claude.ai/api/mcp/auth_callback", "https://app.example.com/back?x=1", "https://app.example.com:8443/", "http://localhost:8080/cb", "http://localhost/cb", "http://127.0.0.1/cb", "http://[::1]:9000/cb"];
    expect(await app.registers({ redirect_uris: fits })).toMatchObject({ status: 201, redirect_uris: fits });
  });

  const NOT_THERE = [
    "http://app.example.com/back", "http://192.168.0.9/back", "http://localhost.example.com/", "http://127.0.0.1.example.com/", "http://localhost@example.com/", "https://mira@app.example.com/back",
    "myapp://back", "javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "blob:https://app.example.com/1", "//app.example.com/back", "/back", "app.example.com", "",
    "https://app.example.com/back#part", "https://app.example.com/back#", "https://app.example.com/ba ck", "https://app.example.com/ba\nck", "https://app.example.com\\@example.org/", "https://app.example.com/\u200Bback", `https://app.example.com/${"a".repeat(2_000)}`,
    7, null, ["https://app.example.com/"],
  ];
  test("and nowhere else, not even as one of several", async () => {
    const { signIn } = await start();
    for (const one of NOT_THERE) {
      for (const redirect_uris of [[one], [BACK, one]]) expect([one, signIn.register({ client_name: "Zed", redirect_uris })]).toEqual([one, { error: "invalid_redirect_uri", why: expect.stringContaining("each https, or http on localhost, with no fragment") }]);
    }
    const app = appAt(b!);
    for (const body of [{}, { redirect_uris: [] }, { redirect_uris: BACK }, { redirect_uris: Array.from({ length: 11 }, () => BACK) }, [BACK], null, 7]) {
      expect([body, await app.registers(body)]).toMatchObject([body, { status: 400, error: "invalid_redirect_uri" }]);
    }
    expect(await app.registers("{")).toMatchObject({ status: 400, error: "invalid_client_metadata" });
    expect(b!.bench.db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM mcp_clients").get()!.n).toBe(0);
  });

  test("is forgotten after a week if nobody let it in, and of more than two hundred of those the oldest goes first", async () => {
    const { bench } = await start();
    const store = new AppSignInStore(bench.db);
    const register = (name: string, now: number) => store.register({ name, redirects: [BACK] }, now, []).id;
    const known = (ids: string[]) => ids.map((id) => store.client(id)?.name ?? null);
    const [letInOnce, old] = [register("let in", 1_000), register("old", 1_001)];
    store.signIn(b!.tokens.awaiting({ person: "mira", agents: ["nova"], scopes: ["agents"], label: "app", now: 1_000, lastsDays: null }).id, letInOnce, 1_002);
    const young = register("young", 1_001 + 7 * DAY - 1);
    expect(known([letInOnce, old, young])).toEqual(["let in", "old", "young"]);
    register("newer", 1_001 + 7 * DAY);
    expect(known([letInOnce, old, young])).toEqual(["let in", null, "young"]);
    // "young" and "newer" are two of them: the hundred and ninety-ninth more is one too many.
    for (let n = 1; n <= 198; n++) register(`one of many ${n}`, 1_002 + 7 * DAY);
    expect(known([letInOnce, young])).toEqual(["let in", "young"]);
    register("the last", 1_002 + 7 * DAY);
    expect(known([letInOnce, young])).toEqual(["let in", null]);
  });

  test("is not forgotten while its person is asked about it, however many others come, nor before it had its keys", async () => {
    const { signIn } = await start();
    const others = (count: number) => {
      for (let n = 0; n < count; n++) expect(signIn.register({ redirect_uris: [BACK] })).toHaveProperty("id");
    };
    const app = appAt(b!);
    const [asking, silent] = [(await app.registers()).client_id, (await app.registers()).client_id];
    // A week old, and its person comes only now.
    ahead = 7 * DAY;
    const verifier = newVerifier();
    const { id } = await app.asks(asking, { code_challenge: challengeOf(verifier) });
    others(201);
    expect((await app.asks(silent)).status).toBe(400);
    const { code } = broughtBack(signIn.answer(id!, yes(), "mira")!.to);
    others(201);
    const grant = { grant_type: "authorization_code", client_id: asking, code: code!, code_verifier: verifier, redirect_uri: BACK };
    expect(await app.comes(grant)).toMatchObject({ status: 200 });
    // One nobody answered is an app like the others again once its time is over.
    const { client_id: left } = await app.registers();
    await app.asks(left);
    ahead = 7 * DAY + 11 * MINUTE;
    others(200);
    expect((await app.asks(left)).status).toBe(400);
  });

  test("is turned away past twenty an hour from one address, and nobody else is for it", async () => {
    await start();
    const [one, other] = [appAt(b!, { "x-test-from": "203.0.113.7" }), appAt(b!, { "x-test-from": "203.0.113.8" })];
    for (let n = 0; n < 20; n++) expect((await one.registers()).status).toBe(201);
    const late = await one.at("/oauth/register", { method: "POST", body: "{}" });
    expect([late.status, Number(late.headers.get("retry-after"))]).toEqual([429, 180]);
    expect(((await late.json()) as { error: string }).error).toBe("temporarily_unavailable");
    expect((await other.registers()).status).toBe(201);
    ahead = 3 * MINUTE;
    expect((await one.registers()).status).toBe(201);
  });
});

describe("what an app asks", () => {
  test("is held to where it said its person comes back to, letter by letter but for a program's port", async () => {
    const app = appAt(await start());
    const site = "https://app.example.com/back?x=1";
    const { client_id: client } = await app.registers({ client_name: "Zed", redirect_uris: [site, BACK, "http://localhost/cb"] });
    for (const redirect_uri of [site, BACK, "http://127.0.0.1:5555/callback", "http://127.0.0.1/callback", "http://localhost/cb", "http://localhost:8080/cb"]) {
      const asked = await app.asks(client, { redirect_uri });
      expect([redirect_uri, asked.status]).toEqual([redirect_uri, 303]);
      expect(b!.signIn.answer(asked.id!, null, "mira")!.to.startsWith(`${redirect_uri}${redirect_uri === site ? "&" : "?"}error=access_denied&`)).toBe(true);
    }
    const others = [
      "https://app.example.com/back", "https://app.example.com/back?x=1&y=2", "https://app.example.com/back/?x=1", "https://app.example.com:8443/back?x=1", "https://APP.example.com/back?x=1", "https://example.org/back?x=1", "http://app.example.com/back?x=1",
      "http://127.0.0.1:43117/callback/", "http://127.0.0.1:43117/callback?x=1", "http://127.0.0.1:43117/other/../callback", "http://127.0.0.2:43117/callback", "http://localhost:43117/callback", "https://127.0.0.1:43117/callback", "http://127.1:43117/callback",
      "http://127.0.0.1:43117@example.org/callback", undefined, "",
    ];
    for (const redirect_uri of others) {
      const { status, location, page } = await app.asks(client, { redirect_uri });
      expect([redirect_uri, status, location]).toEqual([redirect_uri, 400, null]);
      // Nobody is offered a way to an address the app never named. What was wrong is for its maker, in the log.
      expect(turnedDown.pop()).toMatchObject({ error: "invalid_request", why: expect.stringContaining("redirect_uri is not one this app registered") });
      expect(page).toContain("It asked for something Nouride does not give.");
      expect(page).not.toContain("redirect_uri");
      expect(page).not.toContain("Back to");
    }
    // Named twice, it could be read as either.
    expect(await app.asks(client, {}, `&redirect_uri=${encodeURIComponent(BACK)}`)).toMatchObject({ status: 400, location: null });
  });

  test("is turned down on a page in plain words, with the way back to the app, which is told why, for the person to take or not", async () => {
    const { bench } = await start();
    const app = appAt(b!);
    const { client_id: client } = await app.registers();
    const site = new URL(b!.url).origin;
    const pkce = "PKCE is required";
    const refused = [
      [{ code_challenge: undefined }, "invalid_request", pkce],
      [{ code_challenge: undefined, code_challenge_method: undefined }, "invalid_request", pkce],
      [{ code_challenge_method: undefined }, "invalid_request", pkce],
      [{ code_challenge_method: "plain" }, "invalid_request", pkce],
      [{ code_challenge: "short" }, "invalid_request", pkce],
      [{ code_challenge: `${challengeOf("x")}=` }, "invalid_request", pkce],
      [{ response_type: "token" }, "unsupported_response_type", "response_type is code"],
      [{ response_type: undefined }, "unsupported_response_type", "response_type is code"],
      [{ resource: "https://elsewhere.example.com/mcp" }, "invalid_target", `resource is ${site}/mcp`],
      [{ resource: `${site}/other` }, "invalid_target", "resource is"],
      [{ resource: `${site}/mcp?agent=nova` }, "invalid_target", "resource is"],
      [{ resource: "mcp" }, "invalid_target", "resource is"],
    ] as const;
    for (const [said, error, why] of refused) {
      const { status, location, page } = await app.asks(client, said);
      expect([said, status, location]).toEqual([said, 400, null]);
      expect(turnedDown.pop()).toMatchObject({ error, why: expect.stringContaining(why) });
      expect(/<main class="card">(.*)<\/main>/.exec(page)![1]!.replace(/<a .*/, "")).toBe("<h1>This app cannot come in</h1><p>It asked for something Nouride does not give. Start again in the app. If that does not help, connect it with a key.</p>");
      const back = /<a class="go" href="([^"]+)" rel="noreferrer">Back to 127\.0\.0\.1:43117<\/a>/.exec(page)![1]!.replaceAll("&#38;", "&");
      expect(broughtBack(back)).toEqual({ error, error_description: expect.stringContaining(why), state: "its-own", iss: site });
    }
    for (const said of [{}, { resource: `${site}/mcp` }, { resource: `${site}/mcp/` }, { resource: site }, { resource: `${site}/` }]) expect([said, (await app.asks(client, said)).status]).toEqual([said, 303]);
    // One of several places it wants to be let in to is not this one.
    expect((await app.asks(client, { resource: `${site}/mcp` }, "&resource=https://elsewhere.example.com/mcp")).status).toBe(400);
    for (const [said, more] of [[{ state: "s".repeat(4_001) }, ""], [{}, "&state=another"]] as const) {
      expect((await app.asks(client, said, more)).status).toBe(400);
      expect(turnedDown.pop()!.why).toContain("state is said once");
    }
    expect(bench.db.prepare("SELECT * FROM mcp_tokens").all()).toEqual([]);
  });

  test("by one that is not known here, or no more, is told to begin anew; and nothing it wrote is markup there", async () => {
    const app = appAt(await start());
    for (const client of ["", "0".repeat(32), "<script>alert(1)</script>"]) {
      const { status, location, page } = await app.asks(client, { state: "<img src=x>" });
      expect([status, location]).toEqual([400, null]);
      expect(page).toContain("Take Nouride out of the app, add it there again, and sign in.");
      expect(page).not.toContain("<script");
    }
    const { client_id: client } = await app.registers({ redirect_uris: ['https://app.example.com/"><img src=x>'.replaceAll(" ", "%20")] });
    const { page } = await app.asks(client, { redirect_uri: 'https://app.example.com/"><img%20src=x>', response_type: "token", state: '"><script>alert(1)</script>' });
    expect(page).toContain("Back to app.example.com");
    expect(page).not.toContain("<img%20");
    expect(page).not.toContain("<script");
  });

  test("waits ten minutes for one answer, and shows whoever gives it where that goes", async () => {
    const { signIn } = await start();
    const app = appAt(b!);
    const { client_id: client } = await app.registers({ client_name: "ChatGPT", redirect_uris: ["https://\u0430pp.example.com:8443/back", BACK] });
    const asked = (await app.asks(client, { redirect_uri: "https://\u0430pp.example.com:8443/back" })).id!;
    // Its name is its own word. An address in letters that look like another's is shown as what it is.
    expect(signIn.asked(asked)).toEqual({ name: "ChatGPT", host: "xn--pp-6kc.example.com:8443", before: [] });
    expect(signIn.asked("0".repeat(32))).toBeNull();

    const [first, second] = [(await app.asks(client)).id!, (await app.asks(client)).id!];
    expect(broughtBack(signIn.answer(first, null, "mira")!.to)).toEqual({ error: "access_denied", error_description: "the answer on Nouride's page was No", state: "its-own", iss: new URL(b!.url).origin });
    expect([signIn.asked(first), signIn.answer(first, yes(), "mira")]).toEqual([null, null]);
    ahead = 10 * MINUTE - 5_000;
    expect(signIn.asked(second)).not.toBeNull();
    ahead = 10 * MINUTE + 1;
    expect([signIn.asked(second), signIn.answer(second, yes(), "mira")]).toEqual([null, null]);
    expect(audited("mcp_sign_in_allowed")).toEqual([]);
    expect(audited("mcp_sign_in_refused")).toMatchObject([{ actor: "mira", details: { client, name: "ChatGPT", to: "127.0.0.1:43117" } }]);
  });

  test("comes with the connections it was let in to before, the newest first, and with nobody else's", async () => {
    const { signIn, tokens, connect } = await start();
    const { app, client, id } = await signedIn(b!);
    ahead += MINUTE;
    const rio = await signedIn(b!, { client, said: yes({ access: { person: "rio" } }) });
    const gone = await signedIn(b!);
    connect();
    const before = async (of: string) => signIn.asked((await app.asks(of)).id!)!.before;
    expect(await before(client)).toEqual([rio.id, id]);
    expect(await before(gone.client)).toEqual([gone.id]);
    tokens.revoke(gone.id, b!.now());
    expect(await before(gone.client)).toEqual([]);
  });

  test("and what it carries for itself goes back as it was; an app that carries nothing is sent nothing of it", async () => {
    const { signIn } = await start();
    const app = appAt(b!);
    const { client_id: client } = await app.registers();
    const state = 'a&b=c#d "é" +%20';
    expect(broughtBack(signIn.answer((await app.asks(client, { state })).id!, yes(), "mira")!.to)).toMatchObject({ state });
    expect(broughtBack(signIn.answer((await app.asks(client, { state: undefined })).id!, null, "mira")!.to)).toEqual({ error: "access_denied", error_description: "the answer on Nouride's page was No", iss: new URL(b!.url).origin });
  });

  test("is sixty times in a quarter of an hour from one address, and nobody else is turned away for it", async () => {
    await start();
    const [one, other] = [appAt(b!, { "x-test-from": "203.0.113.7" }), appAt(b!, { "x-test-from": "203.0.113.8" })];
    const { client_id: client } = await one.registers();
    for (let n = 0; n < 60; n++) expect((await one.asks(client)).status).toBe(303);
    expect(await one.asks(client)).toMatchObject({ status: 429, location: null, page: expect.stringContaining("There were too many tries from this address.") });
    expect((await other.asks(client)).status).toBe(303);
  });

  test("waits for its yes, whatever nine others send who ask as often as they may", async () => {
    const { signIn } = await start();
    const app = appAt(b!);
    const { client_id: client } = await app.registers();
    const { id } = await app.asks(client);
    const flood = Array.from({ length: 9 }, async (_, n) => {
      const one = appAt(b!, { "x-test-from": `203.0.113.${n}` });
      return await Promise.all(Array.from({ length: 60 }, async () => (await one.asks(client)).id));
    });
    const ids = (await Promise.all(flood)).flat();
    expect(ids.filter((one) => one === null)).toEqual([]);
    expect(ids.filter((one) => signIn.asked(one!) !== null)).toHaveLength(499);
    expect(signIn.asked(id!)).not.toBeNull();
  });

  test("piles up to five hundred at once, and past that whoever has the most there makes room", async () => {
    const { signIn } = await start();
    const { client_id: client } = await appAt(b!).registers();
    const query = new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: BACK, code_challenge: challengeOf(newVerifier()), code_challenge_method: "S256" });
    const ask = (from: string) => (signIn.ask(query, new URL(b!.url).origin, from) as { id: string }).id;
    const wait = (ids: string[]) => ids.map((id) => signIn.asked(id) !== null);

    const first = ask("a person's");
    const flood = Array.from({ length: 499 }, () => ask("one address"));
    expect(wait([first, ...flood])).not.toContain(false);
    const last = ask("somebody else's");
    expect(wait([first, last, ...flood])).toEqual([true, true, false, ...Array.from({ length: 498 }, () => true)]);

    // Of an IPv6 address, all a provider hands out at once counts as one there, however many networks it has.
    ahead = 11 * MINUTE;
    const [plain, beside] = [ask("203.0.113.5"), ask("2001:db8:1:0::/64")];
    const networks = Array.from({ length: 600 }, (_, n) => ask(`2001:db8:0:${n.toString(16)}::/64`));
    expect(wait([plain, beside, networks[101]!, networks[102]!, networks[599]!])).toEqual([true, true, false, true, true]);

    // What is over takes nobody's place: of a crowd that all asked once, and two who came twice since, the crowd's goes.
    ahead += 11 * MINUTE;
    const crowd = Array.from({ length: 498 }, (_, n) => ask(`one of many ${n}`));
    ahead += 9 * MINUTE;
    const twice = [ask("a person's"), ask("a person's")];
    expect(wait([...crowd, ...twice])).not.toContain(false);
    ahead += 2 * MINUTE;
    ask("somebody else's");
    expect(wait(twice)).toEqual([true, true]);
  });
});
