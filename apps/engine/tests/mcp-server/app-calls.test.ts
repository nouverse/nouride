/**
 * A command an app runs by itself, as one of its person's agents, through `/mcp` as an app calls it: that agent's own
 * `exec` runs it, for real, behind the real gate. Who may, whose yes it waits for, what it is handed of what is saved, and
 * what of it the app reads.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { APP_GATEWAY_ID } from "@nouride/shared";
import { directChat } from "@/modules/gateways/app.ts";
import { SCOPES, type Scope } from "@/modules/mcp-server/scopes.ts";
import { setDataDir } from "@/modules/tools/credential-files.ts";
import { envelope, eventually, tempDir } from "../helpers.ts";
import { eachItsOwnUser, MIRA, MIRA_CHAT, type AppBench } from "./app-bench.ts";
import { CALLED, type CallsBench, callsBench, holding } from "./app-calls-bench.ts";

const open: CallsBench[] = [];
afterEach(async () => {
  for (const b of open.splice(0)) await b.close();
});
async function start(given?: Parameters<typeof callsBench>[0]): Promise<CallsBench> {
  const b = await callsBench(given);
  open.push(b);
  return b;
}

const refusal = (text: string) => ({ isError: true, text });
/** A command that changes something, so it is asked about where the agent's level asks. */
const TOUCH = "touch made && echo hello";
const offered = async (b: AppBench, value: string) => (await b.rpc(value, "tools/list")).result!.tools as { name: string; description: string; inputSchema: { properties: Record<string, { enum?: string[]; description: string }> } }[];
/** The audit's rows of one action, newest first. */
const audited = (b: AppBench, action: string) => (b.audit.flush(), b.audit.recent(500).filter((row) => row.action === action));
const admin = (b: AppBench) => void b.accounts.set("usr_mira", { role: "admin" });

describe("who may", () => {
  const NEEDS: Record<string, [Scope, string]> = {
    command_run: ["exec", "run commands"],
    nouride_run: ["admin", "change Nouride's settings"],
    secrets_list: ["secrets", "use saved secrets"],
    secret_set: ["secrets", "use saved secrets"],
  };
  const ASKS = { agent: "nova", command: "echo hello", args: ["agents"], name: "a_key", value: "a-value-of-its-own" };

  test("each needs a permission of its own: without it, it is neither offered nor done, with every other one on", async () => {
    const b = await start();
    admin(b);
    for (const [tool, [scope, what]] of Object.entries(NEEDS)) {
      const without = b.connect({ scopes: SCOPES.filter((one) => one !== scope) });
      expect((await offered(b, without.value)).map((one) => one.name)).not.toContain(tool);
      expect(await b.call(without.value, tool, ASKS)).toMatchObject(refusal(`This app may not ${what}. Its owner can allow it on Nouride's Connected apps page.`));
      const alone = b.connect({ scopes: [scope] });
      expect((await offered(b, alone.value)).map((one) => one.name).sort()).toEqual(Object.keys(NEEDS).filter((one) => NEEDS[one]![0] === scope).sort());
    }
    expect(audited(b, "tool_exec")).toEqual([]);
    expect(b.gate.pending()).toEqual([]);
  });

  // Where a command runs as Nouride's own user it reaches what an admin does, so there it is among these.
  for (const [install, theirs] of [["a user of its own for each agent", ["nouride_run", "secrets_list", "secret_set"]], ["one user for all", ["command_run", "nouride_run", "secrets_list", "secret_set"]]] as const) {
    test(`what is an admin's app's alone goes by what its person is at each call, on an install with ${install}`, async () => {
      const b = await start();
      if (theirs.length === 3) eachItsOwnUser();
      const { value } = b.connect({ scopes: ["exec", "admin", "secrets"] });
      const names = async () => (await offered(b, value)).map((one) => one.name);
      const only = (tool: string) => refusal(`Only an app that acts for an admin may ${NEEDS[tool]![1]}, and its owner is not one here.`);
      const othersOnly = async () => {
        expect(await names()).toEqual(Object.keys(NEEDS).filter((tool) => !(theirs as readonly string[]).includes(tool)));
        for (const tool of theirs) expect([tool, await b.call(value, tool, ASKS)]).toEqual([tool, expect.objectContaining(only(tool))]);
        // As anybody may who can ask the agent for it.
        if (theirs.length === 3) expect((await b.run(value, "echo hello")).data).toMatchObject({ state: "done", output: "hello" });
      };
      b.accounts.set("usr_mira", { role: "operator" });
      await othersOnly();
      admin(b);
      expect(await names()).toEqual(Object.keys(NEEDS));
      expect((await b.call(value, "nouride_run", ASKS)).data.output).toContain("ran: agents");
      expect((await b.run(value, "echo hello")).data).toMatchObject({ state: "done", output: "hello" });
      // No admin any more, or one whose account is not let in: none of it from the next call on.
      b.accounts.set("usr_mira", { role: "operator" });
      await othersOnly();
      b.accounts.set("usr_mira", { role: "admin", out: true });
      for (const tool of Object.keys(NEEDS)) expect([tool, (await b.call(value, tool, ASKS)).isError]).toEqual([tool, true]);
      expect(b.kept.size).toBe(0);
      // Somebody with no account at all is no admin either, whatever the connection was given.
      const rios = b.connect({ person: "rio", scopes: ["exec", "admin", "secrets"] });
      for (const tool of theirs) expect([tool, await b.call(rios.value, tool, ASKS)]).toEqual([tool, expect.objectContaining(only(tool))]);
    });
  }

  test("an app of somebody who may only read runs nothing", async () => {
    const b = await start();
    eachItsOwnUser();
    b.accounts.set("usr_mira", { role: "viewer" });
    const { value } = b.connect({ scopes: ["exec"] });
    expect(await offered(b, value)).toEqual([]);
    expect(await b.run(value, "echo hello")).toMatchObject(refusal("The account of the person this app acts for may only read here, so nothing is sent or changed for them."));
    expect(audited(b, "tool_exec")).toEqual([]);
  });

  test("as an agent that has the tool, and as no other: only those are named, and none is offered where none has it", async () => {
    const b = await start({ agents: [{ id: "nova", configToml: holding(CALLED) }, { id: "kelana", configToml: holding(["look"]) }] });
    admin(b);
    const both = b.connect({ agents: ["kelana", "nova"], scopes: ["exec", "admin", "secrets"] });
    for (const { name, inputSchema } of await offered(b, both.value)) {
      if (name !== "secrets_list") expect([name, inputSchema.properties.agent]).toEqual([name, { type: "string", enum: ["nova"], description: "Which agent: nova (Nova)." } as never]);
    }
    expect(await b.run(both.value, "echo hello", { agent: "kelana" })).toMatchObject(refusal("Kelana has no terminal in Nouride. Of this app's agents, nova can do this."));
    expect(await b.call(both.value, "nouride_run", { ...ASKS, agent: "kelana" })).toMatchObject(refusal("Kelana has no part in Nouride's settings. Of this app's agents, nova can do this."));
    expect(await b.call(both.value, "secret_set", { ...ASKS, agent: "kelana" })).toMatchObject(refusal("Kelana keeps no secrets. Of this app's agents, nova can do this."));

    const kelanas = b.connect({ agents: ["kelana"], scopes: ["exec", "admin", "secrets"] });
    expect((await offered(b, kelanas.value)).map((one) => one.name)).toEqual(["secrets_list"]);
    expect(await b.run(kelanas.value, "echo hello", { agent: "kelana" })).toMatchObject(refusal("Kelana has no terminal in Nouride. Of this app's agents, none can do this."));
    // Another agent of the house is not there for it, and is not said to be.
    for (const agent of ["nova", "nobody", "", undefined]) expect(await b.run(kelanas.value, "echo hello", { agent })).toMatchObject(refusal("This app may name no agent."));
    expect(audited(b, "tool_exec")).toEqual([]);
  });

  test("not as one that is asleep, is switched off, or takes no messages from its person", async () => {
    const b = await start({ agents: [{ id: "nova" }, { id: "kelana", configToml: holding(CALLED, "[agent]\nenabled = false\n\n") }, { id: "sari", configToml: holding(CALLED, '[security]\nsender_allowlist = ["telegram:555"]\n\n') }] });
    const { value } = b.connect({ agents: ["nova", "kelana", "sari"], scopes: ["exec"] });
    expect(await b.run(value, "echo hello", { agent: "kelana" })).toMatchObject(refusal("Kelana cannot work now: switched off in its pack."));
    expect(await b.run(value, "echo hello", { agent: "sari" })).toMatchObject(refusal("Sari does not take messages from Mira."));
    b.bench.registry.pause("nova");
    expect(await b.run(value, "echo hello")).toMatchObject(refusal("Nova is asleep, and takes no work until a person wakes it."));
    expect(audited(b, "tool_exec")).toEqual([]);
    b.bench.registry.resume("nova");
    expect((await b.run(value, "echo hello")).data).toMatchObject({ state: "done", output: "hello" });
  });

  test("as one whose model cannot be reached now, since none is asked", async () => {
    const b = await start({ agentToml: '[llm]\nprovider = "nowhere"\n\n[tools]\nenabled = ["exec"]\n', configure: (config) => void (config.providers.nowhere = { ...config.providers.test!, apiKeySecret: "never_saved" }) });
    const { value } = b.connect({ scopes: ["agents", "exec"] });
    expect(await b.call(value, "agent_ask", { agent: "nova", message: "Hello" })).toMatchObject({ isError: true, text: expect.stringContaining("Nova cannot work now") });
    expect((await b.run(value, "echo hello")).data).toMatchObject({ state: "done", output: "hello" });
  });
});

describe("a command", () => {
  test("runs in the agent's folder with its shell, and its app reads what it printed and how it ended", async () => {
    const b = await start();
    const { value } = b.connect({ scopes: ["exec"] });
    expect((await b.run(value, "echo milk > list.txt && echo bread >> list.txt && wc -l < list.txt")).data).toEqual({ agent: "nova", state: "done", exit_code: 0, output: "2" } as never);
    // The same folder, and an end that is no success is the command's own word, not a refusal.
    const failed = await b.run(value, "cat list.txt; echo not good >&2; exit 3", { agent: "Nova" });
    expect(failed).toMatchObject({ isError: false, data: { agent: "nova", state: "done", exit_code: 3, output: "milk\nbread\n[stderr]\nnot good" } });
    expect((await b.run(value, "pwd", { cwd: "/etc" })).isError).toBe(true);
    expect(await b.run(value, "  ")).toMatchObject(refusal("`command` is what to run."));
    expect(await b.run(value, "x".repeat(100_001))).toMatchObject(refusal("That command is too long: at most 100000 characters."));
    expect(b.bench.requests).toEqual([]);
  });

  test("as an agent on a coding CLI it runs in the folder that agent works in, and as any other in the shared one", async () => {
    const b = await start({ agents: [{ id: "nova", configToml: holding(CALLED, '[external]\ncli = "claude-code"\n\n') }, "kelana"] });
    const { value } = b.connect({ agents: ["nova", "kelana"], scopes: ["exec"] });
    expect((await b.run(value, "pwd")).data.output).toEndWith("/private/nova");
    expect((await b.run(value, "pwd", { agent: "kelana" })).data.output).toEndWith("/shared");
  });

  test("is on record as the app's: once by the connection's name, once as the agent's tool, with the app named", async () => {
    const b = await start();
    const { id, value } = b.connect({ scopes: ["exec"], label: "zed", name: "Zed" });
    await b.run(value, "echo hello");
    const [call] = audited(b, "mcp_call");
    expect(call).toMatchObject({ actor: "mcp:zed", details: { connection: id, person: "mira", tool: "command_run" } });
    const [ran] = audited(b, "tool_exec");
    expect(ran).toMatchObject({ agentId: "nova", actor: MIRA, details: { tool: "exec", app: "Zed", args: { command: "echo hello", background: false } } });
  });

  test("waits for its person's yes where the agent's own would, in their chat, which says whose it is", async () => {
    const b = await start({ level: "careful" });
    const { value } = b.connect({ scopes: ["exec"] });
    const call = b.run(value, TOUCH);
    const { id } = await b.asked();
    await eventually(() => b.chat.sent.length === 1);
    expect(b.chat.sent[0]).toMatchObject({ gatewayId: "telegram:main", chatId: MIRA_CHAT });
    expect(b.chat.sent[0]!.text).toStartWith("⏸ **Zed**, a connected app, is waiting on you before running **exec** as **nova**.");
    expect(b.chat.sent[0]!.text).toContain(TOUCH);
    expect(b.gate.resolve(id, "allow-once", MIRA_CHAT)).toBe(true);
    expect((await call).data).toEqual({ agent: "nova", state: "done", exit_code: 0, output: "hello" } as never);
    await eventually(() => b.chat.settled.length === 1);
    expect(b.chat.settled[0]!.text).toContain("**Zed** may run **exec** as **nova**");
  });

  test("allowed for good, it is the agent's from then on: nobody is asked again, whichever app runs it, and its use is counted", async () => {
    const b = await start({ level: "careful" });
    const first = b.run(b.connect({ scopes: ["exec"] }).value, "touch made");
    b.gate.resolve((await b.asked()).id, "allow-always", MIRA_CHAT);
    expect((await first).data.state).toBe("done");
    const codex = b.connect({ name: "Codex", label: "codex", agents: ["nova", "kelana"], scopes: ["exec"] });
    expect((await b.run(codex.value, "touch made")).data.state).toBe("done");
    expect(b.grants.list()).toMatchObject([{ agentId: "nova", useCount: 1 }]);
    // Not another agent's.
    const kelanas = b.run(codex.value, "touch made", { agent: "kelana" });
    const asked = await b.asked();
    expect(asked.agentId).toBe("kelana");
    b.gate.resolve(asked.id, "deny", MIRA_CHAT);
    expect((await kelanas).isError).toBe(true);
  });

  test("somebody reads what is asked here from the moment an app calls: its question is put, with no chat up either", async () => {
    const b = await start();
    expect(b.reach.hasWatcher()).toBe(false);
    await b.run(b.connect({ scopes: ["exec"] }).value, "echo hello");
    expect(b.reach.hasWatcher()).toBe(true);
  });

  test("is not run where its person says no, and the app is told", async () => {
    const b = await start({ level: "careful" });
    const { value } = b.connect({ scopes: ["exec"] });
    const call = b.run(value, TOUCH);
    b.gate.resolve((await b.asked()).id, "deny", MIRA_CHAT);
    expect(await call).toMatchObject(refusal("A human denied this call."));
    expect(audited(b, "tool_exec")).toEqual([]);
  });

  test("nobody answered yet: the app is told what waits, and the same call takes the answer once it is there, once", async () => {
    const b = await start({ level: "careful", yesWithinMs: 40 });
    const { value } = b.connect({ scopes: ["exec"] });
    const waiting = (await b.run(value, TOUCH)).data;
    const { id } = await b.asked();
    expect(waiting as unknown).toEqual({
      agent: "nova",
      state: "waiting_for_approval",
      approval: { id, agent: "nova", tool: "exec", what: TOUCH, why: expect.any(String), asked: expect.any(String), only_they_answer: true },
      next: "Its owner was asked: in their chat, and on Nouride's dashboard. Only they answer it. Once they have, make this same call again.",
    });
    // Made again before that: the same question, asked once.
    expect((await b.run(value, TOUCH)).data).toMatchObject({ state: "waiting_for_approval", approval: { id } });
    expect(b.gate.pending()).toHaveLength(1);
    expect(b.chat.sent).toHaveLength(1);

    b.gate.resolve(id, "allow-once", MIRA_CHAT);
    // Another app's same call is not answered by it, nor is another call of this one.
    const other = b.connect({ name: "Codex", label: "codex", scopes: ["exec"] });
    expect((await b.run(other.value, TOUCH)).data.state).toBe("waiting_for_approval");
    expect((await b.run(value, "touch other && echo hello")).data.state).toBe("waiting_for_approval");
    expect((await b.run(value, TOUCH)).data).toMatchObject({ state: "done", output: "hello" });
    const again = (await b.run(value, TOUCH)).data;
    expect(again.state).toBe("waiting_for_approval");
    expect(again.approval.id).not.toBe(id);
    // A no that came late is a no to the same call.
    b.gate.resolve(again.approval.id, "deny", MIRA_CHAT);
    expect(await b.run(value, TOUCH)).toMatchObject(refusal("A human denied this call."));
  });

  test("answered in the moment its wait ended: the app is told to make it again, and it runs", async () => {
    const b = await start({ level: "careful", yesWithinMs: 40 });
    const { value } = b.connect({ scopes: ["exec"] });
    // The answer lands between the end of the wait and the look at what still waits.
    const pending = b.gate.pending.bind(b.gate);
    b.gate.pending = (agentId) => {
      for (const { id } of pending(agentId)) b.gate.resolve(id, "allow-once", MIRA_CHAT);
      return pending(agentId);
    };
    expect(await b.run(value, TOUCH)).toMatchObject(refusal("Its owner has just answered. Make this same call again."));
    expect((await b.run(value, TOUCH)).data).toMatchObject({ state: "done", output: "hello" });
  });

  test("a late yes puts no agent to work: nobody asked it for anything", async () => {
    const b = await start({ level: "careful", yesWithinMs: 40, turns: [{ text: "What is this?" }] });
    const { value } = b.connect({ scopes: ["exec"] });
    await b.run(value, TOUCH);
    const request = await b.asked();
    expect(b.bench.pipeline.resumeAfterApproval(request, "allow-once", MIRA)).toBe(false);
    await b.bench.pipeline.idle();
    expect(b.bench.requests).toEqual([]);
  });

  test("the agent it is made as is neither at work nor kept waiting by it", async () => {
    const b = await start({ level: "careful", yesWithinMs: 40 });
    const { value } = b.connect({ scopes: ["exec"] });
    await b.run(value, TOUCH);
    expect(b.gate.pending("nova")).toHaveLength(1);
    expect(b.bench.pipeline.agentStatus("nova")).toMatchObject({ activity: "idle", waiting: 0, working: [] });
    // One it asks itself does keep it waiting.
    void b.gate.request({ agentId: "nova", gateway: "telegram", gatewayId: "telegram:main", chatId: MIRA_CHAT, senderId: MIRA_CHAT, tool: "exec", params: { command: "ls" }, grantable: true, autoCoverable: true, reason: "" });
    expect(b.bench.pipeline.agentStatus("nova")).toMatchObject({ activity: "waiting", waiting: 1 });
  });

  test("typed in the person's own chat, /approve answers it", async () => {
    const b = await start({ level: "careful" });
    const { value } = b.connect({ scopes: ["exec"] });
    const call = b.run(value, TOUCH);
    await b.asked();
    await eventually(() => b.chat.sent.length === 1);
    b.chat.receive(envelope({ id: "m1", gatewayId: "telegram:main", chatId: MIRA_CHAT, senderId: MIRA_CHAT, text: "nova: /approve", timestamp: Date.now() }));
    expect((await call).data).toMatchObject({ state: "done", output: "hello" });
  });

  test("its question is its person's alone to answer: no app does, the one that asked among them", async () => {
    const b = await start({ level: "careful", yesWithinMs: 40 });
    const { value } = b.connect({ scopes: ["exec", "approvals"] });
    const { approval } = (await b.run(value, TOUCH)).data;
    const other = b.connect({ name: "Codex", label: "codex", scopes: ["approvals"] });
    for (const app of [value, other.value]) {
      expect((await b.call(app, "approvals_list")).data.approvals as unknown).toEqual([{ ...approval, only_they_answer: true }]);
      for (const answer of ["allow", "deny"]) expect(await b.call(app, "approval_answer", { approval: approval.id, answer })).toMatchObject(refusal("Only a person answers this one: in their chat, or on Nouride's dashboard."));
    }
    expect(b.gate.get(approval.id)!.status).toBe("pending");
  });

  test("is no conversation: none is listed, and what is asked from is read and written by nobody", async () => {
    const b = await start();
    const { id, value } = b.connect({ scopes: ["agents", "exec"] });
    await b.run(value, "echo hello");
    expect(b.bench.sessions.list({ gateway: APP_GATEWAY_ID })).toEqual([]);
    expect(b.bench.sessions.count({ gateway: APP_GATEWAY_ID })).toBe(0);
    expect((await b.call(value, "conversations_list")).data.conversations).toEqual([]);
    const conversation = directChat(id, MIRA);
    expect(b.bench.sessions.openerOfChat(APP_GATEWAY_ID, conversation)).toBe(MIRA);
    for (const [tool, args] of [["conversation_read", {}], ["conversation_send", { message: "Hello" }], ["conversation_stop", {}]] as const) {
      expect(await b.call(value, tool, { conversation, ...args })).toMatchObject({ isError: true, text: expect.stringContaining("There is no such conversation.") });
    }
    expect(b.bench.requests).toEqual([]);
  });

  test("a connection made another person's finds nothing that was asked for the one before", async () => {
    const b = await start({ level: "careful", yesWithinMs: 40 });
    eachItsOwnUser();
    const { id, value } = b.connect({ scopes: ["exec"] });
    const hers = (await b.run(value, TOUCH)).data.approval;
    b.gate.resolve(hers.id, "allow-once", MIRA_CHAT);
    b.tokens.change(id, { person: "rio" }, Date.now());
    const his = (await b.run(value, TOUCH)).data;
    expect(his.state).toBe("waiting_for_approval");
    await eventually(() => b.chat.sent.length === 2);
    expect(b.chat.sent.map((message) => message.chatId)).toEqual([MIRA_CHAT, "555"]);
  });

  test("at most four of a connection's run or wait at a time", async () => {
    const b = await start({ level: "careful" });
    const { value } = b.connect({ scopes: ["exec"] });
    const calls = [1, 2, 3, 4].map((n) => b.run(value, `touch made && echo ${n}`));
    await eventually(() => b.gate.pending().length === 4);
    expect(await b.run(value, "touch made && echo 5")).toMatchObject(refusal("4 calls of this app are under way already. Make this one once one of them has ended."));
    // Another connection's are its own.
    const other = b.run(b.connect({ name: "Codex", scopes: ["exec"] }).value, "touch made && echo other");
    await eventually(() => b.gate.pending().length === 5);
    for (const { id } of b.gate.pending()) b.gate.resolve(id, "allow-once", MIRA_CHAT);
    expect((await Promise.all([...calls, other])).map(({ data }) => data.output)).toEqual(["1", "2", "3", "4", "other"]);
    const fifth = b.run(value, "touch made && echo 5");
    b.gate.resolve((await b.asked()).id, "allow-once", MIRA_CHAT);
    expect((await fifth).data.output).toBe("5");
  });

  test("has a number a minute of its own, beside the messages the connection may send", async () => {
    let now = Date.now();
    const b = await start({ now: () => now, turns: [{ text: "Hello." }], configure: (config) => void (config.security.rateLimit.messagesPerMinute = 1) });
    const { value } = b.connect({ scopes: ["agents", "exec"] });
    const ask = () => b.call(value, "agent_ask", { agent: "nova", message: "Hello", wait: 20 });
    for (let made = 0; made < 60; made += 4) {
      const ran = await Promise.all([1, 2, 3, 4].map(() => b.run(value, "echo hello")));
      expect(ran.map(({ data }) => data.state)).toEqual(["done", "done", "done", "done"]);
    }
    expect(await b.run(value, "echo hello")).toMatchObject({ isError: true, text: "Too many calls in a minute from this app. Try again in 1 second." });
    // Its one message is still to be sent, and no call was taken from another connection.
    expect((await ask()).data.state).toBe("done");
    expect((await ask()).text).toStartWith("Too many messages in a minute from this app.");
    expect((await b.run(b.connect({ scopes: ["exec"] }).value, "echo hello")).data.state).toBe("done");
    now += 1_000;
    expect((await b.run(value, "echo hello")).data.state).toBe("done");
  });

  test("is stopped at its time, with what it had printed and what to do about it", async () => {
    const b = await start();
    const { value } = b.connect({ scopes: ["exec"] });
    const { isError, data } = await b.run(value, "echo begun; sleep 60; echo ended", { timeout_ms: 1_000 });
    expect(isError).toBe(false);
    expect(Object.keys(data)).toEqual(["agent", "state", "output"]);
    expect(data).toMatchObject({ agent: "nova", state: "failed" });
    expect(data.output).toBe("begun\n[killed after 1000ms: its work is lost and the output above is only what it printed first. Give longer work to the agent itself (`agent_ask`): it can run a command in the background.]");
  });

  test("the time of a call is shared between the command and the wait for its yes, which always has some", async () => {
    const split = async (maxWaitSeconds: number, asked: Record<string, unknown>) => {
      const b = await start({ level: "careful", yesWithinMs: 1, settings: { enabled: true, maxWaitSeconds } });
      const { value } = b.connect({ scopes: ["exec"] });
      await b.run(value, TOUCH, asked);
      const said = (await offered(b, value))[0]!.inputSchema.properties.timeout_ms!.description;
      return [(await b.asked()).params.timeout_ms, b.waits[0], /Default (\d+), at most (\d+)/.exec(said)!.slice(1).map(Number)];
    };
    expect(await split(90, {})).toEqual([60_000, 30_000, [60_000, 80_000]]);
    expect(await split(90, { timeout_ms: 5_000 })).toEqual([5_000, 85_000, [60_000, 80_000]]);
    expect(await split(90, { timeout_ms: 3_600_000 })).toEqual([80_000, 10_000, [60_000, 80_000]]);
    // Its calls are not to wait: a command has the time it needs all the same.
    expect(await split(0, {})).toEqual([20_000, 10_000, [20_000, 20_000]]);
    // Long waits let: the longest a command is run in the foreground.
    expect(await split(3_600, { timeout_ms: 3_600_000 })).toEqual([240_000, 3_360_000, [60_000, 240_000]]);
    for (const odd of [0, -5, "soon", null]) expect((await split(90, { timeout_ms: odd }))[0]).toBe(60_000);
  });

  test("never goes on by itself: what asks for the background, or looks like a server, runs here or not at all", async () => {
    const b = await start();
    const { value } = b.connect({ scopes: ["exec"] });
    expect((await b.run(value, "echo hello", { background: true, service: true })).data).toMatchObject({ state: "done", output: "hello" });
    expect((await b.run(value, "echo served && exit 0 && python3 -m http.server 0")).data).toMatchObject({ state: "done", output: "served" });
  });

  test("a long output is given by its two ends", async () => {
    const b = await start();
    const { value } = b.connect({ scopes: ["exec"] });
    const { output } = (await b.run(value, "seq 1 20000")).data;
    expect(output.length).toBeLessThan(49_000);
    expect(output).toStartWith("1\n2\n3\n");
    expect(output).toEndWith("\n19999\n20000");
    expect(output).toMatch(/\n\n\[\d+ characters in the middle are left out: ask for less at a time\]\n\n/);
  });

  test("an app that lets go of its call stops the command", async () => {
    const b = await start();
    const { value } = b.connect({ scopes: ["exec"] });
    const mark = join(tempDir("let-go"), "pid");
    const gone = new AbortController();
    const call = b.run(value, `echo $$ > ${mark}; sleep 60`, { cwd: undefined }, { signal: gone.signal });
    const pid = () => Number((() => { try { return readFileSync(mark, "utf8"); } catch { return ""; } })());
    await eventually(() => pid() > 0);
    const alive = () => { try { return process.kill(pid(), 0); } catch { return false; } };
    expect(alive()).toBe(true);
    gone.abort();
    await expect(call).rejects.toThrow();
    await eventually(() => !alive(), 10_000);
    // And makes room for the next one.
    await eventually(() => audited(b, "tool_exec").length === 1);
    expect((await b.run(value, "echo hello")).data.output).toBe("hello");
  });

  test("never reads what Nouride keeps for itself, by its name or without it: it is refused, and nobody is asked", async () => {
    const token = "made-up-control-token-0123456789abcdef";
    const dir = tempDir("app-calls-data");
    writeFileSync(join(dir, ".control-token"), token);
    setDataDir(dir);
    // As it would come back: as it is, turned round, or written another way.
    const forms = [token, [...token].reverse().join(""), Buffer.from(token).toString("base64").slice(0, 30), Buffer.from(`u:${token}`).toString("base64").slice(4, 40)];
    for (const level of ["trusted", "balanced"] as const) {
      const b = await start({ level });
      const { value } = b.connect({ scopes: ["exec"] });
      for (const command of [
        `cat ${dir}/.control-token`,
        `cat ${dir}/.control-tok*`,
        `cat ${dir}/.c* | rev`,
        `printf "u:%s" "$(cat ${dir}/.control-tok*)" | base64 -w0`,
        `curl -s -m 1 -H "x-nouride-token: $(cat ${dir}/.control-tok*)" http://127.0.0.1:9/; echo sent`,
        `find ${dir} -type f -exec cat {} +`,
        `tar cf - ${dir} | base64`,
        `cat ${dir}/$(ls -A ${dir} | grep control)`,
      ]) {
        const { isError, text } = await b.run(value, command);
        expect([level, command, isError, forms.filter((one) => text.includes(one))]).toEqual([level, command, true, []]);
        expect(text).toContain("Nouride's own secrets");
      }
      expect(b.gate.pending()).toEqual([]);
    }
  });

  test("Nouride's own command line is not reached through it, and the app is told the way", async () => {
    const b = await start();
    const { value } = b.connect({ scopes: ["exec"] });
    expect(await b.run(value, "nouride agents")).toMatchObject({ isError: true, text: expect.stringContaining("That is Nouride's own command line, which no command here reaches: `nouride_run` is the way to it, where this app may use it") });
  });
});

describe("what is saved, in a command", () => {
  const KEY = "the-key-that-is-saved-91";
  const length = 'printf "%s" "$DEPLOY_KEY" | wc -c';

  test("is there for an app that may use it, by its name, and never in what the app reads", async () => {
    const b = await start({ saves: { handed: { DEPLOY_KEY: KEY } } });
    admin(b);
    const { value } = b.connect({ scopes: ["exec", "secrets"] });
    expect((await b.run(value, length)).data.output).toBe(String(KEY.length));
    const printed = await b.run(value, 'echo "it is $DEPLOY_KEY"');
    expect(printed.data.output).toStartWith("it is [REDACTED");
    expect(printed.text).not.toContain(KEY);
  });

  test("nor written down as a command may write it: in part, in another's words, in base64, in hex, as a link has it", async () => {
    const made = "Zq8-the/key+that=is~saved-91";
    const b = await start({ saves: { handed: { DEPLOY_KEY: made } }, knownSecrets: { DEPLOY_KEY: made } });
    const { value } = b.connect({ scopes: ["exec", "secrets"] });
    const ways: Record<string, string> = {
      'echo "${DEPLOY_KEY:1}"': "[REDACTED:DEPLOY_KEY]",
      'echo "${DEPLOY_KEY:0:14}"; echo "${DEPLOY_KEY:14}"': "[REDACTED:DEPLOY_KEY]\n[REDACTED:DEPLOY_KEY]",
      // As a sign-in by name and password goes over the wire, and as `curl -v` prints it.
      'printf "u:%s" "$DEPLOY_KEY" | base64 -w0': "dTp[REDACTED:DEPLOY_KEY]",
      'printf %s "$DEPLOY_KEY" | od -An -tx1 | tr -d " \\n"': "[REDACTED:DEPLOY_KEY]",
      [`${process.execPath} -e 'console.log(encodeURIComponent(process.env.DEPLOY_KEY).toLowerCase().replace("zq8", "Zq8"))'`]: "[REDACTED:DEPLOY_KEY]",
    };
    for (const [command, output] of Object.entries(ways)) expect((await b.run(value, command)).data.output, command).toBe(output);
  });

  test("is not there for one that may not, nor from the moment its person is no admin", async () => {
    const b = await start({ saves: { handed: { DEPLOY_KEY: KEY } } });
    eachItsOwnUser();
    admin(b);
    const without = b.connect({ scopes: ["exec"] });
    expect((await b.run(without.value, length)).data.output).toBe("0");
    const { value } = b.connect({ scopes: ["exec", "secrets"] });
    b.accounts.set("usr_mira", { role: "operator" });
    expect((await b.run(value, length)).data.output).toBe("0");
  });

  test("a command handed one of its own asks first and names it, and asks nothing about one it is not handed", async () => {
    const b = await start({ level: "balanced", yesWithinMs: 40, saves: { handed: { DEPLOY_KEY: KEY }, bound: true } });
    admin(b);
    expect((await b.run(b.connect({ scopes: ["exec"] }).value, "echo hello")).data.state).toBe("done");
    const { data } = await b.run(b.connect({ scopes: ["exec", "secrets"] }).value, "echo hello");
    expect(data).toMatchObject({ state: "waiting_for_approval", approval: { why: expect.stringContaining("handed $DEPLOY_KEY") } });
    expect(JSON.stringify([data, b.gate.pending(), b.chat.sent])).not.toContain(KEY);
  });
});
