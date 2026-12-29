/**
 * The parts files between an app and an agent are made of, each by itself: how a file is given, how long a link opens
 * one, and what address it begins with. The whole of it, through `/mcp`, is `app-files.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { appFiles } from "@/boot/app-files.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { FileLinks } from "@/modules/mcp-server/file-links.ts";
import { filesGiven } from "@/modules/mcp-server/given-files.ts";
import { askedAt } from "@/modules/web/asked-at.ts";

const MB = 1024 * 1024;

describe("the bytes of a file an app gives", () => {
  /** Four letters of the standard's base64 that a URL writes otherwise, `+/` as `-_`. */
  const BYTES = new Uint8Array([0xfb, 0xff, 0xbf, 0x01, 0x02]);
  const given = (file: object) => {
    const read = filesGiven([file], MB);
    if ("refused" in read) throw new Error(read.refused);
    return read.files.map(({ type, from }) => [type, "bytes" in from ? from.bytes : null]);
  };

  test("are the same however they are written: as the standard does, as a URL does, with no ending, over many lines, as a data: address", () => {
    for (const data of ["+/+/AQI=", "-_-_AQI=", "-_-_AQI", "+/+/\r\n  AQI=\n", "data:;base64,+/+/AQI="]) expect(given({ name: "a.bin", data })).toEqual([["", BYTES]]);
  });

  test("a data: address says its type, unless the app does", () => {
    const data = "data:image/png;name=a.png;base64,+/+/AQI=";
    expect(given({ name: "a", data })).toEqual([["image/png", BYTES]]);
    expect(given({ name: "a", data, type: "image/webp" })).toEqual([["image/webp", BYTES]]);
  });

  test("what is no media type is none, and its name says what it is", () => {
    const eggs = new TextEncoder().encode("eggs");
    for (const type of ["png", "image/", "image/a b", "text/html\nset-cookie: a=b", "a/".repeat(50_000), `image/${"p".repeat(128)}`]) expect(given({ name: "a.txt", text: "eggs", type })).toEqual([["text/plain", eggs]]);
    for (const type of ["image/svg+xml", "text/plain; charset=utf-8", "application/vnd.ms-excel"]) expect(given({ name: "a.txt", text: "eggs", type })).toEqual([[type, eggs]]);
    expect(given({ name: "a", data: "data:text/html\nset-cookie: a=b;base64,+/+/AQI=" })).toEqual([["", BYTES]]);
  });

  test("words are text where nothing says otherwise", () => {
    expect(given({ name: "a", text: "eggs" })).toEqual([["text/plain", new TextEncoder().encode("eggs")]]);
    expect(given({ name: "a", text: "<b>", type: "text/html" })).toEqual([["text/html", new TextEncoder().encode("<b>")]]);
  });

  test("a message with none has none, and one as large as it may be is taken", () => {
    for (const none of [undefined, null, []]) expect(filesGiven(none, MB)).toEqual({ files: [] });
    expect(given({ name: "a", text: "x".repeat(MB) })).toHaveLength(1);
  });
});

describe("the copy of a file made to go with a message", () => {
  test("is let go at once, whether the message was sent or not: nobody comes back for it", async () => {
    const letGo: string[][] = [];
    const uploads = {
      save: async ({ name, mimeType, bytes }: { name: string; mimeType: string; bytes: Uint8Array }) => ({ path: `/uploads/${name}`, name, mimeType, bytes: bytes.byteLength }),
      markSent: (files: readonly { url?: string }[]) => void letGo.push(files.map((file) => file.url!)),
    };
    const files = appFiles({ config: DEFAULT_CONFIG, uploads, fetching: { checkUrlImpl: async () => ({ allowed: true }), fetchImpl: (async () => new Response("", { status: 404 })) as unknown as typeof fetch } });
    const words = { name: "a.txt", type: "", from: { bytes: new Uint8Array([97]) } };
    const { signal } = new AbortController();
    expect(await files.take([words], signal)).toMatchObject({ files: [{ url: "/uploads/a.txt", filename: "a.txt", size: 1 }] });
    expect(await files.take([words, { name: "b.txt", type: "", from: { url: "https://files.example/b" } }], signal)).toEqual({ refused: 'Nothing was sent, since "b.txt" could not be had. The server answered HTTP 404 for that URL.' });
    expect(letGo).toEqual([["/uploads/a.txt"], ["/uploads/a.txt"]]);
  });
});

describe("a link", () => {
  const file = { connection: "0123456789ab", turn: "turn_0123456789abcdef0123", at: 2 };
  const HOUR = 60 * 60_000;

  test("opens its file for an hour, and then nothing", () => {
    let now = Date.UTC(2027, 0, 1);
    const links = new FileLinks(() => now);
    const ticket = links.ticket(file);
    now += HOUR - 1;
    expect(links.read(ticket)).toEqual(file);
    now += 1;
    expect(links.read(ticket)).toBeNull();
  });

  test("is this run's of the daemon: after a restart the same words open nothing", () => {
    const ticket = new FileLinks().ticket(file);
    expect(new FileLinks().read(ticket)).toBeNull();
  });
});

describe("the address a link begins with", () => {
  const at = (headers: Record<string, string>, publicUrl = "", url = "http://127.0.0.1:18264/mcp?file=x") => askedAt(new Request(url, { headers }), publicUrl);

  test("is the one the client wrote: this machine's own, or what a proxy says it was asked for", () => {
    expect(at({ host: "127.0.0.1:18264" })).toBe("http://127.0.0.1:18264/mcp");
    expect(at({ host: "nouride.example:8443" })).toBe("http://nouride.example:8443/mcp");
    expect(at({ host: "127.0.0.1:18264", "x-forwarded-host": "nouride.example", "x-forwarded-proto": "https" })).toBe("https://nouride.example/mcp");
    // Through two of them, the first is the one the client addressed.
    expect(at({ host: "inner", "x-forwarded-host": "nouride.example, inner", "x-forwarded-proto": "https, http" })).toBe("https://nouride.example/mcp");
  });

  test("a proxy that says nothing of the scheme is believed as the dashboard's own address has it, and only for that address", () => {
    expect(at({ host: "nouride.example" }, "https://nouride.example/")).toBe("https://nouride.example/mcp");
    expect(at({ host: "192.168.0.7:18264" }, "https://nouride.example")).toBe("http://192.168.0.7:18264/mcp");
    expect(at({ host: "nouride.example" }, "not an address")).toBe("http://nouride.example/mcp");
  });
});
