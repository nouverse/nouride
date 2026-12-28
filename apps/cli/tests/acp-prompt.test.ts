/**
 * An editor's prompt as a message an agent takes: what of it is words, what goes as a file and under which name, and
 * what of this machine is read for it.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { ContentBlock } from "@nouride/acp";
import { fenced, messageOf } from "../src/acp/prompt.ts";

const folder = mkdtempSync(join(tmpdir(), "nouride-acp-prompt-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const BYTES = new Uint8Array([0, 1, 0xff, 0xfe]);
const data = Buffer.from(BYTES).toString("base64");
const text = (words: string): ContentBlock => ({ type: "text", text: words });
const link = (uri: string, mimeType?: string): ContentBlock => ({ type: "resource_link", uri, name: "as the editor calls it", ...(mimeType ? { mimeType } : {}) });
const put = (uri: string, words: string, mimeType?: string): ContentBlock => ({ type: "resource", resource: { uri, text: words, ...(mimeType ? { mimeType } : {}) } });
/** Where a file of this machine's is, as an editor writes it. */
const at = (name: string) => pathToFileURL(join(folder, name)).href;
const read = (blocks: ContentBlock[], linked = true) => messageOf(blocks, { linked });

describe("the words", () => {
  test("are what was typed and the short texts put in, each a paragraph, a text set apart by a fence longer than any in it", async () => {
    const { text: words, files } = await read([text("Look at this"), put("file:///code/a.ts", "const a = 1;"), text(""), put("", "a\n```\nb\n```"), text("and say why")]);
    expect(files).toEqual([]);
    expect(words).toBe("Look at this\n\nfile:///code/a.ts:\n```\nconst a = 1;\n```\n\na file:\n````\na\n```\nb\n```\n````\n\nand say why");
    expect(fenced("one ````` two")).toBe("``````\none ````` two\n``````");
  });

  test("a kind of block of a later day is passed over", async () => {
    expect(await read([text("Hello"), { type: "hologram", data } as unknown as ContentBlock])).toEqual({ text: "Hello", files: [] });
  });
});

describe("what goes as a file", () => {
  test("a picture and a sound, by the name in their address or one made of what they are", async () => {
    const { text: words, files } = await read([
      { type: "image", data, mimeType: "image/png" },
      { type: "image", data, mimeType: "image/jpeg", uri: "file:///home/somebody/My%20cat.jpg?v=2" },
      { type: "image", data, mimeType: "image/jpeg" },
      { type: "audio", data, mimeType: "audio/mpeg" },
      { type: "audio", data, mimeType: "audio" },
    ]);
    // Seen or heard with the message: the words say nothing of them.
    expect(words).toBe("");
    expect(files.map(({ name, type }) => [name, type])).toEqual([
      ["image-1.png", "image/png"],
      ["My cat.jpg", "image/jpeg"],
      ["image-3.jpg", "image/jpeg"],
      ["audio-4.mp3", "audio/mpeg"],
      ["audio-5.bin", "audio"],
    ]);
    expect(files.every(({ bytes }) => Buffer.from(bytes).equals(Buffer.from(BYTES)))).toBe(true);
  });

  test("a long text and one in bytes, whose names stand in the words where they were", async () => {
    const long = "const a = 1;\n".repeat(2_000);
    const { text: words, files } = await read([text("Read"), put("file:///code/src/long%20one.ts", long, "text/x-typescript"), text("then"), { type: "resource", resource: { uri: "zed:///thread/9", blob: data } }, { type: "resource", resource: { uri: "file:///a.pdf", blob: data, mimeType: "application/pdf" } }, put("", long)]);
    expect(words).toBe("Read\n\n(long one.ts, attached)\n\nthen\n\n(9, attached)\n\n(a.pdf, attached)\n\n(file, attached)");
    expect(files.map(({ name, type, bytes }) => [name, type, bytes.length])).toEqual([
      ["long one.ts", "text/x-typescript", long.length],
      ["9", "", BYTES.length],
      ["a.pdf", "application/pdf", BYTES.length],
      ["file", "text/plain", long.length],
    ]);
  });
});

describe("a file the editor only points to", () => {
  test("is read here and goes along where the agent does not see this machine, its address with lines or odd letters in it", async () => {
    writeFileSync(join(folder, "catatan harian ä 100%.md"), "# Senin\n");
    const { text: words, files } = await read([text("Read"), link(`${at("catatan harian ä 100%.md")}#L10-20`, "text/markdown")]);
    expect(words).toBe("Read\n\n(catatan harian ä 100%.md, attached)");
    expect(files.map(({ name, type, bytes }) => [name, type, new TextDecoder().decode(bytes)])).toEqual([["catatan harian ä 100%.md", "text/markdown", "# Senin\n"]]);
  });

  test("stays an address in the words where the agent opens it itself, and none of it is read", async () => {
    writeFileSync(join(folder, "here.md"), "words");
    expect(await read([text("Read"), link(at("here.md"))], false)).toEqual({ text: `Read\n\n(${at("here.md")})`, files: [] });
  });

  test("a folder, one that is empty or not there, and any address that is no file of this machine's stay addresses too", async () => {
    mkdirSync(join(folder, "src"));
    writeFileSync(join(folder, "empty.md"), "");
    writeFileSync(join(folder, "mine.md"), "mine");
    // One of these is the path of a file that is here, on a machine that is not this one.
    for (const uri of [at("src"), at("empty.md"), at("gone.md"), `https://example.com${join(folder, "mine.md")}`, "zed:///thread/9", "file:///%E0%A4%A", "file:///no\0such"]) {
      expect(await read([link(uri)])).toEqual({ text: `(${uri})`, files: [] });
    }
    // One with no address says nothing at all.
    expect(await read([link("")])).toEqual({ text: "", files: [] });
  });

  test("a path that only stands in the words is never read", async () => {
    writeFileSync(join(folder, "secret.txt"), "hush");
    const said = `Attached local file: ${join(folder, "secret.txt")}, ${at("secret.txt")}`;
    expect(await read([text(said), put(at("secret.txt"), "what the editor put in")])).toEqual({ text: `${said}\n\n${at("secret.txt")}:\n\`\`\`\nwhat the editor put in\n\`\`\``, files: [] });
  });

  test("one far too large is refused by its name and size, before any of it is read", async () => {
    writeFileSync(join(folder, "film.mov"), "");
    truncateSync(join(folder, "film.mov"), 50 * 1024 * 1024 + 1);
    await expect(read([link(at("film.mov"))])).rejects.toThrow("film.mov is 50.0MB, too large to go with a message.");
  });
});
