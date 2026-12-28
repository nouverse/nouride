/**
 * The folder an editor has open, said on each message written in it (`folderNote` in `modules/pipeline/messages.ts`),
 * so "this project" has something to point at. `nouride acp` sends it with a prompt, whether or not it is one the agent
 * works in, which that learns from `/status`.
 *
 * Each case is a way it would point elsewhere: a path tidied into another folder's, one of an editor the person has
 * left, or a message whose folder was lost on its way to the model.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import type { MessageEnvelope } from "@nouride/shared";
import type { StatusResponse } from "@nouride/cli-kit";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { folderNote, mergeEnvelopes } from "@/modules/pipeline/messages.ts";
import { steerMessage } from "@/modules/pipeline/steering.ts";
import { registerConversationRoutes } from "@/modules/web/control/routes/conversations.ts";
import { registerDiagnosticRoutes } from "@/modules/web/control/routes/diagnostics.ts";
import { envelope } from "../helpers.ts";
import { pipelineBench } from "../pipeline-bench.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0)) undo();
});

const line = (folder: string) => `(Written in an editor on this machine, with this folder open: ${folder})`;

describe("the line", () => {
  test("has the path whole, as the machine has it: nothing cut, and nothing in it taken for a tag", () => {
    for (const folder of ["/work/site", "/work/@nouride/web", "/work/two  spaces/<@12>", `/work/${"deep/".repeat(80)}end`]) expect(folderNote(folder)).toBe(line(folder));
  });

  test("is one line, and not there without a folder", () => {
    expect(folderNote("/work/a\nname")).toBe(line("/work/a name"));
    expect([folderNote(undefined), folderNote("")]).toEqual([null, null]);
  });
});

test("of several messages read as one, it is the newest's: an earlier one may be of a folder closed since", () => {
  const said = (openFolder?: string) => envelope({ text: openFolder ?? "none", ...(openFolder ? { openFolder } : {}) });
  expect(mergeEnvelopes(said("/work/a"), said("/work/b")).openFolder).toBe("/work/b");
  expect("openFolder" in mergeEnvelopes(said("/work/a"), said())).toBe(false);
});

test("a message read by a turn at work carries it too: no turn of its own begins to say it", () => {
  const said = (openFolder?: string) => String(steerMessage([envelope({ text: "and this one?", ...(openFolder ? { openFolder } : {}) })]).content);
  expect(said("/work/site")).toEndWith(`and this one?\n\n${line("/work/site")}`);
  expect(said()).toEndWith("and this one?");
});

/** The routes `nouride acp` asks, over a daemon with one agent, Nouva. */
async function daemon() {
  const local = new LocalGateway();
  const bench = await pipelineBench({ turns: [{ text: "A shop." }], gateways: [local], configure: (config) => void (config.queue.steerReply = false) });
  cleanup.push(bench.dispose);
  bench.pipeline.attach();
  const received: MessageEnvelope[] = [];
  local.onMessage((one) => received.push(one));
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "token", actor: "cli", role: "admin" });
    await next();
  });
  const { config, pipeline, registry, sessions, turns } = bench;
  const deps = {
    local, pipeline, registry, sessions, turns,
    approvals: { pending: () => [] },
    providers: { available: () => [] },
    ctx: { config, gateways: new Map(), startedAt: Date.now(), status: "ready", providerErrors: new Map() },
  };
  registerConversationRoutes(control as never, deps as never);
  registerDiagnosticRoutes(control as never, deps as never);
  const send = (body: object) => control.request("/message", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatId: "acp-1", text: "What is this?", ...body }) });
  return { bench, control, received, send };
}

test("a message sent with one carries it, and one whose folder is no path is refused", async () => {
  const { received, send } = await daemon();
  expect((await send({ openFolder: "/work/site" })).status).toBe(200);
  expect(received.map(({ openFolder }) => openFolder)).toEqual(["/work/site"]);
  const refused = await send({ openFolder: ["/work/site"] });
  expect([refused.status, await refused.json()]).toEqual([400, { error: "`openFolder` is a path" }]);
  expect(received).toHaveLength(1);
});

test("the status names the two folders an agent works in without being let in: the one all share, and its own", async () => {
  const { bench, control } = await daemon();
  const status = (await (await control.request("/status")).json()) as StatusResponse;
  const workspace = bench.config.daemon.workspaceDir;
  expect(status.agents.map(({ id, ownFolders }) => [id, ownFolders])).toEqual([["nouva", [join(workspace, "shared"), join(workspace, "private", "nouva")]]]);
});
