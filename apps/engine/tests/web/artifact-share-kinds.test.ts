/**
 * A guest link to a page that is not HTML (`web/artifact-guest.ts`, `artifact-guest-page.ts`,
 * `artifact-guest-words.ts`): a PDF in a frame of the browser's own reader, a picture and a player as the page's own
 * elements, markdown and a table as a page drawn for the frame, each with Download in the band; the link's password
 * and its slow-down as for any page; and a visit counted where the page itself was given.
 *
 * Run with no helper, where the daemon reads an agent's files as `get --under` would (`readUnder`).
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GUEST_PATH, shellPage } from "@/modules/web/artifact-guest-page.ts";
import { markdownPage, tablePage, wordsPolicy } from "@/modules/web/artifact-guest-words.ts";
import { FILE_POLICY, PDF_POLICY } from "@/modules/web/control/artifact-policy.ts";
import { clock, folder, root, setup, shop } from "./artifact-share.harness.ts";

shop();

const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const CLIP = new Uint8Array(1000).map((_, i) => i % 251);
const NOTE = ["# Catatan <script>alert(1)</script>", "", "Harga **naik** dan `kode` di [situs](https://example.com/a?b=1&c=2), bukan [ini](javascript:alert(2)).", "", "| Nama | Harga |", "| --- | --- |", "| Roti | 12 |", "", "- satu", "- dua"].join("\n");

/** Another artifact of the agent's, with no HTML page: each of its files is a page of it. */
const other = (name: string, file: string, body: string | Uint8Array): string => {
  mkdirSync(join(root, "workspace/private/nova/artifacts", name), { recursive: true });
  writeFileSync(join(root, "workspace/private/nova/artifacts", name, file), body);
  return `artifacts/${name}/${file}`;
};

/** A link to `path` made, and the page around it as a guest opens it: its markup, its policy, and the visit's address. */
async function shared(it: ReturnType<typeof setup>, path: string, more: Record<string, unknown> = {}) {
  const made = await it.post("/artifacts/shares", { agent: "nova", path, days: 7, ...more });
  expect(made.status, JSON.stringify(made.body)).toBe(200);
  const id = made.body.link.id as string;
  const answer = await it.open(`${GUEST_PATH}/${id}`);
  const html = await answer.text();
  const visit = new RegExp(`${GUEST_PATH}/${id}/[0-9a-z]{8,11}[0-9a-f]{8}[A-Za-z0-9_-]{43}/`).exec(html)?.[0] ?? "";
  return { id, html, visit, policy: answer.headers.get("content-security-policy") ?? "" };
}

describe("a guest link to a PDF page", () => {
  test("the page around it frames the PDF for the browser's own reader, with Download, and the copy gives it as a PDF", async () => {
    writeFileSync(join(folder, "paper.pdf"), PDF);
    const it = setup();
    const page = await shared(it, "artifacts/shop/paper.pdf");
    expect(page.html).toContain("<strong>paper.pdf</strong>");
    expect(page.html).not.toContain("<script");
    const frame = /<iframe[^>]*>/.exec(page.html)![0];
    expect(frame).toContain(`src="${page.visit}paper.pdf"`);
    // A browser's reader starts in no sandbox: the frame has none, and neither has the file's own policy.
    expect(frame).not.toContain("sandbox");
    expect(page.html).toContain(`<a class="keep" href="${page.visit}paper.pdf" download="paper.pdf">Download</a>`);
    expect(page.policy).toContain(`frame-src http://box.example.com${page.visit} https://box.example.com${page.visit}`);
    expect(page.policy).toContain("script-src 'none'");

    const pdf = await it.open(`${page.visit}paper.pdf`, { "sec-fetch-dest": "iframe" });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("content-security-policy")).toBe(PDF_POLICY);
    expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(PDF);
    // Download asks for the file as nothing in particular; a tab of its own gets nothing of a copy, as for any page.
    expect((await it.open(`${page.visit}paper.pdf`, { "sec-fetch-dest": "empty" })).status).toBe(200);
    expect((await it.open(`${page.visit}paper.pdf`, { "sec-fetch-dest": "document" })).status).toBe(404);
    // The artifact's other pages went with it, each under its own policy.
    expect((await it.open(`${page.visit}index.html`, { "sec-fetch-dest": "iframe" })).headers.get("content-security-policy")).toStartWith("sandbox allow-scripts allow-downloads;");
    expect((await it.open(`${page.visit}lib/app.js`)).headers.get("content-security-policy")).toBe(FILE_POLICY);
  });

  test("a visit is counted where the PDF itself was given, once, and never by the page around it", async () => {
    writeFileSync(join(folder, "paper.pdf"), PDF);
    const it = setup();
    const page = await shared(it, "artifacts/shop/paper.pdf");
    const opened = async () => (await it.listed("agent=nova&path=artifacts/shop/paper.pdf")).body.links[0].opened;
    expect(await opened()).toBe(0);
    await it.open(`${page.visit}lib/app.js`);
    expect(await opened()).toBe(0);
    await it.open(`${page.visit}paper.pdf`, { "sec-fetch-dest": "iframe" });
    await it.open(`${page.visit}paper.pdf`, { "sec-fetch-dest": "iframe", range: "bytes=0-9" });
    expect(await opened()).toBe(1);
  });

  test("its password is asked first and a wrong one slows the next check, as for any page", async () => {
    writeFileSync(join(folder, "paper.pdf"), PDF);
    const it = setup();
    const made = await it.post("/artifacts/shares", { agent: "nova", path: "artifacts/shop/paper.pdf", days: 7, password: "bread-and-butter" });
    const id = made.body.link.id as string;
    const asked = await (await it.open(`${GUEST_PATH}/${id}`)).text();
    expect(asked).toContain("This page has a password");
    expect(asked).not.toContain("paper.pdf");
    for (let i = 0; i < 3; i++) expect((await it.give(id, `wrong-${i}`)).status).toBe(403);
    expect(it.waited).toEqual([250, 500]);
    const right = await it.give(id, "bread-and-butter");
    expect(right.status).toBe(303);
    expect(it.waited).toEqual([250, 500, 1000]);
    const visit = right.headers.get("set-cookie")!.split(";")[0]!;
    const html = await (await it.open(`${GUEST_PATH}/${id}`, { cookie: visit })).text();
    const frame = it.frameOf(html);
    expect(frame).toBe(`${GUEST_PATH}/${id}/${visit.split("=")[1]}/paper.pdf`);
    expect((await it.open(frame, { "sec-fetch-dest": "iframe" })).headers.get("content-type")).toBe("application/pdf");
    // With no visit, or another's, the PDF is as gone as the link's page.
    expect((await it.open(frame.replace(/\/[0-9a-z]{8,11}[0-9a-f]{8}[A-Za-z0-9_-]{43}\//, `/${"0".repeat(16)}${"A".repeat(43)}/`), { "sec-fetch-dest": "iframe" })).status).toBe(404);
  });
});

describe("a guest link to a picture, a video or a sound", () => {
  test("a picture is the page's own element, with no frame; a video and a sound are players, and their parts are given", async () => {
    const it = setup();
    const picture = await shared(it, other("chart", "sales.png", new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])));
    expect(picture.html).toContain(`<div class="shown"><img alt="sales.png" src="${picture.visit}sales.png"></div>`);
    expect(picture.html).not.toContain("<iframe");
    expect(picture.policy).toContain("img-src 'self' data:");
    expect((await it.open(`${picture.visit}sales.png`, { "sec-fetch-dest": "image" })).headers.get("content-type")).toBe("image/png");

    const video = await shared(it, other("clip", "demo.mp4", CLIP));
    expect(video.html).toContain(`<video controls playsinline preload="metadata" src="${video.visit}demo.mp4"></video>`);
    expect(video.html).toContain('download="demo.mp4"');
    expect(video.policy).toContain(`media-src http://box.example.com${video.visit} https://box.example.com${video.visit}`);
    const part = await it.open(`${video.visit}demo.mp4`, { "sec-fetch-dest": "video", range: "bytes=10-19" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 10-19/1000");
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(CLIP.subarray(10, 20));

    const sound = await shared(it, other("voice", "note.mp3", CLIP));
    expect(sound.html).toContain(`<audio controls preload="metadata" src="${sound.visit}note.mp3"></audio>`);
  });

  test("a file's name an agent wrote is never markup in the page around it, in its player or in Download", () => {
    const html = shellPage({ nonce: "0".repeat(32), title: `"><script>alert(1)</script>`, expiresAt: clock, frame: `${GUEST_PATH}/x/y/a"b.mp4`, kind: "video", name: `a"b.mp4` });
    expect(html).not.toContain("<script>");
    expect(html).toContain('download="a&quot;b.mp4"');
    expect(html).toContain(`src="${GUEST_PATH}/x/y/a&quot;b.mp4"`);
  });
});

describe("a guest link to a markdown note or a table", () => {
  test("the frame asks for the note drawn: headings, marks, a table and links to the web, every word of it text, and no script", async () => {
    const it = setup();
    const page = await shared(it, other("note", "index.md", NOTE));
    const frame = /<iframe[^>]*>/.exec(page.html)![0];
    expect(frame).toContain(`src="${page.visit}index.md?drawn"`);
    expect(frame).toContain('sandbox="allow-popups allow-popups-to-escape-sandbox"');
    const drawn = await it.open(`${page.visit}index.md?drawn`, { "sec-fetch-dest": "iframe" });
    const html = await drawn.text();
    expect(drawn.status).toBe(200);
    expect(drawn.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const policy = drawn.headers.get("content-security-policy")!;
    expect(policy).toBe(wordsPolicy(/style-src 'nonce-([0-9a-f]{32})'/.exec(policy)![1]!));
    expect(policy).toStartWith("sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none';");
    expect(policy).not.toContain("allow-scripts");
    expect(html).toContain("<h1>Catatan &lt;script&gt;alert(1)&lt;/script&gt;</h1>");
    expect(html).not.toContain("<script");
    expect(html).toContain("<b>naik</b>");
    expect(html).toContain("<code>kode</code>");
    expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">situs</a>');
    expect(html).not.toContain("javascript:");
    expect(html).toContain("<th>Nama</th><th>Harga</th>");
    expect(html).toContain("<td>Roti</td><td>12</td>");
    expect(html).toContain("- satu\n- dua");
    // Download gets the file as it is written.
    const file = await it.open(`${page.visit}index.md`, { "sec-fetch-dest": "empty" });
    expect(file.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await file.text()).toBe(NOTE);
    // Only the link's own page is drawn: another file of the copy asked that way is the file.
    expect((await it.open(`${page.visit}index.md?drawn`, { "sec-fetch-dest": "document" })).status).toBe(404);
  });

  test("a table's first thousand rows, its header and each row's number, with how many rows there are; a semicolon file as written by a spreadsheet", async () => {
    const it = setup();
    const rows = Array.from({ length: 1200 }, (_, i) => `barang ${i + 1};"${i},5";<b>${i}</b>`);
    const page = await shared(it, other("stok", "stok.csv", ["nama;harga;catatan", ...rows].join("\n")));
    expect(/<iframe[^>]*>/.exec(page.html)![0]).toContain(`src="${page.visit}stok.csv?drawn"`);
    const html = await (await it.open(`${page.visit}stok.csv?drawn`, { "sec-fetch-dest": "iframe" })).text();
    expect(html).toContain("1,000 of 1,200 rows. Download the file for the rest.");
    expect(html).toContain('<tr><th class="n">#</th><th>nama</th><th>harga</th><th>catatan</th></tr>');
    expect(html).toContain('<tr><td class="n">1</td><td>barang 1</td><td>0,5</td><td>&lt;b&gt;0&lt;/b&gt;</td></tr>');
    expect(html).toContain('<td class="n">1000</td><td>barang 1000</td>');
    expect(html).not.toContain("barang 1001");
    expect(html.match(/<tr>/g)).toHaveLength(1001);
    // A short one says its own count, and a tab file is read by its tabs.
    expect(tablePage("0".repeat(32), "t", "a\tb\n1\t2\n")).toContain("1 row.");
    expect(tablePage("0".repeat(32), "t", "a\tb\n1\t2\n")).toContain("<td>1</td><td>2</td>");
    expect(markdownPage("0".repeat(32), "t", "~~lama~~ *baru*\n\n> kutipan\n\n```js\nlet a = '<x>';\n```")).toContain("<s>lama</s> <i>baru</i>");
  });

  test("a heading written right under a list's last line has room over it, and the page's first has none", () => {
    const html = markdownPage("0".repeat(32), "t", "# Catatan\n- satu\n- dua\n## Lanjut\n- tiga");
    // No blank line in the file, so nothing but the heading's own margin stands between it and the line over it.
    expect(html).toContain("- dua\n<h2>Lanjut</h2>");
    const style = /<style[^>]*>([^<]*)<\/style>/.exec(html)![1]!;
    expect(/h1,h2,h3,h4\{margin:([^;}]+)/.exec(style)![1]).toBe(".7em 0 0");
    expect(style).toContain("main>:first-child{margin-top:0}");
  });

  test("a note too large to draw says so in the frame, and Download still gives it", async () => {
    const it = setup();
    const page = await shared(it, other("besar", "index.md", `# Besar\n\n${"kata ".repeat(500_000)}`));
    const drawn = await it.open(`${page.visit}index.md?drawn`, { "sec-fetch-dest": "iframe" });
    expect(drawn.status).toBe(413);
    expect(await drawn.text()).toContain("This file is too large to show here. Download it to read it.");
    expect((await it.open(`${page.visit}index.md`, { "sec-fetch-dest": "empty" })).status).toBe(200);
  });
});
