/**
 * A picture or a voice note sent to an agent a coding CLI answers (0.8.7), through the pipeline with a real CLI process.
 *
 * Each one reached the CLI as `[image_ref attached]`, and the note beside it said the picture was in its context. Now a
 * CLI that says at its handshake it takes pictures is sent ACP's image block; one that does not is given the file's path
 * to open with its own tools, and the note says so. Decided by what the CLI said, never by which CLI it is.
 */

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { CliRow, ContentBlock } from "@nouride/acp";
import { privateWorkspace } from "@nouride/persona";
import { AttachmentStore } from "@/modules/attachments/store.ts";
import { RECEIVED_FOLDER, sweepFolders } from "@/modules/attachments/agent-folder.ts";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { promptOf } from "@/modules/external-agents/prompt.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { AttachmentIntake } from "@/modules/pipeline/attachments.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import type { MessageEnvelope } from "@nouride/shared";
import { tempDir } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

const FAKE = join(import.meta.dir, "fixtures/fake-cli.ts");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

const benches: Bench[] = [];
const services: ExternalAgents[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const service of services.splice(0)) await service.stopAll();
  for (const bench of benches.splice(0)) bench.dispose();
});
afterAll(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n");

/** A screenshot sent from the dashboard to Nouva, answered by the fake CLI in `look` mode: what reached it, as blocks. */
async function sentToCli(takes: Record<string, boolean>): Promise<ContentBlock[]> {
  return (await filesToCli(takes, [{ name: "screen.png", mimeType: "image/png", type: "image", bytes: PNG }])).blocks;
}

/** Files sent from the dashboard to Nouva on the fake CLI: what reached it, the agent's own folder, and the store's. */
async function filesToCli(
  takes: Record<string, boolean>,
  files: { name: string; mimeType: string; type: "image" | "file"; bytes: Uint8Array }[],
): Promise<{ blocks: ContentBlock[]; own: string; store: string }> {
  const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [FAKE], install: "it is a test", versionArgs: ["--version"], profileEnv: "FAKE_HOME", env: { FAKE_MODE: "look", FAKE_TAKES: JSON.stringify(takes) }, modes: { folder: "yolo", risky: "default", all: "default" }, instructionFile: "AGENTS.md" };
  const uploads = tempDir("cli-uploads");
  dirs.push(uploads);
  for (const file of files) writeFileSync(join(uploads, file.name), file.bytes);
  const local = new LocalGateway();
  let own = "";
  let store = "";
  const bench = await pipelineBench({
    gateways: [local],
    agentToml: '[llm]\nprovider = "test"\n\n[external]\ncli = "fake"\n',
    deps: (made) => {
      const service = new ExternalAgents({ rows: () => [row], workspaceDir: () => made.config.daemon.workspaceDir, secretsFor: () => ({}), sessions: { load: () => ({}), save: () => {} } });
      services.push(service);
      own = privateWorkspace(made.config.daemon.workspaceDir, "nouva");
      store = join(made.dataDir, "attachments");
      mkdirSync(own, { recursive: true });
      return { externalAgents: service, attachments: new AttachmentStore({ rootDir: store, maxBytes: 1024 * 1024 }) };
    },
  });
  benches.push(bench);
  bench.pipeline.attach();
  const attachments = files.map((file) => ({ type: file.type, mimeType: file.mimeType, filename: file.name, url: join(uploads, file.name) }));
  const { chatId } = local.dispatch({ text: "what is wrong here?", chatId: "dash-1", attachments });
  await eventually(() => bench.turns.forChat("web:dashboard", chatId).some((turn) => turn.status !== "running"), 10_000, "the CLI's turn to end");
  return { blocks: JSON.parse(bench.turns.forChat("web:dashboard", chatId)[0]!.reply) as ContentBlock[], own, store };
}

const textOf = (blocks: ContentBlock[]) => blocks.map((block) => (block.type === "text" ? block.text : "")).join("\n");

describe("a picture sent to an agent a coding CLI answers", () => {
  test("goes as ACP's image block where the CLI said it takes pictures, and the note says it is in its context", async () => {
    const blocks = await sentToCli({ image: true });
    expect(blocks.filter((block) => block.type === "image")).toEqual([{ type: "image", data: Buffer.from(PNG).toString("base64"), mimeType: "image/png" }]);
    expect(textOf(blocks)).toContain("The 1 image(s) above are in your context as pictures");
    expect(textOf(blocks)).not.toContain("attached]");
    // Its own tools are the CLI's: Nouride's are not named to it.
    expect(textOf(blocks)).not.toContain("attachment_read");
  });

  test("goes as its file's path where the CLI takes none, and the note does not say it is in its context", async () => {
    const blocks = await sentToCli({});
    expect(blocks.map((block) => block.type)).toEqual(["text"]);
    const text = textOf(blocks);
    expect(text).not.toContain("in your context as pictures");
    expect(text).not.toContain("attachment_read");
    expect(text).toContain("Open them\nat the paths below with your own tools: your file-reading tool for text, PDFs and pictures alike, a command only for what it cannot open.");
    expect(text).toContain("The 1 image(s) above are not in your context: open each at its path with your file-reading tool to look at it.");
    // The path is the stored copy, the one the agent's own user reads — and the picture is there.
    const path = /^- (\/\S+) · image\/png/m.exec(text)?.[1];
    expect(path && readFileSync(path)).toEqual(Buffer.from(PNG));
  });
});

describe("a file sent to an agent a coding CLI answers", () => {
  test("is named to it inside its own folder, where its CLI opens it unasked; the store keeps its own copy", async () => {
    const { blocks, own, store } = await filesToCli({}, [
      { name: "invoice.pdf", mimeType: "application/pdf", type: "file", bytes: PDF },
      { name: "photo.png", mimeType: "image/png", type: "image", bytes: PNG },
    ]);
    const text = textOf(blocks);
    const named = [...text.matchAll(/^- (\/\S+) · /gm)].map((match) => match[1]!);
    expect(named).toHaveLength(2);
    // Antigravity refused a PDF under `.nouride/attachments/<agent>/` for being outside its workspace.
    for (const path of named) expect(path.startsWith(`${own}/attachments/`)).toBe(true);
    expect(named.map((path) => /\/attachments\/(\d{4}-\d{2}-\d{2})\/[^/]+$/.test(path))).toEqual([true, true]);
    const pdf = named.find((path) => path.endsWith("invoice.pdf"))!;
    expect(readFileSync(pdf)).toEqual(Buffer.from(PDF));
    expect(readFileSync(named.find((path) => path.endsWith("photo.png"))!)).toEqual(Buffer.from(PNG));
    // The store's file is the one the index, the dashboard and `attachment_read` name: still there, same name.
    const day = basename(dirname(pdf));
    const stored = readdirSync(join(store, "nouva"), { recursive: true }).map(String).filter((path) => path.endsWith(`${day}/${basename(pdf)}`));
    expect(stored).toHaveLength(1);
  });
});

describe("the copies in an agent's folder", () => {
  test("go on the store's window, by the day folder's name; what else the agent keeps there stays", async () => {
    const own = tempDir("cli-copies");
    dirs.push(own);
    const now = new Date("2026-12-20T10:00:00Z");
    for (const day of ["2026-11-01", "2026-12-19", "notes"]) {
      mkdirSync(join(own, RECEIVED_FOLDER, day), { recursive: true });
      writeFileSync(join(own, RECEIVED_FOLDER, day, "a.pdf"), PDF);
    }
    expect(await sweepFolders([{ agentId: "nouva", own }], 30, () => [], now)).toBe(1);
    expect(readdirSync(join(own, RECEIVED_FOLDER)).sort()).toEqual(["2026-12-19", "notes"]);
    expect(await sweepFolders([{ agentId: "nouva", own }], 0, () => [], now)).toBe(0);
  });

  test("but those of a conversation somebody pinned stay, and its day loses the others; a day with none of them goes whole", async () => {
    const own = tempDir("cli-copies");
    dirs.push(own);
    const now = new Date("2026-12-20T10:00:00Z");
    for (const [day, name] of [["2026-11-01", "pinned.pdf"], ["2026-11-01", "other.pdf"], ["2026-11-02", "other.pdf"]] as const) {
      mkdirSync(join(own, RECEIVED_FOLDER, day), { recursive: true });
      writeFileSync(join(own, RECEIVED_FOLDER, day, name), PDF);
    }
    const keptOn = (agentId: string, day: string) => (agentId !== "nouva" ? [] : day === "2026-11-01" ? ["pinned.pdf"] : ["never-copied.pdf"]);
    expect(await sweepFolders([{ agentId: "nouva", own }], 30, keptOn, now)).toBe(1);
    expect(readdirSync(join(own, RECEIVED_FOLDER), { recursive: true }).map(String).sort()).toEqual(["2026-11-01", "2026-11-01/pinned.pdf"]);
    // Its pin taken off, the day goes as any other.
    expect(await sweepFolders([{ agentId: "nouva", own }], 30, () => [], now)).toBe(1);
    expect(readdirSync(join(own, RECEIVED_FOLDER))).toEqual([]);
  });
});

describe("a picture from earlier in the conversation — the message replied to, the room's", () => {
  test("is carried to a CLI that takes pictures, and not to one that takes none: the note there would say it is in its context", async () => {
    const dir = tempDir("cli-carried");
    dirs.push(dir);
    writeFileSync(join(dir, "earlier.png"), PNG);
    const file = { ref: "r-earlier", gatewayId: "telegram:main", mimeType: "image/png", kind: "image", localPath: join(dir, "earlier.png") };
    const carriedTo = (takes: { image: boolean; audio: boolean }) =>
      new AttachmentIntake({
        config: { media: { imageModel: "", readImages: true, maxImageBytes: 8_388_608 } },
        registry: { get: (id: string) => ({ config: { id, external: { cli: "fake" } } }) },
        externalAgents: { runnerFor: () => null, takes: async () => takes },
        gateways: new Map(),
      } as unknown as PipelineDeps).pictures("nouva", { gatewayId: "telegram:main", chatId: "c1" } as MessageEnvelope, [file]);
    expect((await carriedTo({ image: true, audio: false })).map((part) => part.ref)).toEqual(["r-earlier"]);
    expect(await carriedTo({ image: false, audio: false })).toEqual([]);
  });
});

describe("a part of a message as a CLI's prompt takes it", () => {
  const dir = tempDir("cli-parts");
  dirs.push(dir);
  const clip = join(dir, "note.ogg");
  writeFileSync(clip, new Uint8Array([0x4f, 0x67, 0x67, 0x53, 9, 9]));
  const heic = join(dir, "photo.heic");
  writeFileSync(heic, new Uint8Array([0, 0, 0, 0x18, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0]));
  const message = (part: object) => ({ role: "user" as const, content: [{ type: "text" as const, text: "listen" }, part] as never });

  test("a voice note is ACP's audio block where the CLI takes sound, and its path where it does not", async () => {
    const part = { type: "audio_ref", ref: "r1", localPath: clip, format: "ogg" };
    expect((await promptOf(message(part), undefined, "", { image: false, audio: true }))[1]).toEqual({ type: "audio", data: Buffer.from(readFileSync(clip)).toString("base64"), mimeType: "audio/ogg" });
    const [said, ...rest] = await promptOf(message(part), undefined, "", { image: true, audio: false });
    expect(rest).toEqual([]);
    expect(said).toEqual({ type: "text", text: `listen\n[sound: ${clip} (not in your context; open it with your tools to listen)]` });
  });

  test("a picture no model takes, or one over the size limit, is its path even where the CLI takes pictures", async () => {
    const part = { type: "image_ref", ref: "r2", localPath: heic, mimeType: "image/heic" };
    expect(await promptOf(message(part), undefined, "", { image: true, audio: false })).toEqual([{ type: "text", text: `listen\n[image: ${heic} (not in your context; open it with your file-reading tool to look at it)]` }]);
    const png = join(dir, "big.png");
    writeFileSync(png, PNG);
    expect((await promptOf(message({ ...part, localPath: png }), undefined, "", { image: true, audio: false }, 4)).map((block) => block.type)).toEqual(["text"]);
    expect((await promptOf(message({ ...part, localPath: png }), undefined, "", { image: true, audio: false }, 1024)).map((block) => block.type)).toEqual(["text", "image"]);
  });
});
