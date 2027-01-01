/**
 * `send` with several files: one set, in order, whole or not at all.
 *
 * A call sent one file. The eight slides of a carousel were eight calls and eight messages, each a step of the turn,
 * arriving one by one in whatever order the uploads were taken. `paths` sends them together: handed to the gateway as
 * one message whose files are one set, which a platform with albums shows as one.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Attachment, OutboundMessage, ToolContext } from "@nouride/shared";
import { BaseGateway, deliverInParts, UndeliverableError } from "../../../../packages/gateways/src/commons/resilience.ts";
import { wireFiles } from "@/modules/pipeline/sent-files.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { eventually } from "../wait.ts";

const DIR = mkdtempSync(join(tmpdir(), "nouride-sendseveral-"));
/** The smallest file that is a PNG to anything that looks at its first bytes. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);

let together: Attachment[][];
let alone: Attachment[];
let delivered: boolean;
let refused: string | undefined;

function tool(o: { albums?: boolean; childEnv?: Record<string, string> } = {}) {
  return createSendTool({
    send: async (_ctx, attachment) => {
      alone.push(attachment);
      return { ids: [`m${alone.length}`], delivered, ...(refused ? { refused } : {}) };
    },
    ...(o.albums === false ? {} : { sendTogether: async (_ctx: ToolContext, attachments: readonly Attachment[]) => (together.push([...attachments]), { ids: ["a1"], delivered, ...(refused ? { refused } : {}) }) }),
    maxBytes: 1024,
    ...(o.childEnv ? { childEnv: () => o.childEnv! } : {}),
  });
}

const ctx = { agentId: "nouva", sessionId: "ses_1", chatId: "12345", gateway: "telegram", gatewayId: "telegram:main", senderId: "u", workspaceDir: DIR, agentDir: DIR, workspaceRoots: [DIR], signal: new AbortController().signal } as unknown as ToolContext;
const slides = ["slide-01.png", "slide-02.png", "slide-03.png"];

beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(join(DIR, "carousel"), { recursive: true });
  for (const name of slides) writeFileSync(join(DIR, "carousel", name), PNG);
  together = [];
  alone = [];
  delivered = true;
  refused = undefined;
});
afterEach(() => rmSync(DIR, { recursive: true, force: true }));

const paths = slides.map((name) => `carousel/${name}`);

describe("several files in one call", () => {
  test("go out as one set, in the order given, the caption once on the first", async () => {
    const result = await tool().execute({ paths, text: "Tiga langkah menyeduh kopi" }, ctx);
    expect(result.isError).toBe(false);
    expect(together).toHaveLength(1);
    expect(together[0]!.map((file) => file.filename)).toEqual(slides);
    expect(together[0]!.map((file) => file.caption)).toEqual(["Tiga langkah menyeduh kopi", undefined, undefined]);
    expect(together[0]!.every((file) => file.type === "image" && file.buffer?.byteLength === PNG.byteLength)).toBe(true);
    // Nothing went through the port for one file.
    expect(alone).toEqual([]);
    expect(result.content).toBe(`Sent 3 files (${PNG.byteLength * 3}B) to this conversation, together and in this order: \`slide-01.png\`, \`slide-02.png\`, \`slide-03.png\`.`);
  });

  test("a caption for each, in order, where a mission's delivery gives them (not in the schema)", async () => {
    await tool().execute({ paths, captions: ["Before: the button cut off", "", "After: phone, dark"] }, ctx);
    expect(together[0]!.map((file) => file.caption)).toEqual(["Before: the button cut off", undefined, "After: phone, dark"]);
  });

  test("every file is checked before any is sent: one that does not pass, and nothing goes", async () => {
    writeFileSync(join(DIR, "carousel", "empty.png"), "");
    writeFileSync(join(DIR, "carousel", "notes.txt"), "deploy with DEPLOY-VALUE-123456");
    for (const [bad, why] of [
      ["carousel/missing.png", "Nothing was sent: `carousel/missing.png` does not exist."],
      ["carousel/empty.png", "Nothing was sent: `carousel/empty.png` is empty, so there is nothing to send."],
      ["../outside.png", "Nothing was sent: `../outside.png` is outside the directories you may use (1 configured)."],
      ["carousel", "Nothing was sent: `carousel` is a directory."],
    ] as const) {
      const result = await tool().execute({ paths: [paths[0], bad, paths[2]] }, ctx);
      expect(result).toEqual({ content: why, isError: true });
    }
    // The same refusal of a text holding one of the agent's credentials as for one file.
    const leaking = await tool({ childEnv: { DEPLOY_TOKEN: "DEPLOY-VALUE-123456" } }).execute({ paths: [paths[0], "carousel/notes.txt"] }, ctx);
    expect(leaking.content).toStartWith("Nothing was sent: `carousel/notes.txt` contains the value of a credential");
    expect(together).toEqual([]);
    expect(alone).toEqual([]);
  });

  test("a set the platform refused, or that did not get out, is said as that", async () => {
    delivered = false;
    expect((await tool().execute({ paths }, ctx)).content).toBe("The 3 files could not be delivered: this chat has no connection to go out on.");
    refused = "Bad Request: chat not found";
    const result = await tool().execute({ paths }, ctx);
    expect(result).toEqual({ content: "The 3 files could not be delivered, because the platform refused them: Bad Request: chat not found. Sending them again here will not help.", isError: true });
  });

  test("where nothing sends a set as one, they go one after another in order, and stop at the first that does not arrive", async () => {
    const result = await tool({ albums: false }).execute({ paths, text: "Urut" }, ctx);
    expect(result.isError).toBe(false);
    expect(alone.map((file) => [file.filename, file.caption])).toEqual([["slide-01.png", "Urut"], ["slide-02.png", undefined], ["slide-03.png", undefined]]);
    alone = [];
    delivered = false;
    expect((await tool({ albums: false }).execute({ paths }, ctx)).isError).toBe(true);
    expect(alone.map((file) => file.filename)).toEqual(["slide-01.png"]);
  });

  test("one path in the list is one file, sent as one always was", async () => {
    const result = await tool().execute({ paths: [paths[1]], text: "Satu" }, ctx);
    expect(result.content).toBe(`Sent \`slide-02.png\` (${PNG.byteLength}B) to this conversation.`);
    expect(alone.map((file) => [file.filename, file.caption])).toEqual([["slide-02.png", "Satu"]]);
    expect(together).toEqual([]);
  });

  test("more than twenty in one call, or a list beside a path or a url, is refused before anything is read", async () => {
    const many = Array.from({ length: 21 }, (_, index) => `carousel/s${index}.png`);
    expect((await tool().execute({ paths: many }, ctx)).content).toBe("`paths` holds 21 files, and one call sends 20 at most. Send them in two calls, or as one archive.");
    for (const args of [{ paths, path: paths[0] }, { paths, url: "https://example.com/a.png" }]) {
      expect(await tool().execute(args, ctx)).toEqual({ content: "Give one of `path`, `paths` or `url`, not more.", isError: true });
    }
    expect(together).toEqual([]);
  });

  test("the tool says it, in the words a model reads: several that belong together go in ONE call", () => {
    const { definition } = tool();
    expect(definition.description).toContain("`paths` for several that belong together (the slides of a carousel, the pages of a scan) in ONE call");
    const fields = (definition.parameters as { properties: Record<string, { description: string; type: string }> }).properties;
    expect(fields.paths).toMatchObject({ type: "array", description: "Several files of your folders, sent together in this order: one album where the chat has albums. Instead of `path`." });
  });
});

/** A platform that takes the first file and then meets `failure` for the rest, through the real `send` of a gateway. */
class TakesOne extends BaseGateway {
  constructor(private readonly failure: Error) {
    super({ id: "discord:main", platform: "discord" });
  }
  protected async connect() {}
  protected async disconnect() {}
  protected async ping() {
    return true;
  }
  protected async deliver(msg: OutboundMessage) {
    return await deliverInParts(msg, [], {
      text: async () => {},
      attachment: async (file, ids) => {
        if (file.filename !== slides[0]) throw this.failure;
        ids.push("m1");
      },
    });
  }
}

/** A platform out of reach at the first try, through the real `send`, buffer and probe of a gateway. */
class AwayOnce extends BaseGateway {
  readonly landed: string[] = [];
  private tries = 0;
  constructor() {
    super({ id: "discord:main", platform: "discord" });
  }
  protected async connect() {}
  protected async disconnect() {}
  protected async ping() {
    return true;
  }
  protected async deliver(msg: OutboundMessage) {
    this.tries += 1;
    if (this.tries === 1) throw new Error("socket hang up");
    this.landed.push(...(msg.attachments ?? []).map((file) => file.filename ?? ""));
    return ["m1"];
  }
}

test("held whole by a connection that is down: said to be waiting, not as something to send again, and told once they land", async () => {
  for (const [args, said] of [
    [{ paths }, "The 3 files are not there yet: the connection is down just now, and they go out when it is back. Do not send them again before asking whether they arrived."],
    [{ path: paths[0] }, "`slide-01.png` is not there yet: the connection is down just now, and it goes out when it is back. Do not send it again before asking whether it arrived."],
  ] as const) {
    const gateway = new AwayOnce();
    await gateway.start();
    const late: string[] = [];
    const port = (_ctx: ToolContext, files: Attachment | readonly Attachment[]) =>
      wireFiles({ gateways: new Map([["discord:main", gateway]]) } as never, { gatewayId: "discord:main", chatId: "1" }, "type" in files ? [files] : files, (landed) => void late.push(...landed.map((file) => file.filename ?? "")));
    expect(await createSendTool({ send: port, sendTogether: port, maxBytes: 1024 }).execute(args, ctx)).toEqual({ content: said, isError: true });
    const names = "paths" in args ? slides : [slides[0]!];
    await eventually(() => late.length === names.length, 4_000, "the files that landed later");
    expect([gateway.landed, late]).toEqual([names, names]);
    await gateway.stop();
  }
});

describe("a set of which only the first file went out", () => {
  const sendThrough = async (failure: Error) => {
    const gateway = new TakesOne(failure);
    await gateway.start();
    const gateways = new Map([["discord:main", gateway]]);
    const port = (_ctx: ToolContext, files: Attachment | readonly Attachment[]) => wireFiles({ gateways } as never, { gatewayId: "discord:main", chatId: "1" }, "type" in files ? [files] : files);
    try {
      return await createSendTool({ send: port, sendTogether: port, maxBytes: 1024 }).execute({ paths }, ctx);
    } finally {
      await gateway.stop();
    }
  };

  test("the rest refused: said which arrived, which did not, and why", async () => {
    const result = await sendThrough(new UndeliverableError("discord:main", "Request entity too large"));
    expect(result.isError).toBe(true);
    expect(result.content).toStartWith("Only `slide-01.png` arrived. The platform refused the rest (`slide-02.png`, `slide-03.png`): Request entity too large.");
  });

  test("the rest held for another try: said to be still on its way", async () => {
    const result = await sendThrough(new Error("the connection was lost"));
    expect(result.isError).toBe(true);
    expect(result.content).toContain("(`slide-02.png`, `slide-03.png`) is still being sent");
  });
});
