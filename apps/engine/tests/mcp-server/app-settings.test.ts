/**
 * What an admin's app does with Nouride itself, through `/mcp` as an app calls it: its command line, run by an agent's own
 * `nouride` tool, and what is saved, used by its name and kept under one. A value it sends is looked for in every place
 * something is written down or said.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { addLogSink, type LogEntry } from "@nouride/shared";
import type { SecretEntry } from "@/modules/config/settings/secrets.ts";
import { settingsBench } from "../config/settings-bench.ts";
import { eventually } from "../helpers.ts";
import { type AppBench, MIRA_CHAT } from "./app-bench.ts";
import { type CallsBench, callsBench } from "./app-calls-bench.ts";

const logged: LogEntry[] = [];
addLogSink((entry) => void logged.push(entry));

const open: CallsBench[] = [];
afterEach(async () => {
  for (const b of open.splice(0)) await b.close();
  logged.length = 0;
});

/** A daemon whose Mira is an admin, and her app with these scopes. */
async function start(given: Parameters<typeof callsBench>[0] = {}, scopes: Parameters<AppBench["connect"]>[0] = { scopes: ["admin", "secrets"] }) {
  const b = await callsBench(given);
  open.push(b);
  b.accounts.set("usr_mira", { role: "admin" });
  const { value } = b.connect(scopes);
  return { b, value, nouride: (args: unknown, more: Record<string, unknown> = {}) => b.call(value, "nouride_run", { agent: "nova", args, ...more }), set: (args: Record<string, unknown>) => b.call(value, "secret_set", { agent: "nova", ...args }) };
}

const refusal = (text: string) => ({ isError: true, text });
const audited = (b: AppBench, action: string) => (b.audit.flush(), b.audit.recent(500).filter((row) => row.action === action));

const VALUE = "ghp-of-the-household-7Qw2";
/** Everything the daemon wrote down or said to anybody, but what it is there to keep. */
const everywhere = (b: CallsBench): string =>
  JSON.stringify([
    b.audit.flush() ?? b.audit.recent(500),
    b.bench.db.prepare("SELECT * FROM approvals").all(),
    b.bench.db.prepare("SELECT * FROM sessions").all(),
    b.bench.db.prepare("SELECT * FROM events").all(),
    b.gate.pending(),
    b.chat.sent,
    b.chat.settled,
    logged,
  ]);

describe("Nouride's command line", () => {
  test("is run as the agent, and the app reads what it printed", async () => {
    const { b, nouride } = await start();
    expect((await nouride(["agents"])).data).toEqual({ agent: "nova", state: "done", exit_code: 0, output: "ran: agents\nas: nova" } as never);
    expect((await nouride(["help"])).data.output).toStartWith("ran: help");
    expect(audited(b, "tool_exec")[0]).toMatchObject({ agentId: "nova", details: { tool: "nouride", app: "Zed" } });
    expect(audited(b, "mcp_call")[0]).toMatchObject({ actor: "mcp:zed", details: { tool: "nouride_run", person: "mira" } });
    for (const args of [[], "", undefined, [""], {}]) expect(await nouride(args)).toMatchObject(refusal('`args` is a list of words, such as ["agents"]. ["help"] lists every command.'));
  });

  test("what an app does not run never starts, nor asks anybody", async () => {
    const { b, nouride } = await start({ level: "careful" });
    const kept = refusal("An app does not run `nouride mcp-server token`. What it may run: `help`, `version`, `status`, `agents`, `agent`, `gateway`, `provider`, `people`, `access`, `skills`, `config`, `mcp`, `policy`, `grants`, `tool-budget`, `turn-budget`, `secret`. For anything else, ask the agent.");
    expect(await nouride(["mcp-server", "token", "create", "--scopes", "exec"])).toMatchObject(kept);
    for (const args of [["approvals", "allow-once", "apr_1"], ["turns"], ["cron", "add"], ["update"], ["mcp", "login"]]) expect(await nouride(args)).toMatchObject({ isError: true, text: expect.stringMatching(/^An app does not run `nouride /) });
    expect(audited(b, "tool_exec")).toEqual([]);
    expect(b.gate.pending()).toEqual([]);
  });

  test("a change that is asked about at every level asks its person at `trusted` too, and a no is the end of it", async () => {
    const { b, nouride } = await start({ yesWithinMs: 40 });
    const take = ["secret", "take", "github_token", "--from", "kelana"];
    const waiting = (await nouride(take)).data;
    expect(waiting).toMatchObject({ state: "waiting_for_approval", approval: { agent: "nova", tool: "nouride", why: "nova asks: kelana's commands no longer get `github_token`" } });
    await eventually(() => b.chat.sent.length === 1);
    expect(b.chat.sent[0]).toMatchObject({ chatId: MIRA_CHAT, text: expect.stringMatching(/^⏸ \*\*Zed\*\*, a connected app, is waiting on you before running \*\*nouride\*\* as \*\*nova\*\*\./) });
    b.gate.resolve(waiting.approval.id, "deny", MIRA_CHAT);
    expect(await nouride(take)).toMatchObject({ isError: true, text: expect.not.stringContaining("ran:") });
    expect(audited(b, "tool_exec")).toEqual([]);
  });

  test("a setting by its key is asked in its own words, and the same call made again brings the yes to the command", async () => {
    const { keys } = await settingsBench();
    const { b } = await start({ agents: ["nouva", "nix"], byKey: keys, yesWithinMs: 40 });
    const { value } = b.connect({ agents: ["nouva", "nix"], scopes: ["admin"] });
    const change = (agent: string) => b.call(value, "nouride_run", { agent, args: ["config", "set", "missions.max_running", "2"] });
    // The install's are the orchestrator's to change, whoever asks through another.
    expect(await change("nix")).toMatchObject({ isError: true, text: expect.stringContaining("the install's settings are not yours to change") });
    expect(b.gate.pending()).toEqual([]);

    const { approval } = (await change("nouva")).data;
    expect(approval).toMatchObject({ agent: "nouva", tool: "nouride", question: expect.stringMatching(/^nouva asks to change a setting of this install: missions\.max_running, from 3 to 2\./) });
    await eventually(() => b.chat.sent.length === 1);
    expect(b.chat.sent[0]).toMatchObject({ chatId: MIRA_CHAT, text: expect.stringContaining("\nAsked by Zed, a connected app.") });
    b.gate.resolve(approval.id, "allow-once", MIRA_CHAT);
    expect((await change("nouva")).data).toMatchObject({ state: "done", output: `ran: config set missions.max_running 2\nas: nouva\non: ${approval.id}` });
    // That yes was to one change.
    expect((await change("nouva")).data).toMatchObject({ state: "waiting_for_approval", approval: { id: expect.not.stringContaining(approval.id) } });
  });

  test("a password goes in `stdin`: it reaches the command, asks as a credential does, and is written down nowhere", async () => {
    const { b, nouride } = await start({ level: "balanced", yesWithinMs: 40 });
    const args = ["provider", "set", "router", "--stdin"];
    const { data } = await nouride(args, { stdin: VALUE });
    expect(data).toMatchObject({ state: "waiting_for_approval", approval: { why: expect.stringMatching(/it uses \$TMP_SECRET_[0-9A-F]{12} \(a value from Zed\)/) } });
    // Nothing was said in a chat, and no turn read anything: a person is told of neither.
    expect(data.approval.why).not.toMatch(/chat|outside content/);
    b.gate.resolve(data.approval.id, "allow-once", MIRA_CHAT);
    // The same value sent again is the same call.
    const ran = await nouride(args, { stdin: VALUE });
    expect(ran.data).toMatchObject({ state: "done", output: `ran: provider set router --stdin\nas: nova\nfed ${VALUE.length} characters` });
    // Another value is another call, which nobody has said yes to.
    expect((await nouride(args, { stdin: `${VALUE}-new` })).data.state).toBe("waiting_for_approval");
    expect(everywhere(b)).not.toContain(VALUE);
    expect(JSON.stringify([data, ran])).not.toContain(VALUE);
    expect(await nouride(args, { stdin: "x".repeat(100_001) })).toMatchObject(refusal("`stdin` is too long: at most 100000 characters."));
  });

  test("a password typed among the words is refused, and is not said again", async () => {
    const { b, nouride } = await start();
    for (const flag of ["--token", "--key"]) {
      const answer = await nouride(["provider", "add", "router", flag, VALUE]);
      expect(answer).toMatchObject(refusal(`Give the credential in \`stdin\`, with \`--stdin\` in place of \`${flag}\`: what is typed in a command is recorded for good.`));
    }
    expect(everywhere(b)).not.toContain(VALUE);
  });

  test("nor does any other command that has one in it ask for a yes with it", async () => {
    const saved: SecretEntry[] = [{ name: "crm_token", origin: "store", usedBy: [], shadowed: false, fields: {} }];
    const { b, nouride } = await start({ level: "careful", yesWithinMs: 40, saved });
    for (const args of [
      ["mcp", "add", "--name", "crm", "--url", "https://x.example", "--header", `authorization=${VALUE}`],
      ["mcp", "add", "--name", "crm", "--command", "x", "--env", `API_KEY=${VALUE}`],
      ["mcp", "header", "add", "crm", `authorization=${VALUE}`],
      ["provider", "add", "p", "--url", `https://u:${VALUE}@x.example`],
      ["gateway", "add", "--Token", VALUE],
      // In the place of a saved one's name, and where nothing says what it is.
      ["mcp", "add", "--name", "crm", "--command", "x", "--env-secret", `API_KEY=${VALUE}`],
      ["mcp", "header", "add", "crm", `authorization=secret:${VALUE}`],
      ["mcp", "header", "add", "crm", "x-crm=Zq9xW2vB7nM4kL8pTr3s"],
    ]) {
      const answer = await nouride(args);
      expect([args[0], answer.isError, answer.text.includes("is recorded for good"), answer.text.includes(VALUE), answer.text.includes("Zq9x")]).toEqual([args[0], true, true, false, false]);
    }
    expect(b.gate.pending()).toEqual([]);
    expect(everywhere(b)).not.toContain(VALUE);
    expect(everywhere(b)).not.toContain("Zq9x");
    // By its name, it is asked about as any change is.
    expect((await nouride(["mcp", "header", "add", "crm", "authorization=secret:crm_token"])).data.state).toBe("waiting_for_approval");
    // And so is a model of a provider that is called as a credential is.
    b.bench.config.providers["acme-token-plan"] = b.bench.config.providers.test!;
    expect((await nouride(["agent", "set", "nova", "model", "acme-token-plan:glm-5.2"])).data.state).toBe("waiting_for_approval");
    expect(await nouride(["config", "set", "agents.nova.about", "x".repeat(100_000)])).toMatchObject(refusal("That command is too long: at most 100000 characters."));
  });

  test("of what is saved, an app without that permission runs nothing, and `secret set` is a tool of its own", async () => {
    const { b, value, nouride } = await start();
    expect((await nouride(["secret", "list"])).data.output).toStartWith("ran: secret list");
    expect(await nouride(["secret", "set", "github_token", "--stdin"], { stdin: VALUE })).toMatchObject(refusal("Keep one with `secret_set`: what is typed in a command is recorded for good."));
    expect(everywhere(b)).not.toContain(VALUE);
    const settings = b.connect({ scopes: ["admin"] });
    for (const args of [["secret"], ["secrets", "list"], ["secret", "rm", "github_token"]]) expect(await b.call(settings.value, "nouride_run", { agent: "nova", args })).toMatchObject({ isError: true, text: expect.stringMatching(/^An app does not run `nouride secret/) });
    // And one with that permission alone runs no command line at all.
    expect(value).not.toBe(settings.value);
    expect(await b.call(b.connect({ scopes: ["secrets"] }).value, "nouride_run", { agent: "nova", args: ["secret", "rm", "x"] })).toMatchObject(refusal("This app may not change Nouride's settings. Its owner can allow it on Nouride's Connected apps page."));
  });
});

describe("what is saved", () => {
  const entry = (name: string, over: Partial<SecretEntry>): SecretEntry => ({ name, origin: "store", usedBy: [], shadowed: false, fields: {}, ...over });

  test("is listed by name to an app whose agents are handed it: what it is for and in which variable, never what it is", async () => {
    const { b, value } = await start({
      saves: { handed: { GITHUB_TOKEN: VALUE } },
      saved: [
        entry("github_token", { fields: { site: "github.com" }, givenTo: [{ agent: "nova", commands: ["*"] }, { agent: "kelana", commands: ["gh"] }] }),
        entry("deploy-key", { givenTo: [{ agent: "nova", commands: ["make deploy", "ssh"] }] }),
        entry("lost", { origin: "missing", givenTo: [{ agent: "nova", commands: ["*"] }] }),
        // Another agent's, one kept from this agent though its pack names it, and one no agent is handed.
        entry("kelanas_own", { givenTo: [{ agent: "kelana", commands: ["*"] }] }),
        entry("kept_back", { givenTo: [{ agent: "nova", commands: ["gh"] }], notHandedTo: ["nova"] }),
        entry("telegram_token", { usedBy: ["telegram:main"] }),
      ],
    });
    const listed = await b.call(value, "secrets_list");
    expect(listed.data as unknown).toEqual({
      secrets: [
        { secret: "github_token", variable: "$GITHUB_TOKEN", fields: { site: "github.com" }, saved: true, agents: [{ agent: "nova", commands: ["*"] }] },
        { secret: "deploy-key", variable: "$DEPLOY_KEY", saved: true, agents: [{ agent: "nova", commands: ["make deploy", "ssh"] }] },
        { secret: "lost", variable: "$LOST", saved: false, agents: [{ agent: "nova", commands: ["*"] }] },
      ],
    });
    expect(listed.text).not.toContain(VALUE);
    const [offered] = (await b.rpc(value, "tools/list")).result!.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[];
    expect(offered).toBeDefined();
    const hints = Object.fromEntries(((await b.rpc(value, "tools/list")).result!.tools as { name: string; annotations?: { readOnlyHint?: boolean } }[]).map((tool) => [tool.name, tool.annotations?.readOnlyHint ?? false]));
    expect(hints).toEqual({ nouride_run: false, secrets_list: true, secret_set: false });
  });

  test("one an app keeps is asked about first, by its name and whose it becomes, and its value is nowhere but where it is kept", async () => {
    const { b, set } = await start({ level: "balanced", yesWithinMs: 40 });
    const asked = { name: "github_token", value: VALUE, fields: { site: "github.com" } };
    const { data } = await set(asked);
    expect(data).toMatchObject({ agent: "nova", state: "waiting_for_approval", approval: { tool: "secret_save", why: "it keeps a value Zed sent as the secret `github_token`, which every command of nova gets from then on" } });
    expect(b.kept.size).toBe(0);
    await eventually(() => b.chat.sent.length === 1);
    expect(b.chat.sent[0]!.text).toStartWith("⏸ **Zed**, a connected app, is waiting on you before running **secret_save** as **nova**.");
    b.gate.resolve(data.approval.id, "allow-once", MIRA_CHAT);

    const kept = await set(asked);
    expect(kept.data as unknown).toEqual({ agent: "nova", state: "done", output: "Kept it as `github_token`. Every command of nova gets it as $GITHUB_TOKEN." });
    expect(b.kept.get("github_token")).toEqual({ value: VALUE, actor: "agent:nova", fields: { set: { site: "github.com" } } });
    expect(b.bound).toEqual([["nova", "github_token"]]);
    expect(everywhere(b)).not.toContain(VALUE);
    expect(JSON.stringify([data, kept])).not.toContain(VALUE);
  });

  test("a name that is taken is refused before anybody is asked, unless it is to be replaced, which the question says", async () => {
    const { b, set } = await start({ level: "careful", yesWithinMs: 40 });
    b.kept.set("github_token", { value: "the one before", actor: "gading" });
    expect(await set({ name: "github_token", value: VALUE })).toMatchObject({ isError: true, text: expect.stringContaining("`github_token` is already set") });
    expect(b.gate.pending()).toEqual([]);
    const { data } = await set({ name: "github_token", value: VALUE, replace: true });
    expect(data.approval.why).toBe("it replaces the stored secret `github_token` with a value Zed sent");
    b.gate.resolve(data.approval.id, "allow-once", MIRA_CHAT);
    expect((await set({ name: "github_token", value: VALUE, replace: true })).data.output).toBe("Replaced `github_token`. Every command of nova gets it as $GITHUB_TOKEN.");
    expect(b.kept.get("github_token")!.value).toBe(VALUE);
    expect(everywhere(b)).not.toContain(VALUE);
  });

  test("nothing is kept, held or asked about where a call cannot be made", async () => {
    const { b, set } = await start({ level: "careful" });
    expect(await set({ value: VALUE })).toMatchObject(refusal("`name` is what to call it."));
    expect(await set({ name: "a_key" })).toMatchObject(refusal("`value` is the password or key to save."));
    expect(await set({ name: "a_key", value: "  " })).toMatchObject(refusal("`value` is the password or key to save."));
    expect(await set({ name: "a_key", value: "x".repeat(100_001) })).toMatchObject(refusal("That value is too long: at most 100000 characters."));
    expect(await set({ name: "a_key", value: VALUE, agent: "kelana" })).toMatchObject(refusal("This app may name nova."));
    expect(b.held.values()).toEqual({});
    // A name no secret can have, and fields that are none, are the tool's to refuse.
    expect((await set({ name: "a key!", value: VALUE })).isError).toBe(true);
    expect((await set({ name: "a_key", value: VALUE, fields: "github.com" })).isError).toBe(true);
    expect(b.gate.pending()).toEqual([]);
    expect(b.kept.size).toBe(0);
    expect(everywhere(b)).not.toContain(VALUE);
  });

  test("a value is held for that connection's calls alone: neither the person's chats nor another app reach it", async () => {
    const { b, set } = await start({ level: "careful", yesWithinMs: 40 });
    await set({ name: "a_key", value: VALUE });
    const [handle] = Object.keys(b.held.values());
    expect(handle).toMatch(/^TMP_SECRET_[0-9A-F]{12}$/);
    const other = b.connect({ name: "Codex", scopes: ["exec", "secrets"] });
    expect(await b.run(other.value, `echo "$${handle}"`)).toMatchObject({ isError: true, text: expect.stringContaining("is not held in this conversation") });
  });
});
