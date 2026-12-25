/**
 * A mission's files reach its chat through `send`, each under the words its report drew it with, and its report and its
 * brief go there as files of their own, held to what holds every file that leaves an agent.
 *
 * The port hands `send` a call of its own making, so an argument `send` no longer reads is a file that arrives with
 * nothing said of it and no error anywhere: the caption is `text`, as for a call an agent makes.
 */

import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Attachment, ToolContext } from "@nouride/shared";
import { fileChecksFor } from "@/boot/file-checks.ts";
import { deliveryPorts } from "@/boot/mission-delivery.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";

const DIR = mkdtempSync(join(tmpdir(), "nouride-mission-delivery-"));
afterAll(() => rmSync(DIR, { recursive: true, force: true }));
writeFileSync(join(DIR, "ringkasan.pdf"), "%PDF-1.4 ringkasan");
writeFileSync(join(DIR, "satu.png"), Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));
writeFileSync(join(DIR, "dua.png"), Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"));

/** A credential of the mission's agent, and one only the daemon holds. */
const AGENTS = "Zq9xW2vB7nM4kL8p-agent";
const DAEMONS = "Rt5yU8iO3pA6sD1f-daemon";

function ports() {
  const sent: { chat: string; files: Attachment[] }[] = [];
  const chatOf = (ctx: ToolContext) => `${ctx.gatewayId}:${ctx.chatId}`;
  const send = createSendTool({
    send: async (ctx, file) => (sent.push({ chat: chatOf(ctx), files: [file] }), { ids: ["m1"], delivered: true }),
    sendTogether: async (ctx, files) => (sent.push({ chat: chatOf(ctx), files: [...files] }), { ids: ["m2"], delivered: true }),
    maxBytes: 1024 * 1024,
  });
  const made = deliveryPorts({
    sendFile: () => send,
    sendAttachment: () => async (ctx, file) => (sent.push({ chat: chatOf(ctx), files: [file] }), { ids: ["m3"], delivered: true }),
    fileChecks: () => fileChecksFor(DEFAULT_CONFIG, { secrets: { knownValues: () => ({ nougate: DAEMONS }) }, childEnv: () => ({ GH_TOKEN: AGENTS }) } as never),
    voice: () => "telegram:main",
    commandContext: () => ({ agentId: "nouva", gatewayId: "web:mission", chatId: "msn_1", gateway: "web", senderId: "814", chatType: "dm", workspaceRoots: [DIR], callId: "c1" }) as ToolContext,
    asTheAgent: () => ({}) as never,
  });
  return { made, sent };
}

// Not in a worktree of its own, so git is asked nothing and every marked file is sent.
const mission = { id: "msn_1", agentId: "nouva", gatewayId: "web:mission", chatId: "814", workdir: DIR, branch: null } as never;

test("a file goes into the mission's chat under the caption its report gave it", async () => {
  const { made, sent } = ports();
  const unsent = await made.deliver!(mission, [{ path: join(DIR, "ringkasan.pdf"), caption: "Ringkasan minggu ini" }] as never);
  expect(unsent).toEqual([]);
  expect(sent.map((one) => [one.chat, one.files.map((file) => [file.filename, file.caption])])).toEqual([["telegram:main:814", [["ringkasan.pdf", "Ringkasan minggu ini"]]]]);
});

test("its pictures go as one album, each under its own caption", async () => {
  const { made, sent } = ports();
  const unsent = await made.deliver!(mission, [{ path: join(DIR, "satu.png"), caption: "Sebelum" }, { path: join(DIR, "dua.png"), caption: "Sesudah" }] as never);
  expect(unsent).toEqual([]);
  expect(sent.map((one) => one.files.map((file) => [file.filename, file.caption]))).toEqual([[["satu.png", "Sebelum"], ["dua.png", "Sesudah"]]]);
});

test("its report and its brief go as files; one that holds a credential, the agent's or the daemon's own, does not go", async () => {
  const { made, sent } = ports();
  const ended = (report: string) => ({ ...(mission as object), report }) as never;
  expect(await made.sendReport!(ended("# Done\nAll of it."))).toBeNull();
  expect(await made.sendBrief!(mission, "# The brief\n")).toBeNull();
  expect(sent.map((one) => [one.chat, one.files.map((file) => [file.filename, new TextDecoder().decode(file.buffer!)])])).toEqual([
    ["telegram:main:814", [["report.md", "# Done\nAll of it."]]],
    ["telegram:main:814", [["BRIEF.md", "# The brief\n"]]],
  ]);
  const why = "it holds the value of a credential, and a file sent to a chat goes as it is: nothing can mask it there.";
  for (const value of [AGENTS, DAEMONS]) {
    expect(await made.sendReport!(ended(`It calls the gateway with ${value}.`))).toBe(why);
    expect(await made.sendBrief!(mission, `Call the gateway with ${value}.`)).toBe(why);
  }
  expect(sent).toHaveLength(2);
});
