/**
 * The dashboard's preview page: one of Nouride's own files, by its address, shown as what it is under a bar with the
 * way back, its name, its size and a copy to keep.
 *
 * A chat's attachment, a picture's "open" and a page an agent wrote each opened the file itself in a new tab. In an
 * app that keeps one window that was the window, a PDF drawn bare with no way back. Held here: each kind is drawn as
 * it is; a PDF is in the page where the browser has a reader and handed to the device where it has none; an address
 * that is not the daemon's own is never asked for, framed or drawn; and Back is the page it came from, or Home.
 */

import { describe, expect, test } from "bun:test";
import { openFile, ownFile, viewKind, viewPage } from "@/commons/lib/view";
import { answer, press, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const FILE = "/api/control/sessions/ses_1/turns/turn_1/files/0";
const at = (name: string, src = FILE) => `/view?${new URLSearchParams({ src, name }).toString()}`;
const sent = (type: string, body: string | Uint8Array = "x") => ({ [FILE.replace("/api/control", "")]: { status: 200, body, type } });
const kindShown = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-view-page]")?.dataset.viewPage ?? "";
const opened = async (host: HTMLElement, kind: string) => eventually(() => kindShown(host) === kind, 3_000, `the file opened as ${kind}`);
const keep = (host: HTMLElement) => [...host.querySelectorAll<HTMLAnchorElement>("a[data-keep]")].map((link) => [link.getAttribute("href"), link.getAttribute("download")]);

describe("which addresses the page opens", () => {
  test("a file the daemon's own routes serve, and nothing else", () => {
    expect(ownFile(FILE)).toBe(true);
    expect(ownFile("/api/control/preview/file?path=workspace%2Fpage.html")).toBe(true);
    expect(ownFile("/api/control/system/files/raw?path=a.pdf")).toBe(true);
    for (const other of ["", "https://example.com/a.pdf", "//example.com/api/control/a", "/api/controlx/a", "/api/control", "/dashboard/", "javascript:alert(1)", "data:text/html,<p>", "/api/control/../../dashboard/x", "/api/control/..%2F..%2Fx/../../../y", "/api/control/\\..\\..\\x/../../.."]) {
      expect({ other, own: ownFile(other) }).toEqual({ other, own: false });
    }
  });

  test("its own address names the file and what it is called, each as one value", () => {
    expect(viewPage(FILE, "a b&c.pdf")).toBe(`/view?src=${encodeURIComponent(FILE)}&name=a+b%26c.pdf`);
  });
});

describe("what a file is shown as", () => {
  test("by the type the daemon sent, then by its name; HTML is a page only from the preview's address", () => {
    const kinds = (rows: [name: string, type: string][]) => rows.map(([name, type]) => viewKind(FILE, name, type));
    expect(kinds([["a.png", "image/png"], ["a.jpg", "image/jpeg; q=1"], ["a.webp", "IMAGE/WEBP"]])).toEqual(["picture", "picture", "picture"]);
    // A picture that can carry script is read as its source, never drawn.
    expect(viewKind(FILE, "a.svg", "image/svg+xml")).toBe("text");
    expect(kinds([["a.mp4", "video/mp4"], ["clip.mov", "application/octet-stream"], ["a.oga", "audio/ogg"], ["voice.mp3", "application/octet-stream"]])).toEqual(["video", "video", "audio", "audio"]);
    expect(viewKind(FILE, "report.pdf", "application/pdf")).toBe("pdf");
    // Its name alone does not make a PDF of a file sent as something else.
    expect(viewKind(FILE, "report.pdf", "application/octet-stream")).toBe("other");
    expect(kinds([["notes.md", "application/octet-stream"], ["run.log", "application/octet-stream"], ["rows.csv", "text/csv"], ["data.json", "application/json"], ["a.ts", "application/octet-stream"], ["page.html", "text/html"]])).toEqual(["text", "text", "text", "text", "text", "text"]);
    expect(kinds([["deck.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"], ["a.zip", "application/zip"], ["a.psd", "application/octet-stream"]])).toEqual(["other", "other", "other"]);
    expect(viewKind("/api/control/preview/file?path=a.html", "a.html", "text/html")).toBe("page");
    expect(viewKind("/api/control/preview/turn/turn_1?at=1&length=2", "page.html", "text/html")).toBe("page");
  });

  test("a long file's words are its beginning, and say so; a refusal is said in the daemon's words", async () => {
    const long = "a".repeat(500 * 1024);
    const read = await openFile(FILE, "long.log", (async () => new Response(long, { headers: { "content-type": "text/plain", "content-length": String(long.length) } })) as unknown as typeof fetch);
    expect({ kind: read.kind, bytes: read.bytes, shown: read.text?.length, cut: read.cut }).toEqual({ kind: "text", bytes: 500 * 1024, shown: 400 * 1024, cut: true });
    const short = await openFile(FILE, "short.log", (async () => new Response("all of it", { headers: { "content-type": "text/plain" } })) as unknown as typeof fetch);
    expect({ text: short.text, cut: short.cut, bytes: short.bytes }).toEqual({ text: "all of it", cut: false, bytes: null });
    const gone = openFile(FILE, "a.png", (async () => new Response(JSON.stringify({ error: "that file is no longer on disk: attachments are swept by retention" }), { status: 410, headers: { "content-type": "application/json" } })) as unknown as typeof fetch);
    expect(gone).rejects.toThrow("that file is no longer on disk: attachments are swept by retention");
  });
});

describe("the page", () => {
  test("a picture, a video and a sound where they stand, under the file's name, its size and its download", async () => {
    answer(sent("image/png", new Uint8Array(2048)));
    await renderPage(at("shot.png"), async (host) => {
      await opened(host, "picture");
      expect(host.querySelector("main img")!.getAttribute("src")).toBe(FILE);
      expect(host.querySelector("main h1")!.textContent).toBe("shot.png");
      expect(host.querySelector("main")!.textContent).toContain("2 KB");
      expect(keep(host)).toEqual([[FILE, "shot.png"]]);
      expect([...host.querySelectorAll("main button")].some((button) => button.textContent?.trim() === "Back")).toBe(true);
    });
    answer(sent("video/mp4"));
    await renderPage(at("clip.mp4"), async (host) => {
      await opened(host, "video");
      const video = host.querySelector("main video")!;
      expect([video.getAttribute("src"), video.hasAttribute("controls"), video.getAttribute("preload")]).toEqual([FILE, true, "metadata"]);
    });
    answer(sent("audio/ogg"));
    await renderPage(at("voice.oga"), async (host) => {
      await opened(host, "audio");
      expect(host.querySelector("main audio")!.getAttribute("src")).toBe(FILE);
    });
  });

  test("markdown as a page with its source a press away, and a log, a CSV and JSON as their words", async () => {
    answer(sent("text/markdown", "# Deploy notes\n\nShipped."));
    await renderPage(at("notes.md"), async (host) => {
      await opened(host, "text");
      await eventually(() => [...host.querySelectorAll("main h1")].some((heading) => heading.textContent === "Deploy notes"), 2_000, "the page drawn");
      press(host, "Show its source");
      await eventually(() => host.querySelector("main pre")?.textContent?.includes("# Deploy notes") === true, 2_000, "its source");
    });
    for (const [name, type, words] of [["run.log", "text/plain", "step 1 ok\nstep 2 failed"], ["rows.csv", "text/csv", "name,count\nnova,3"], ["data.json", "application/json", '{"agents":5}']] as const) {
      answer(sent(type, words));
      await renderPage(at(name), async (host) => {
        await opened(host, "text");
        await eventually(() => host.querySelector("main pre")?.textContent?.includes(words.split("\n")[0]!) === true, 2_000, `${name} as its words`);
        expect(host.querySelector("main iframe, main img")).toBeNull();
      });
    }
  });

  test("a page an agent wrote is in the preview's sandboxed frame; HTML from any other address is read as its source", async () => {
    const preview = "/api/control/preview/file?path=workspace%2Fmenu.html";
    answer({ "/preview/file?path=workspace/menu.html": { status: 200, body: "<h1>Menu</h1>", type: "text/html" } });
    await renderPage(at("menu.html", preview), async (host) => {
      await opened(host, "page");
      const frame = host.querySelector("main iframe[data-page]")!;
      expect([frame.getAttribute("src"), frame.getAttribute("sandbox"), frame.getAttribute("referrerpolicy")]).toEqual([preview, "allow-scripts", "no-referrer"]);
      expect([...host.querySelectorAll("main h1")].filter((heading) => heading.textContent === "Menu")).toHaveLength(0);
    });
    answer(sent("text/html", "<h1>Menu</h1><script>document.title = 'ran'</script>"));
    await renderPage(at("menu.html"), async (host) => {
      await opened(host, "text");
      await eventually(() => host.querySelector("main pre")?.textContent?.includes("<h1>Menu</h1>") === true, 2_000, "its source");
      expect(host.querySelector("main iframe")).toBeNull();
      expect([...host.querySelectorAll("main h1")].filter((heading) => heading.textContent === "Menu")).toHaveLength(0);
    });
  });

  test("a PDF is drawn in the page where the browser has a reader, and handed to the device, in this window, where it has none", async () => {
    answer(sent("application/pdf", "%PDF-1.7"));
    await renderPage(at("report.pdf"), async (host) => {
      await opened(host, "pdf");
      const open = host.querySelector<HTMLAnchorElement>("main a[data-pdf-open]")!;
      expect([open.getAttribute("href"), open.hasAttribute("target"), open.textContent?.trim()]).toEqual([FILE, false, "Open it"]);
      expect(host.querySelector("main iframe")).toBeNull();
      expect(keep(host)).toHaveLength(2);
    });
    const reader = Object.getOwnPropertyDescriptor(navigator, "pdfViewerEnabled");
    Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, value: true });
    try {
      await renderPage(at("report.pdf"), async (host) => {
        await opened(host, "pdf");
        const frame = host.querySelector("main iframe[data-pdf]")!;
        // The browser's reader does not open in a sandboxed frame; the answer's type and the daemon's headers hold it.
        expect([frame.getAttribute("src"), frame.getAttribute("title"), frame.hasAttribute("sandbox")]).toEqual([FILE, "report.pdf", false]);
        expect(host.querySelector("main a[data-pdf-open]")).toBeNull();
        expect(keep(host)).toHaveLength(1);
      });
    } finally {
      if (reader) Object.defineProperty(navigator, "pdfViewerEnabled", reader);
      else delete (navigator as unknown as Record<string, unknown>).pdfViewerEnabled;
    }
  });

  test("anything else is a card with its name, its size and its download", async () => {
    answer(sent("application/vnd.openxmlformats-officedocument.presentationml.presentation", new Uint8Array(3 * 1024 * 1024)));
    await renderPage(at("deck.pptx"), async (host) => {
      await opened(host, "other");
      const main = host.querySelector("main")!;
      expect(main.textContent).toContain("Not something to show here");
      expect(main.querySelector("h1")!.textContent).toBe("deck.pptx");
      expect(main.textContent).toContain("3.0 MB");
      expect(keep(host)).toEqual([[FILE, "deck.pptx"], [FILE, "deck.pptx"]]);
      expect(main.querySelector("iframe, img, video, audio, pre")).toBeNull();
    });
  });

  test("an address that is not the daemon's own is never asked for, framed or drawn", async () => {
    const asked: string[] = [];
    const stub = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      asked.push(String(typeof input === "string" ? input : (input as Request).url));
      return stub(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      for (const src of ["https://example.com/report.pdf", "/api/control/../../llm-gateway/x.pdf", "javascript:alert(1)"]) {
        await renderPage(at("report.pdf", src), async (host) => {
          await eventually(() => host.querySelector("main")?.textContent?.includes("Not a file of Nouride's") === true, 3_000, `${src} refused`);
          expect(host.querySelector("main iframe, main img, main video, main audio, main a[data-keep]")).toBeNull();
        });
      }
    } finally {
      globalThis.fetch = stub;
    }
    expect(asked.filter((url) => url.includes("example.com") || url.includes("llm-gateway") || url.startsWith("javascript"))).toEqual([]);
  });

  test("a file that is gone says so in the daemon's words, with the way back still there", async () => {
    answer({ [FILE.replace("/api/control", "")]: { status: 410, body: { error: "that file is no longer on disk: attachments are swept by retention" } } });
    await renderPage(at("shot.png"), async (host) => {
      await eventually(() => host.querySelector('main [role="alert"]')?.textContent?.includes("that file is no longer on disk") === true, 3_000, "the refusal");
      expect([...host.querySelectorAll("main button")].some((button) => button.textContent?.trim() === "Back")).toBe(true);
      expect(keep(host)).toEqual([]);
    });
  });
});

describe("the way back", () => {
  const back = (host: HTMLElement) => ([...host.querySelectorAll("main button")].find((button) => button.textContent?.trim() === "Back") as HTMLElement).click();

  test("opened by its address alone, Back is Home", async () => {
    answer(sent("image/png"));
    await renderPage(at("shot.png"), async (host, app) => {
      await opened(host, "picture");
      back(host);
      await eventually(() => app.location() === "/", 3_000, "Home");
    });
  });

  test("opened from a page, Back is that page, where it was", async () => {
    answer({
      ...sent("application/pdf", "%PDF-1.7"),
      "/system/files?path=workspace/menu.html": { status: 200, body: { path: "workspace/menu.html", entries: [], more: 0, leftOut: false, file: { name: "menu.html", path: "workspace/menu.html", kind: "file", sizeBytes: 64, modifiedAt: Date.now() } } },
      "/system/files/read?path=workspace/menu.html": { status: 200, body: { entry: { name: "menu.html", path: "workspace/menu.html", kind: "file", sizeBytes: 64, modifiedAt: Date.now() }, kind: "text", text: "<h1>Menu</h1>", truncated: false, masked: false } },
      "/preview/file?path=workspace/menu.html": { status: 200, body: "<h1>Menu</h1>", type: "text/html" },
    });
    await renderPage("/files?path=workspace/menu.html", async (host, app) => {
      await eventually(() => [...host.querySelectorAll("main button")].some((button) => button.textContent?.trim() === "Preview"), 3_000, "the file in Files");
      press(host, "Preview");
      const doc = host.ownerDocument;
      await eventually(() => doc.querySelector('[role="dialog"] a[data-view]') !== null, 2_000, "the preview over the page");
      const link = doc.querySelector<HTMLAnchorElement>('[role="dialog"] a[data-view]')!;
      // In this window: the link has nowhere else to open.
      expect(link.hasAttribute("target")).toBe(false);
      link.click();
      await eventually(() => app.location() === "/view" && kindShown(host) === "page", 3_000, "the preview page");
      expect(app.search()).toEqual({ src: "/api/control/preview/file?path=workspace%2Fmenu.html", name: "menu.html" });
      back(host);
      await eventually(() => app.location() === "/files", 3_000, "Files again");
      expect(app.search()).toEqual({ path: "workspace/menu.html" });
    });
  });
});
