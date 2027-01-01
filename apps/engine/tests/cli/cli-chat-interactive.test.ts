/**
 * `nouride chat` with a person at it: a request the daemon refuses is said, and the chat goes on.
 *
 * An approval answered on the dashboard a moment before, or a daemon restarted while a message was out, exited the
 * whole chat, and the reply being waited for was lost with it.
 */

import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventually } from "../wait.ts";

const engine = join(import.meta.dir, "..", "..");

/** `chat` as on a terminal, in a process of its own, against a daemon answering `routes`. */
function chatAt(routes: string) {
  const dir = mkdtempSync(join(tmpdir(), "chat-interactive-"));
  writeFileSync(join(dir, ".control-token"), "t");
  const body = `
    import { chat } from "../cli/src/commands/chat.ts";
    import { connectTo } from "@nouride/cli-kit";
    import { serveHttp } from "@nouride/runtime";
    Object.defineProperty(process.stdin, "isTTY", { value: true });
    ${routes}
    const server = serveHttp({ port: 0, hostname: "127.0.0.1", async fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/health") return Response.json({ install: "me" });
      if (path === "/api/control/status") return Response.json({ agents: [{ id: "a", enabled: true, state: "running" }] });
      return (await answer(path.replace("/api/control", ""), req)) ?? Response.json({ error: "none" }, { status: 501 });
    } });
    console.log("PORT " + server.port);
    const client = await connectTo(async () => ({ port: server.port, dataDir: ${JSON.stringify(dir)}, install: "me", controlEnabled: true, startHint: () => "" }));
    const plain = globalThis.fetch;
    globalThis.fetch = (url, init) => {
      if (String(url).endsWith("/message")) console.log("MESSAGE TIMEOUT " + init.timeout);
      return plain(url, init);
    };
    await chat(client, ["a"]);
    server.stop(true);
    process.exit(0);
  `;
  const child = spawn(process.execPath, ["-e", body], { cwd: engine, env: { PATH: process.env.PATH!, HOME: dir, TMPDIR: dir } });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  const ended = new Promise<number | null>((done) => child.on("close", done));
  return {
    type: (line: string) => child.stdin.write(`${line}\n`),
    /** Something that happens beside the terminal: the daemon's `/elsewhere` route. */
    elsewhere: async () => {
      await eventually(() => /PORT \d+/.test(out), 15_000, "the port");
      await fetch(`http://127.0.0.1:${/PORT (\d+)/.exec(out)![1]}/api/control/elsewhere`);
    },
    never: (text: string) => expect(out).not.toContain(text),
    shows: (text: string, times = 1) => eventually(() => out.split(text).length > times, 15_000, text),
    end: async () => {
      child.stdin.end("/quit\n");
      const code = await ended;
      rmSync(dir, { recursive: true, force: true });
      return code;
    },
  };
}

test("an approval answered elsewhere is said, and the reply still arrives", async () => {
  const chat = chatAt(`
    let release;
    const answered = new Promise((done) => (release = done));
    const answer = async (path) => {
      if (path === "/approvals") return Response.json({ pending: [{ id: "apr_1", tool: "exec", params: {}, agentId: "a" }] });
      if (path === "/approvals/apr_1/allow-once") { release(); return Response.json({ error: "not pending" }, { status: 409 }); }
      if (path === "/message") { await answered; return Response.json({ replies: ["THE REPLY"], answered: true }); }
    };
  `);
  chat.type("hi");
  await chat.shows("approve?");
  chat.type("y");
  await chat.shows("did not go through: not pending");
  await chat.shows("THE REPLY");
  expect(await chat.end()).toBe(0);
}, 40_000);

test("a message the daemon fails is said, and the next one is sent", async () => {
  const chat = chatAt(`
    let asked = 0;
    const answer = async (path) => {
      if (path === "/approvals") return Response.json({ pending: [] });
      if (path === "/message") return ++asked === 1 ? Response.json({ error: "going down" }, { status: 503 }) : Response.json({ replies: ["SECOND REPLY"], answered: true });
    };
  `);
  chat.type("one");
  await chat.shows("going down");
  // The next prompt: a line typed at a terminal before it is asked for is not taken.
  await chat.shows("you ›", 2);
  chat.type("two");
  await chat.shows("SECOND REPLY");
  await chat.shows("MESSAGE TIMEOUT false", 2);
  expect(await chat.end()).toBe(0);
}, 40_000);

test("a question whose request is answered elsewhere is called off, and the next line is a message", async () => {
  const chat = chatAt(`
    let release, listed = true;
    const answered = new Promise((done) => (release = done));
    const answer = async (path, req) => {
      if (path === "/approvals") return Response.json({ pending: listed ? [{ id: "apr_1", tool: "exec", params: {}, agentId: "a" }] : [] });
      if (path.startsWith("/approvals/")) { console.log("DECIDED " + path); return Response.json({}); }
      if (path === "/elsewhere") { if (!listed) release(); listed = false; return Response.json({}); }
      if (path === "/message") {
        const { text } = await req.json();
        if (text !== "run ls") return Response.json({ replies: ["HEARD " + text], answered: true });
        await answered;
        return Response.json({ replies: ["RAN"], answered: true });
      }
    };
  `);
  chat.type("run ls");
  await chat.shows("approve?");
  await chat.elsewhere();
  // Said while the turn is still at work, not only when it ends.
  await chat.shows("no longer waiting: it was answered somewhere else, or its time ran out");
  await chat.elsewhere();
  await chat.shows("RAN");
  await chat.shows("you ›", 2);
  chat.type("are you there?");
  await chat.shows("HEARD are you there?");
  chat.never("DECIDED");
  expect(await chat.end()).toBe(0);
}, 40_000);

test("a question still open when its turn ends is called off, with how to answer it", async () => {
  const chat = chatAt(`
    let release;
    const over = new Promise((done) => (release = done));
    const answer = async (path, req) => {
      if (path === "/approvals") return Response.json({ pending: [{ id: "apr_1", tool: "exec", params: {}, agentId: "a" }] });
      if (path.startsWith("/approvals/")) { console.log("DECIDED " + path); return Response.json({}); }
      if (path === "/elsewhere") { release(); return Response.json({}); }
      if (path === "/message") {
        const { text } = await req.json();
        if (text !== "run ls") return Response.json({ replies: ["HEARD " + text], answered: true });
        await over;
        return Response.json({ replies: ["GAVE UP"], answered: true });
      }
    };
  `);
  chat.type("run ls");
  await chat.shows("approve?");
  await chat.elsewhere();
  await chat.shows("the turn is over; answer it with: nouride approvals allow-once apr_1");
  await chat.shows("you ›", 2);
  chat.type("are you there?");
  await chat.shows("HEARD are you there?");
  chat.never("DECIDED");
  expect(await chat.end()).toBe(0);
}, 40_000);
