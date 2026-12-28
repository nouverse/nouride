/**
 * An app and the one dashboard account it acts by. Its person is shut out by that account, removed, taken off them or let
 * in no more, and the app with them, on its very next call to `/mcp` over real HTTP. Where an account is removed, that is
 * by the real route, with the accounts and People as the daemon keeps them.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { SecretStore } from "@nouride/secrets";
import { APP_GATEWAY_ID } from "@nouride/shared";
import type { UserRole } from "@nouride/wire";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import type { NewToken } from "@/modules/mcp-server/tokens.store.ts";
import { personFileText } from "@/modules/people/files.ts";
import type { Principal } from "@/modules/users/auth.ts";
import { type UserRecord, UserStore } from "@/modules/users/users.store.ts";
import { registerUserRoutes } from "@/modules/web/control/routes/users.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";
import { eventually } from "../helpers.ts";
import { type AppBench, appBench, MIRA, MIRA_CHAT, turnsOf } from "./app-bench.ts";
import { listens, listsOf, newsOf } from "./app-listener.ts";
import { letIn, renews, signedIn } from "./sign-in-app.ts";

let b: AppBench | undefined;
afterEach(async () => {
  await b?.close();
  b = undefined;
});
const start = async (given: Parameters<typeof appBench>[0] = {}): Promise<AppBench> => (b = await appBench(given));

const CHAT = `telegram:${MIRA_CHAT}`;
/** All that is given with no admin's account. */
const MOST: Pick<NewToken, "scopes"> = { scopes: ["agents", "missions", "schedules", "approvals", "memory:write", "personas"] };
const OUT = "The person this app acts for is not let in to Nouride now, so the app reads and does nothing here. An admin of Nouride can say why.";
const GONE = "The account this app was connected under is not its person's any more, so the app reads and does nothing here. An admin can set it up again on Nouride's Connected apps page.";

const offered = async (one: AppBench, value: string): Promise<string[] | number> => {
  const { status, result } = await one.rpc(value, "tools/list");
  return status === 200 ? (result!.tools as { name: string }[]).map(({ name }) => name) : status;
};
/** Whose accounts are whose from now on, as People has it. */
const people = (one: AppBench, ids: Record<string, string[]>) => {
  for (const person of one.bench.config.people) if (ids[person.key]) person.ids = ids[person.key]!;
};

/** Nouride with accounts of these names, each with its role, the first of them the admin who asks; and the route that removes one. */
async function house(roles: Record<string, UserRole>) {
  let accounts!: UserStore;
  const one = await start({ users: (db) => (accounts = new UserStore({ db })) });
  const { config, dataDir } = one.bench;
  const users: UserRecord[] = [];
  for (const [username, role] of Object.entries(roles)) users.push(await accounts.create({ username, role, createdBy: "test" }));
  const id = (username: string) => users.find((user) => user.username === username)!.id;

  const dir = join(dataDir, "settings");
  mkdirSync(join(dir, "people"), { recursive: true });
  writeFileSync(join(dir, "config.toml"), '[daemon]\nname = "nouride"\n');
  for (const { key, name } of config.people) writeFileSync(join(dir, "people", `${key}.toml`), personFileText({ key, name }));
  const secrets = await SecretStore.open(dir, {});
  const settings = new SettingsService({ config, configPath: join(dir, "config.toml"), secrets, providers: new ProviderRegistry(config.providers, secrets), gatewayStatus: () => new Map(), retireGateway: async () => ({ stopped: true, loggedOut: true }) });

  const control: ControlApp = new Hono();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: users[0]!.username, role: "admin", user: users[0]! } as Principal);
    await next();
  });
  registerUserRoutes(control, { users: accounts, settings, mcpTokens: one.tokens, audit: one.audit } as unknown as ControlDeps);
  return {
    ...one,
    id,
    /** On People: these are this person's accounts. */
    has: async (key: string, ...ids: string[]) => void expect(await settings.savePerson({ person: { key, name: key === "mira" ? "Mira" : "Rio", ids } })).toMatchObject({ ok: true }),
    remove: async (username: string) => {
      const answer = await control.request(`/users/${id(username)}`, { method: "DELETE" });
      return { status: answer.status, ...((await answer.json()) as { ok?: true; plain?: string }) };
    },
    idsOf: (key: string) => config.people.find((person) => person.key === key)!.ids,
    revoked: () => (one.audit.flush(), one.audit.recent(500).filter(({ action }) => action === "mcp_token_revoked")),
  };
}

describe("an account that is removed", () => {
  test("takes the apps that acted by it with it, and no other of its person's or anybody's", async () => {
    const h = await house({ root: "admin", mira: "viewer", before: "admin", rio: "operator" });
    await h.has("mira", `web:${h.id("before")}`, CHAT);
    await h.has("rio", `web:${h.id("rio")}`);
    const [codex, cursor] = [h.connect({ label: "codex" }), h.connect({ person: "rio", label: "cursor" })];
    // The account she has first now is a viewer's.
    await h.has("mira", `web:${h.id("mira")}`, `web:${h.id("before")}`, CHAT);
    const zed = h.connect(MOST);
    const { app, client, keys, id } = await signedIn(h);
    expect([await offered(h, codex.value), await offered(h, zed.value), await offered(h, keys.access_token)]).toEqual([
      expect.arrayContaining(["agent_ask"]),
      expect.not.arrayContaining(["agent_ask"]),
      ["agents_list", "conversation_read", "conversations_list"],
    ]);

    expect(await h.remove("mira")).toEqual({ status: 200, ok: true });
    expect([await offered(h, zed.value), await offered(h, keys.access_token)]).toEqual([401, 401]);
    expect(await renews(app, client, keys.refresh_token!)).toMatchObject({ status: 400, error: "invalid_grant" });
    for (const value of [codex.value, cursor.value]) expect(await offered(h, value)).toContain("agent_ask");
    expect(h.idsOf("mira")).toEqual([`web:${h.id("before")}`, CHAT]);
    expect(h.tokens.list().map(({ label }) => label)).toEqual(["codex", "cursor"]);
    const rows = h.revoked();
    expect(rows.map(({ actor, details }) => [actor, details])).toEqual(expect.arrayContaining([zed.id, id].map((one) => ["root", { id: one, person: "mira", why: "their account was removed" }])));
    expect(rows).toHaveLength(2);
  });

  test("where it may not be, keeps every app", async () => {
    const h = await house({ root: "admin", rio: "operator" });
    await h.has("mira", `web:${h.id("root")}`, CHAT);
    const { value } = h.connect();
    expect(await h.remove("root")).toMatchObject({ status: 400, plain: "You cannot remove your own account. Ask another admin to do it." });
    expect(await offered(h, value)).toContain("agent_ask");
    expect(h.revoked()).toEqual([]);
  });

  test("before an app came for its keys, leaves the yes it had been given with nothing to open", async () => {
    const h = await house({ root: "admin", mira: "operator", other: "operator" });
    await h.has("mira", `web:${h.id("mira")}`, `web:${h.id("other")}`, CHAT);
    const { app, client, grant } = await letIn(h);
    await h.remove("mira");
    expect(await app.comes(grant)).toMatchObject({ status: 400, error: "invalid_grant", error_description: "this code is not good any more, or was never this app's: sign in again" });
    expect(h.tokens.list()).toEqual([]);
    // Asked again, a yes is for the account she has now.
    const again = await letIn(h, { app, client });
    expect(await app.comes(again.grant)).toMatchObject({ status: 200, scope: "agents" });
    expect(h.tokens.list()).toMatchObject([{ account: `web:${h.id("other")}` }]);
  });
});

describe("an account that is its person's no more", () => {
  test("leaves its app with nothing: no other account of theirs takes its place, nor their chat, nor whoever has it now", async () => {
    const h = await start({ turns: [{ text: "It is noon." }] });
    h.accounts.set("usr_other", { role: "admin" });
    const zed = h.connect(MOST);
    const had = await offered(h, zed.value);
    expect(had).toEqual(expect.arrayContaining(["agent_ask", "approval_answer", "memory_save_conversation", "persona_read"]));
    for (const ids of [{ mira: ["web:usr_other", CHAT] }, { mira: [CHAT] }, { mira: [] }, { mira: [CHAT], rio: [MIRA, "telegram:555"] }] as Record<string, string[]>[]) {
      people(h, { rio: ["telegram:555"], ...ids });
      expect([ids, await offered(h, zed.value)]).toEqual([ids, []]);
      expect(await h.call(zed.value, "agent_ask", { agent: "nova", message: "What time is it?" })).toMatchObject({ isError: true, text: GONE });
    }
    expect(h.bench.requests).toEqual([]);
    // Hers again, it goes on as before, and by that account whichever of hers stands first.
    people(h, { mira: [CHAT, "web:usr_other", MIRA], rio: ["telegram:555"] });
    expect(await offered(h, zed.value)).toEqual(had);
    const { data } = await h.call(zed.value, "agent_ask", { agent: "nova", message: "What time is it?" });
    expect([data.reply, turnsOf(h, data.conversation).map(({ senderId }) => senderId)]).toEqual(["It is noon.", [MIRA]]);
  });

  test("is let go of by an admin who sets the app up again or changes it: it goes by the account they have now", async () => {
    const h = await start();
    h.accounts.set("usr_other", { role: "viewer" });
    const [zed, codex, claude] = [h.connect(), h.connect({ label: "codex" }), await signedIn(h)];
    const theirs = [zed.value, codex.value, claude.keys.access_token];
    people(h, { mira: ["web:usr_other", CHAT] });
    for (const value of theirs) expect(await offered(h, value)).toEqual([]);
    const { value: again } = h.tokens.renew(zed.id, Date.now())!;
    h.tokens.change(codex.id, { lastsDays: 30 }, Date.now());
    h.tokens.renew(claude.id, Date.now());
    // That one may only look. What each held goes on, beside the new key of the one that was given one.
    for (const value of [...theirs, again!]) expect(await offered(h, value)).toEqual(["agents_list", "conversation_read", "conversations_list"]);
    expect(h.tokens.list().map(({ account }) => account)).toEqual(["web:usr_other", "web:usr_other", "web:usr_other"]);
  });
});

describe("an account that is let in no more", () => {
  test("has an app that is given nothing, told nothing and refused everything, and all of it again once it is let in", async () => {
    const h = await start({ turns: [{ text: "It is noon." }, { text: "Still noon." }] });
    h.accounts.set("usr_mira", { role: "admin" });
    const zed = h.connect(MOST);
    const { data } = await h.call(zed.value, "agent_ask", { agent: "nova", message: "What time is it?" });
    // A question of hers in a chat of her own, which this app may answer.
    h.bench.sessions.keepOpened({ agentId: "nova", gatewayId: "telegram:main", chatId: MIRA_CHAT }, CHAT);
    void h.gate.request({ agentId: "nova", gatewayId: "telegram:main", gateway: "telegram", chatId: MIRA_CHAT, senderId: MIRA_CHAT, tool: "exec", params: { command: "rm -rf ./old" }, reason: "it deletes", grantable: false, autoCoverable: false });
    const asks = async () => (await h.call(zed.value, "approvals_list")).data?.approvals?.map(({ what }) => what);
    await eventually(() => h.gate.pending().length === 1);
    expect(await asks()).toEqual(["rm -rf ./old"]);
    const all = async () => ({
      told: (await h.rpc(zed.value, "initialize", { protocolVersion: "2025-06-18" })).result!.instructions,
      tools: await offered(h, zed.value),
      prompts: (await h.rpc(zed.value, "prompts/list")).result!.prompts,
      resources: (await h.rpc(zed.value, "resources/list")).result!.resources,
    });
    const before = await all();
    const [prompt, resource] = [(before.prompts as { name: string }[])[0]!.name, (before.resources as { uri: string }[])[0]!.uri];
    const pages = async () => [(await h.rpc(zed.value, "prompts/get", { name: prompt })).result, (await h.rpc(zed.value, "resources/read", { uri: resource })).result];
    expect((await pages()).every(Boolean)).toBe(true);
    const stream = await listens(h, zed.value);

    h.accounts.set("usr_mira", { role: "admin", out: true });
    expect(await all()).toEqual({ told: `Nouride. ${OUT}`, tools: [], prompts: [], resources: [] });
    expect(await pages()).toEqual([undefined, undefined]);
    const [question] = h.gate.pending();
    const calls: [string, object][] = [
      ["agents_list", {}],
      ["agent_ask", { agent: "nova", message: "Hi" }],
      ["conversations_list", {}],
      ["conversation_read", { conversation: data.conversation }],
      ["conversation_send", { conversation: data.conversation, message: "Hi" }],
      ["approvals_list", {}],
      ["approval_answer", { id: question!.id, answer: "allow" }],
      ["persona_read", { agent: "nova", file: "soul" }],
      ["command_run", { agent: "nova", command: "true" }],
      ["no_such_tool", {}],
    ];
    for (const [tool, args] of calls) expect([tool, await h.call(zed.value, tool, args as Record<string, unknown>)]).toEqual([tool, { text: OUT, isError: true, data: undefined as never, parts: [] }]);
    expect(h.gate.pending()).toHaveLength(1);
    expect(h.bench.requests).toHaveLength(1);
    // The stream it had open hears that there is nothing for it to use, and not that its agent answered.
    const { sessionId } = turnsOf(h, data.conversation)[0]!;
    const answers = () => h.bench.turns.finish(h.bench.turns.begin({ sessionId, agentId: "nova", gatewayId: APP_GATEWAY_ID, chatId: data.conversation, senderId: MIRA, prompt: "Go on" }), { status: "done", reply: "Done." });
    answers();
    await eventually(() => listsOf(stream).length === 3);
    expect([listsOf(stream), newsOf(stream)]).toEqual([["tools", "prompts", "resources"], []]);

    h.accounts.set("usr_mira", { role: "admin" });
    expect(await all()).toEqual(before);
    expect((await h.call(zed.value, "conversation_read", { conversation: data.conversation })).isError).toBe(false);
    expect(await asks()).toEqual(["rm -rf ./old"]);
    answers();
    await eventually(() => newsOf(stream).length > 0);
    expect([listsOf(stream).length, newsOf(stream).map(({ data: told }) => told!.event)]).toEqual([6, ["conversation"]]);
    stream.leave();
  });

  test("has an app that keeps listening and is nobody to be asked", async () => {
    const h = await start();
    h.accounts.set("usr_mira", { role: "admin", out: true });
    const { value } = h.connect(MOST);
    const kept = await listens(h, value);
    expect([kept.status, h.reach.hasWatcher()]).toEqual([200, false]);
    h.accounts.set("usr_mira", { role: "admin" });
    const open = await listens(h, value);
    expect(h.reach.hasWatcher()).toBe(true);
    for (const stream of [kept, open]) stream.leave();
  });
});

describe("somebody with no account of the dashboard's", () => {
  test("has an app that does as they do in their chat, and once they have an account goes by that one alone", async () => {
    const h = await start({ turns: [{ text: "Hello, Rio." }] });
    const cursor = h.connect({ person: "rio" });
    expect((await h.call(cursor.value, "agent_ask", { agent: "nova", message: "Hi" })).data).toMatchObject({ state: "done", reply: "Hello, Rio." });
    h.accounts.set("usr_rio", { role: "viewer" });
    people(h, { rio: ["telegram:555", "web:usr_rio"] });
    expect(await offered(h, cursor.value)).toEqual(["agents_list", "conversation_read", "conversations_list"]);
    // Gone again, it is not let back in by the chat it once went by.
    h.accounts.delete("usr_rio");
    people(h, { rio: ["telegram:555"] });
    expect(await offered(h, cursor.value)).toEqual([]);
    expect(await h.call(cursor.value, "agents_list")).toMatchObject({ isError: true, text: GONE });
  });

  test("is one whose id on People is an account's that is not there", async () => {
    const h = await start({ turns: [{ text: "Hello, Mira." }] });
    h.accounts.clear();
    people(h, { mira: ["web:usr_reset", "web:terminal", CHAT] });
    const zed = h.connect();
    expect(h.tokens.list()).toMatchObject([{ account: null }]);
    const { data } = await h.call(zed.value, "agent_ask", { agent: "nova", message: "Hi" });
    expect(data).toMatchObject({ state: "done", reply: "Hello, Mira." });
    // It asked as whom her chat knows, never as an account nobody has.
    expect(turnsOf(h, data.conversation).map(({ senderId }) => senderId)).toEqual([CHAT]);
  });
});
