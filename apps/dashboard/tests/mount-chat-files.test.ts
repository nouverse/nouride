/**
 * A conversation's files open beside the chat as the pane's `file` kind (`files/FilePane.tsx`, `chat-file.ts`): every
 * file the dashboard can draw, sent by the agent or attached by the person, has Open on the Chats page and is shown
 * there as what it is, under a bar with its name, what it is, its size, who sent it and when, Download and Open in a
 * tab. The files of one message page together, a file sent again under its name is followed, and a file the dashboard
 * cannot draw is a row that downloads it. Where there is no pane, each opens as it did. And a message written while
 * one is open says which, with the second a video or a sound is at, for the agent to be told.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { ChatChoices, ChatTurn, TurnAttachment } from "@nouride/wire";
import { answer, dom, recordPosts, renderPage, type as typeIn, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const page = () => dom.document as unknown as Document;
const one = (selector: string) => page().querySelector(selector) as HTMLElement | null;
const all = (selector: string) => [...page().querySelectorAll(selector)] as HTMLElement[];
const text = (selector: string) => (one(selector)?.textContent ?? "").replace(/\s+/g, " ").trim();

const OWN: ChatChoices = { model: { own: "gemini-3.8-flash" }, effort: { own: "low" }, efforts: ["low", "medium", "high"] };
const transcript = WIRE["/sessions/ses_1/turns"] as { turns: ChatTurn[] } & Record<string, unknown>;
const live = WIRE["/sessions/ses_1/live"] as Record<string, unknown>;
const NOW = Date.now();

/** A file of a turn, at its place among the turn's files. */
const file = (turn: string, index: number, name: string, mimeType: string, kind: string, direction: "in" | "out" = "out", bytes = 2048): TurnAttachment => ({ name, mimeType, kind, bytes, direction, url: `turns/${turn}/files/${index}` });
const turnOf = (id: string, at: number, attachments: TurnAttachment[]): ChatTurn => ({ ...transcript.turns[0]!, id, startedAt: at, endedAt: at, steps: [], attachments });
const bytesOf = (turn: string, index: number, body: string, type: string) => ({ [`/sessions/ses_1/turns/${turn}/files/${index}`]: { status: 200, body, type } });

/** One answer of every kind of file, and what the person attached to the question. */
const SENT = (turn: string) => [
  file(turn, 0, "brief.txt", "text/plain", "document", "in"),
  file(turn, 1, "chart.png", "image/png", "image"),
  file(turn, 2, "paper.pdf", "application/pdf", "document"),
  file(turn, 3, "note.md", "text/markdown", "document"),
  file(turn, 4, "voice.mp3", "audio/mpeg", "audio"),
  file(turn, 5, "data.zip", "application/zip", "document"),
  file(turn, 6, "clip.mp4", "video/mp4", "video", "in"),
];
const served = (turns: ChatTurn[], more: Record<string, { status: number; body: unknown; type?: string }> = {}) => ({
  "/chat/choices?session=ses_1": ok(OWN),
  "/chat/models": ok({ models: [] }),
  "/sessions/ses_1/turns": ok({ ...transcript, turns }),
  "/sessions/ses_1/live": ok({ ...live, turn: null }),
  ...more,
});

test("a message no turn has taken yet says how many files went with its words; files alone say it as its words", async () => {
  const waiting = [{ id: "m1", text: "Which numbers are in these?", files: 2 }, { id: "m2", text: "", files: 1 }, { id: "m3", text: "And why?" }];
  answer(served([turnOf("turn_1", NOW - 60_000, [])], { "/sessions/ses_1/live": ok({ ...live, turn: null, waiting }) }));
  const thread = () => text('[role="region"][aria-label="Conversation"]');
  await renderPage("/chat/ses_1", async () => {
    await eventually(() => thread().includes("And why?"), 4_000, "what waits");
    expect(all("[data-files-awaited]").map((each) => each.parentElement!.textContent!.replace(/\s+/g, " ").trim())).toEqual(["2 filesWhich numbers are in these?"]);
    expect(thread().split("1 file").length - 1).toBe(1);
  });
});

let reader: PropertyDescriptor | undefined;
function pdfReader(has: boolean): void {
  reader = Object.getOwnPropertyDescriptor(navigator, "pdfViewerEnabled");
  Object.defineProperty(navigator, "pdfViewerEnabled", { configurable: true, value: has });
}
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1440, height: 900 });
  if (reader) Object.defineProperty(navigator, "pdfViewerEnabled", reader);
  else delete (navigator as unknown as Record<string, unknown>).pdfViewerEnabled;
  reader = undefined;
});

describe("a conversation's file, by what its turn says of it", () => {
  test("its id is its turn and its place there; it opens where its bytes are kept and it is something the dashboard draws", async () => {
    const { fileIdOf, opensInPane, shownAs } = await import("@/commons/lib/chat-file");
    expect(fileIdOf(file("turn_a", 3, "a.pdf", "application/pdf", "document"))).toBe("turn_a/3");
    expect(fileIdOf({ name: "gone.pdf", mimeType: "application/pdf", kind: "document", direction: "out" })).toBeNull();
    expect(fileIdOf({ name: "odd", mimeType: "x", kind: "document", direction: "out", url: "files/odd" })).toBeNull();
    const drawn = (name: string, mimeType: string, kind = "document") => shownAs(file("t", 0, name, mimeType, kind));
    expect([drawn("a.png", "image/png", "image"), drawn("clip.bin", "application/octet-stream", "video"), drawn("note.bin", "application/octet-stream", "voice"), drawn("a.pdf", "application/pdf"), drawn("a.md", "text/markdown"), drawn("a.csv", "text/csv"), drawn("page.html", "text/html"), drawn("main.ts", "application/octet-stream"), drawn("a.zip", "application/zip"), drawn("a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")]).toEqual(["picture", "video", "audio", "pdf", "text", "text", "text", "text", "other", "other"]);
    expect(opensInPane(file("t", 0, "a.pdf", "application/pdf", "document"))).toBe(true);
    expect(opensInPane(file("t", 0, "a.zip", "application/zip", "document"))).toBe(false);
    expect(opensInPane({ name: "gone.pdf", mimeType: "application/pdf", kind: "document", direction: "out" })).toBe(false);
  });

  test("the files of one message page together: one side of a turn, without what does not open", async () => {
    const { fileIn } = await import("@/commons/lib/chat-file");
    const turns = [turnOf("turn_a", NOW, SENT("turn_a")), turnOf("turn_b", NOW + 5_000, [file("turn_b", 0, "later.pdf", "application/pdf", "document")])];
    expect(fileIn(turns, "turn_a/2")).toMatchObject({ file: { name: "paper.pdf" }, turn: { id: "turn_a" }, pages: ["turn_a/1", "turn_a/2", "turn_a/3", "turn_a/4"] });
    expect(fileIn(turns, "turn_a/0")?.pages).toEqual(["turn_a/0", "turn_a/6"]);
    expect(fileIn(turns, "turn_a/9")).toBeNull();
    expect(fileIn(turns, "turn_z/0")).toBeNull();
  });

  test("a file sent again is the newest one an agent sent under its name in a later turn, never an earlier or an attached one", async () => {
    const { sentAgain } = await import("@/commons/lib/chat-file");
    const paper = (turn: string, direction: "in" | "out" = "out") => file(turn, 0, "paper.pdf", "application/pdf", "document", direction);
    const turns = [turnOf("turn_a", NOW, [paper("turn_a")]), turnOf("turn_b", NOW + 1, [paper("turn_b")]), turnOf("turn_c", NOW + 2, [paper("turn_c", "in")]), turnOf("turn_d", NOW + 3, [paper("turn_d")]), turnOf("turn_e", NOW + 4, [file("turn_e", 0, "other.pdf", "application/pdf", "document")])];
    expect(sentAgain(turns, "turn_a/0")).toMatchObject({ id: "turn_d/0", turn: { id: "turn_d" } });
    expect(sentAgain(turns, "turn_b/0")?.id).toBe("turn_d/0");
    // What the person attached under that name is theirs, not the agent's file written again.
    expect(sentAgain(turns.slice(0, 3), "turn_a/0")?.id).toBe("turn_b/0");
    expect(sentAgain(turns.slice(0, 3), "turn_b/0")).toBeNull();
    expect(sentAgain(turns, "turn_d/0")).toBeNull();
    expect(sentAgain(turns, "turn_e/0")).toBeNull();
    expect(sentAgain(turns, "turn_x/0")).toBeNull();
  });
});

describe("on the Chats page", () => {
  test("every file the dashboard draws has Open, sent and attached alike; one it cannot draw is a row that downloads it", async () => {
    answer(served([turnOf("turn_f1", NOW - 60_000, SENT("turn_f1"))]));
    const seen = { opens: [] as string[], keeps: [] as string[], views: 0, pressed: "" };
    await renderPage("/chat/ses_1", async (_host, app) => {
      await eventually(() => all("[data-file-open]").length >= 6, 4_000, "the files of the conversation");
      seen.opens = all("[data-file-open]").map((open) => open.getAttribute("title") ?? "");
      seen.keeps = all("a[data-file-download]").map((row) => `${row.getAttribute("download")} ${row.getAttribute("href")}`);
      // Nothing here leads to the preview page: what opens, opens beside the chat.
      seen.views = all("[data-view]").length;
      all("[data-file-open]").find((open) => open.getAttribute("title") === "Open paper.pdf")!.click();
      await eventually(() => app.search().pane !== undefined, 2_000, "the pane asked for");
      seen.pressed = String(app.search().pane);
    });
    expect(seen.opens.sort()).toEqual(["Open brief.txt", "Open chart.png", "Open clip.mp4", "Open note.md", "Open paper.pdf", "Open voice.mp3"]);
    expect(seen.keeps).toEqual(["data.zip /api/control/sessions/ses_1/turns/turn_f1/files/5"]);
    expect(seen.views).toBe(0);
    expect(seen.pressed).toBe("file:turn_f1/2");
  });

  test("a PDF opens beside the chat under its bar: its name, what it is, its size, who sent it and when, Download, Open in a tab, its message's pages", async () => {
    pdfReader(true);
    answer(served([turnOf("turn_f2", NOW - 5 * 60_000, SENT("turn_f2"))], bytesOf("turn_f2", 2, "%PDF-1.4 paper", "application/pdf")));
    const seen = { kind: "", title: "", line: "", frame: "", download: "", name: "", tab: "", target: "", at: "", bar: [] as string[], next: "" };
    await renderPage("/chat/ses_1?pane=file:turn_f2/2", async (_host, app) => {
      await eventually(() => one("[data-file-pane] iframe[data-pdf]") !== null, 4_000, "the PDF beside the chat");
      seen.kind = one("[data-pane]")!.getAttribute("data-pane-kind") ?? "";
      seen.title = text("[data-pane-title]");
      seen.line = text("[data-pane-line]");
      seen.frame = one("iframe[data-pdf]")!.getAttribute("src") ?? "";
      seen.download = one("[data-pane-bar] [data-file-download]")!.getAttribute("href") ?? "";
      seen.name = one("[data-pane-bar] [data-file-download]")!.getAttribute("download") ?? "";
      seen.tab = one("[data-pane-bar] [data-file-tab]")!.getAttribute("href") ?? "";
      seen.target = one("[data-pane-bar] [data-file-tab]")!.getAttribute("target") ?? "";
      seen.at = text("[data-pane-at]");
      // Only what shows a file: nothing of an artifact's bar.
      seen.bar = ["data-modes", "data-share", "data-sources", "data-ask-page", "data-full-screen"].filter((mark) => one(`[data-pane-bar] [${mark}]`) !== null);
      one("[data-pane-next]")!.click();
      await eventually(() => app.search().pane !== "file:turn_f2/2", 2_000, "the next file asked for");
      seen.next = String(app.search().pane);
    });
    const src = "/api/control/sessions/ses_1/turns/turn_f2/files/2";
    expect(seen).toEqual({ kind: "file", title: "paper.pdf", line: "PDF · 14 B · Nouva · 5 min ago", frame: src, download: src, name: "paper.pdf", tab: `/dashboard/view?${new URLSearchParams({ src, name: "paper.pdf" })}`, target: "_blank", at: "2 / 4", bar: [], next: "file:turn_f2/3" });
  });

  test("each kind is drawn as what it is: a picture, a sound, markdown as a page, text as its words; what the person attached is theirs", async () => {
    const turn = turnOf("turn_f3", NOW - 60_000, SENT("turn_f3"));
    const bytes = { ...bytesOf("turn_f3", 0, "ringkas dulu\n", "text/plain"), ...bytesOf("turn_f3", 1, "png", "image/png"), ...bytesOf("turn_f3", 3, "# Catatan\n\nisi catatan\n", "text/markdown"), ...bytesOf("turn_f3", 4, "mp3", "audio/mpeg"), ...bytesOf("turn_f3", 6, "mp4!", "video/mp4") };
    answer(served([turn], bytes));
    const seen: Record<string, string> = {};
    const open = async (index: number, drawn: string) => {
      await renderPage(`/chat/ses_1?pane=file:turn_f3/${index}`, async () => {
        await eventually(() => one(`[data-file-pane] ${drawn}`) !== null, 4_000, `file ${index} drawn`);
        seen[index] = `${one("[data-file-shown]")!.getAttribute("data-file-shown")} | ${text("[data-pane-line]")} | ${text(`[data-file-pane] ${drawn}`)}`;
      });
    };
    await open(1, "img");
    await open(4, "audio");
    await open(6, "video");
    await open(3, "h1");
    await open(0, "pre");
    expect(seen[1]).toBe("picture | Picture · 3 B · Nouva · 1 min ago | ");
    expect(seen[4]).toBe("audio | Sound · 3 B · Nouva · 1 min ago | ");
    expect(seen[6]).toBe("video | Video · 4 B · You · 1 min ago | ");
    expect(seen[3]).toBe("text | Markdown · 23 B · Nouva · 1 min ago | Catatan");
    expect(seen[0]).toContain("text | Text · 13 B · You · 1 min ago | ");
    expect(seen[0]).toContain("ringkas dulu");
  });

  test("a sound's row has a width of its own, up to the reply's: its player is not as narrow as the file's name", async () => {
    answer(served([turnOf("turn_s1", NOW - 60_000, [file("turn_s1", 0, "a.mp3", "audio/mpeg", "audio")])]));
    const seen = { row: "", player: "" };
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => one("[data-audio-row] audio") !== null, 4_000, "the sound's row");
      seen.row = one("[data-audio-row]")!.className;
      seen.player = one("[data-audio-row] audio")!.className;
    });
    // The player fills its row, so the row's width is the player's: one of its own, never wider than the reply.
    expect(seen.row.split(/\s+/)).toEqual(expect.arrayContaining(["w-[300px]", "max-w-full"]));
    expect(seen.player.split(/\s+/)).toContain("w-full");
  });

  test("a file's row beside a picture is as tall as itself, not stretched to the picture's height", async () => {
    answer(served([turnOf("turn_r1", NOW - 60_000, [file("turn_r1", 0, "note.txt", "text/plain", "document", "in"), file("turn_r1", 1, "tall.png", "image/png", "image", "in")])]));
    const seen = { rows: "", held: 0 };
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => all("[data-file-open]").length >= 2, 4_000, "the two files");
      seen.rows = one("[data-file-rows]")!.className;
      seen.held = all("[data-file-rows] > [data-file-open]").length;
    });
    // The row and the picture stand in one line of files, each at its own height.
    expect(seen.held).toBe(2);
    expect(seen.rows.split(/\s+/)).toContain("items-start");
  });

  test("an album's tile opens its file beside the chat, a page among the message's files, and no gallery", async () => {
    const turn = turnOf("turn_f4", NOW - 60_000, [file("turn_f4", 0, "a.png", "image/png", "image"), file("turn_f4", 1, "b.png", "image/png", "image"), file("turn_f4", 2, "c.pdf", "application/pdf", "document")]);
    answer(served([turn], bytesOf("turn_f4", 1, "png", "image/png")));
    const seen = { pane: "", gallery: true, at: "" };
    await renderPage("/chat/ses_1", async (_host, app) => {
      await eventually(() => all("[data-album] button").length === 2, 4_000, "the album");
      all("[data-album] button")[1]!.click();
      await eventually(() => one("[data-file-pane] img") !== null, 3_000, "the picture beside the chat");
      seen.pane = String(app.search().pane);
      seen.gallery = one('[role="dialog"]') !== null;
      seen.at = text("[data-pane-at]");
    });
    expect(seen).toEqual({ pane: "file:turn_f4/1", gallery: false, at: "2 / 3" });
  });

  test("the agent sends the open file again: the pane shows the new one and says who changed it; an older one opened on purpose stays", async () => {
    pdfReader(true);
    const first = turnOf("turn_g1", NOW - 120_000, [file("turn_g1", 0, "laporan.pdf", "application/pdf", "document")]);
    const second = turnOf("turn_g2", NOW - 1_000, [file("turn_g2", 0, "laporan.pdf", "application/pdf", "document", "out", 4096)]);
    const bytes = { ...bytesOf("turn_g1", 0, "%PDF old", "application/pdf"), ...bytesOf("turn_g2", 0, "%PDF newer one", "application/pdf") };
    answer(served([first], bytes));
    const seen = { before: "", pane: "", line: "", mark: "", frame: "", older: "", olderLine: "" };
    await renderPage("/chat/ses_1?pane=file:turn_g1/0", async (_host, app) => {
      await eventually(() => one("[data-file-pane] iframe[data-pdf]") !== null, 4_000, "the report beside the chat");
      seen.before = text("[data-pane-line]");
      answer(served([first, second], bytes));
      await app.queryClient.invalidateQueries({ queryKey: ["transcript", "ses_1"] });
      await eventually(() => app.search().pane === "file:turn_g2/0" && one("[data-pane-line]")?.getAttribute("data-pane-line") === "changed" && one("iframe[data-pdf]") !== null, 4_000, "the new report");
      seen.pane = String(app.search().pane);
      seen.line = text("[data-pane-line]");
      seen.mark = one("[data-pane-line]")!.getAttribute("data-pane-line") ?? "";
      seen.frame = one("iframe[data-pdf]")!.getAttribute("src") ?? "";
    });
    // Opened from an old message with a newer one there already: the one asked for.
    answer(served([turnOf("turn_h1", NOW - 120_000, [file("turn_h1", 0, "laporan.pdf", "application/pdf", "document")]), turnOf("turn_h2", NOW - 1_000, [file("turn_h2", 0, "laporan.pdf", "application/pdf", "document")])], bytesOf("turn_h1", 0, "%PDF old", "application/pdf")));
    await renderPage("/chat/ses_1?pane=file:turn_h1/0", async (_host, app) => {
      await eventually(() => one("[data-file-pane] iframe[data-pdf]") !== null, 4_000, "the older report");
      seen.older = String(app.search().pane);
      seen.olderLine = one("[data-pane-line]")!.getAttribute("data-pane-line") ?? "";
    });
    expect(seen.before).toBe("PDF · 8 B · Nouva · 2 min ago");
    expect(seen).toMatchObject({ pane: "file:turn_g2/0", line: "Changed by Nouva just now", mark: "changed", frame: "/api/control/sessions/ses_1/turns/turn_g2/files/0", older: "file:turn_h1/0", olderLine: "" });
  });

  test("an address that names no file of the conversation says so, with the way out", async () => {
    answer(served([turnOf("turn_f5", NOW, SENT("turn_f5"))]));
    const seen = { title: "", close: false };
    await renderPage("/chat/ses_1?pane=file:turn_nope/0", async () => {
      await eventually(() => text("[data-pane-title]") === "Not a file of this conversation", 4_000, "the pane saying so");
      seen.title = text("[data-pane-title]");
      seen.close = one("[data-pane-bar] [data-close]") !== null;
    });
    expect(seen.title).toBe("Not a file of this conversation");
    expect(seen.close).toBe(true);
  });
});

describe("a file of the turn still running", () => {
  test("what the person attached opens while the agent is still answering: the transcript holds only finished turns", async () => {
    const asking = { ...turnOf("turn_r1", NOW, [file("turn_r1", 0, "shot.png", "image/png", "image", "in")]), status: "running", endedAt: null };
    answer({ ...served([turnOf("turn_f6", NOW - 60_000, [])], bytesOf("turn_r1", 0, "png", "image/png")), "/sessions/ses_1/live": ok({ ...live, turn: { ...asking, cursor: 0 } }) });
    const seen = { title: "", src: "" };
    await renderPage("/chat/ses_1?pane=file:turn_r1/0", async () => {
      await eventually(() => one("[data-file-pane] img") !== null, 4_000, "the picture drawn");
      seen.title = text("[data-pane-title]");
      seen.src = one("[data-file-pane] img")!.getAttribute("src") ?? "";
    });
    expect(seen).toEqual({ title: "shot.png", src: "/api/control/sessions/ses_1/turns/turn_r1/files/0" });
  });
});

describe("on a phone", () => {
  test("the file is the whole screen with the way back to the chat, its bar without Open in a tab; a PDF with no reader is offered to open and to download", async () => {
    pdfReader(false);
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(served([turnOf("turn_p1", NOW - 60_000, SENT("turn_p1"))], bytesOf("turn_p1", 2, "%PDF-1.4 paper", "application/pdf")));
    const seen = { pane: "", back: false, conversation: true, frame: true, open: "", keep: "", at: "", closed: "", bar: [] as string[] };
    await renderPage("/chat/ses_1?pane=file:turn_p1/2", async (_host, app) => {
      await eventually(() => one("[data-file-pane] [data-pdf-open]") !== null, 4_000, "the PDF offered");
      seen.pane = one("[data-pane]")!.getAttribute("data-pane") ?? "";
      // The bar a phone can hold in one row: Download stays, the tab of its own does not.
      seen.bar = ["data-file-download", "data-file-tab"].filter((mark) => one(`[data-pane-bar] [${mark}]`) !== null);
      seen.back = one("[data-pane-bar] [data-to-chat]") !== null;
      seen.conversation = one('[role="region"][aria-label="Conversation"]') !== null;
      seen.frame = one("[data-file-pane] iframe") !== null;
      seen.open = one("[data-pdf-open]")!.getAttribute("href") ?? "";
      seen.keep = one("[data-file-pane] [data-shown-keep]")!.getAttribute("download") ?? "";
      seen.at = text("[data-pane-at]");
      one("[data-pane-bar] [data-to-chat]")!.click();
      await eventually(() => app.search().pane === undefined, 2_000, "back at the chat");
      seen.closed = app.location();
    });
    expect(seen).toEqual({ pane: "full", back: true, conversation: false, frame: false, open: "/api/control/sessions/ses_1/turns/turn_p1/files/2", keep: "paper.pdf", at: "2 / 4", closed: "/chat/ses_1", bar: ["data-file-download"] });
  });
});

describe("a message written with a file open says which", () => {
  const SENT_OK = { "/chat/send": ok({ sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva", text: "x" }) };
  const sends = (record: { posts: { path: string; body: unknown }[] }) => record.posts.filter((post) => post.path === "/chat/send").map((post) => post.body as Record<string, unknown>);
  /** What plays says where it is, as a browser's player does: by one of its own events. */
  const playedTo = (player: HTMLMediaElement, second: number, event: string) => {
    Object.defineProperty(player, "currentTime", { configurable: true, value: second });
    player.dispatchEvent(new (dom.window as unknown as { Event: typeof Event }).Event(event) as never);
  };

  test("the file, and the second a video stands at whichever way it got there; with the pane closed, nothing", async () => {
    answer(served([turnOf("turn_o1", NOW - 60_000, SENT("turn_o1"))], bytesOf("turn_o1", 6, "mp4!", "video/mp4")));
    const { paneOpenIn } = await import("@/commons/components/pane/open");
    const record = recordPosts(SENT_OK);
    const seconds: unknown[] = [];
    try {
      await renderPage("/chat/ses_1?pane=file:turn_o1/6", async (host, app) => {
        await eventually(() => one("[data-file-pane] video") !== null && paneOpenIn("ses_1") !== null, 4_000, "the video beside the chat");
        const say = async (words: string) => {
          const before = sends(record).length;
          typeIn(host.querySelector("textarea") as HTMLTextAreaElement, words);
          await eventually(() => (host.querySelector('button[aria-label="Send message"]') as HTMLButtonElement | null)?.disabled === false, 2_000, "send enabled");
          (host.querySelector('button[aria-label="Send message"]') as HTMLButtonElement).click();
          await eventually(() => sends(record).length === before + 1, 3_000, "sent");
        };
        const player = one("[data-file-pane] video") as unknown as HTMLMediaElement;
        seconds.push(paneOpenIn("ses_1")!.at ?? null);
        for (const [event, second] of [["loadedmetadata", 0], ["timeupdate", 12.9], ["seeked", 65.2], ["pause", 83.7]] as const) {
          playedTo(player, second, event);
          seconds.push(paneOpenIn("ses_1")!.at ?? null);
        }
        await say("yang lagi gw buka ini apa?");
        one("[data-pane-bar] [data-close]")!.click();
        await eventually(() => app.search().pane === undefined && one("[data-pane]") === null, 2_000, "the pane closed");
        await say("dan sekarang?");
      });
    } finally {
      record.restore();
    }
    expect(seconds).toEqual([null, 0, 12, 65, 83]);
    expect(sends(record)).toEqual([
      { text: "yang lagi gw buka ini apa?", sessionId: "ses_1", open: { kind: "file", id: "turn_o1/6", at: 83 } },
      { text: "dan sekarang?", sessionId: "ses_1" },
    ]);
  });

  test("a sound says its second too; the file stepped to from it starts with none", async () => {
    answer(served([turnOf("turn_o2", NOW - 60_000, SENT("turn_o2"))], { ...bytesOf("turn_o2", 4, "mp3", "audio/mpeg"), ...bytesOf("turn_o2", 3, "# Catatan\n", "text/markdown") }));
    const { paneOpenIn } = await import("@/commons/components/pane/open");
    const seen: unknown[] = [];
    await renderPage("/chat/ses_1?pane=file:turn_o2/4", async () => {
      await eventually(() => one("[data-file-pane] audio") !== null && paneOpenIn("ses_1") !== null, 4_000, "the sound beside the chat");
      playedTo(one("[data-file-pane] audio") as unknown as HTMLMediaElement, 7.4, "timeupdate");
      seen.push({ ...paneOpenIn("ses_1") });
      one("[data-pane-prev]")!.click();
      await eventually(() => one("[data-file-pane] h1") !== null && paneOpenIn("ses_1")?.id === "turn_o2/3", 4_000, "the note before it");
      seen.push({ ...paneOpenIn("ses_1") });
    });
    expect(seen).toEqual([{ kind: "file", id: "turn_o2/4", at: 7 }, { kind: "file", id: "turn_o2/3" }]);
  });

  test("on a phone, the chat over the file sends it with the message", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    answer(served([turnOf("turn_o3", NOW - 60_000, SENT("turn_o3"))], bytesOf("turn_o3", 6, "mp4!", "video/mp4")));
    const record = recordPosts(SENT_OK);
    try {
      await renderPage("/chat/ses_1?pane=file:turn_o3/6", async () => {
        await eventually(() => one('[data-pane="full"] video') !== null && one("[data-page-chat-field] input") !== null, 4_000, "the video, and the chat's field over it");
        playedTo(one('[data-pane="full"] video') as unknown as HTMLMediaElement, 42, "pause");
        typeIn(one("[data-page-chat-field] input") as HTMLInputElement, "ini apa?");
        await eventually(() => (one('[data-page-chat-field] button[aria-label="Send"]') as HTMLButtonElement).disabled === false, 2_000, "send enabled");
        one('[data-page-chat-field] button[aria-label="Send"]')!.click();
        await eventually(() => sends(record).length === 1, 3_000, "sent");
      });
    } finally {
      record.restore();
    }
    expect(sends(record)[0]).toMatchObject({ text: "ini apa?", sessionId: "ses_1", open: { kind: "file", id: "turn_o3/6", at: 42 } });
  });
});

describe("where there is no pane", () => {
  test("a message's files open as they did: the preview page by a link, no Open", async () => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { AttachmentList } = await import("@/commons/components/chat/Attachments");
    const host = page().createElement("div");
    page().body.appendChild(host);
    const root = createRoot(host);
    try {
      root.render(React.createElement(AttachmentList, { sessionId: "ses_1", files: SENT("turn_n1").filter((one) => one.kind !== "video") }));
      await eventually(() => host.querySelector("img") !== null, 2_000, "the files");
      expect(host.querySelectorAll("[data-file-open]").length).toBe(0);
      expect(host.querySelectorAll("a[data-file-download]").length).toBe(0);
      // The picture, the PDF, the text and the archive lead to the preview page; markdown is read in place.
      expect(host.querySelectorAll("a[data-view]").length).toBe(4);
    } finally {
      root.unmount();
      host.remove();
    }
  });
});

test("a file of a conversation that could not be read says why, not that it is opening", async () => {
  answer(served([], { "/sessions/ses_1/turns": { status: 500, body: { error: "The conversation could not be read." } } }));
  let title = "";
  await renderPage("/chat/ses_1?pane=file:turn_f1/0", async () => {
    await eventually(() => text("[data-pane-title]") === "Not opened", 3_000, "the failure said");
    title = text("[data-pane-title]");
  });
  expect(title).toBe("Not opened");
});
