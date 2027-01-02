/**
 * Two or more pictures and videos of one message are an album: a grid of four tiles at most, the last saying how many
 * more there are, each opening the gallery where it is. A video plays in the gallery, where its controls take a drag
 * and the arrow keys themselves. A picture the browser cannot draw leaves the album, and what is neither stays below it.
 * What an agent wrote under a file is under that file, and under the album for one of its pictures.
 *
 * Ten pictures were ten rows on a phone, one screen each.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { dom, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const picture = (name: string) => ({ name, mimeType: "image/png", kind: "image", direction: "out" as const, url: `files/${name}` });
const clip = (name: string) => ({ name, mimeType: "video/mp4", kind: "video", direction: "out" as const, url: `files/${name}` });
const paper = { name: "notes.pdf", mimeType: "application/pdf", kind: "document", direction: "out" as const, url: "files/notes.pdf" };
const SEVEN = [picture("a.png"), clip("b.mp4"), picture("c.png"), paper, picture("d.png"), picture("e.png"), clip("f.mp4"), picture("g.png")];

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});

async function mount(files: unknown[]) {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { AttachmentList } = await import("@/commons/components/chat/Attachments");
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.appendChild(host as never);
  const root = createRoot(host);
  root.render(React.createElement(AttachmentList, { sessionId: "ses_1", files: files as never }));
  unmount = () => (root.unmount(), host.remove());
  await eventually(() => host.querySelector("img, video") !== null, 2_000, "the files");
  return host;
}

/** The pictures on their way as they come, two at a time, until each of `names` is drawn. */
async function come(host: HTMLElement, ...names: string[]) {
  const img = (name: string) => host.querySelector(`img[alt='${name}']`);
  await eventually(() => {
    for (const one of host.querySelectorAll("[data-queued='asked'] img")) one.dispatchEvent(new dom.Event("load") as never);
    return names.every((name) => img(name) !== null);
  }, 2_000, names.join(", "));
}

const doc = () => dom.document as unknown as Document;
const dialog = () => doc().querySelector<HTMLElement>('[role="dialog"]');
const shownName = () => dialog()?.getAttribute("aria-label") ?? null;
const counter = () => dialog()?.querySelector("[aria-live]")?.textContent ?? null;
const album = (host: HTMLElement) => host.querySelector<HTMLElement>("[data-album]");
const tiles = (host: HTMLElement) => [...(album(host)?.querySelectorAll<HTMLButtonElement>("button") ?? [])];

describe("a message's pictures and videos", () => {
  test("the album is as wide as 20rem or its message's column, whichever is narrower, and never a part of the window", async () => {
    const host = await mount(SEVEN);
    const width = album(host)!.className.split(" ").filter((one) => one.startsWith("w-"));
    // Held to the window instead, it stood wider than a chat of 25rem beside a page, and the conversation scrolled sideways.
    expect(width).toEqual(["w-[min(20rem,100%)]"]);
  });

  test("a page's album is one row, a tile a quarter of it however many there are, where a message's is a square", async () => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { Album } = await import("@/commons/components/chat/Album");
    const host = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.appendChild(host as never);
    const root = createRoot(host);
    unmount = () => (root.unmount(), host.remove());
    const items = ["a.png", "b.png"].map((name) => ({ src: `files/${name}`, name, video: false }));
    const drawn = async (row: boolean) => {
      root.render(React.createElement(Album, { items, align: "start", row, onOpen: () => {}, onBroken: () => {} }));
      await eventually(() => album(host)?.className.includes("grid-cols-4") === row, 2_000, row ? "the row" : "the square");
      return album(host)!.className.split(" ").filter((one) => one.startsWith("w-") || one.startsWith("grid-cols-"));
    };
    expect(await drawn(true)).toEqual(["grid-cols-4", "w-[min(32rem,100%)]"]);
    expect(await drawn(false)).toEqual(["grid-cols-2", "w-[min(20rem,100%)]"]);
  });

  test("seven are four tiles, the last saying three more, and the file among them stays below", async () => {
    const host = await mount(SEVEN);
    await come(host, "a.png", "c.png", "d.png");
    expect(album(host)!.dataset.album).toBe("7");
    expect(tiles(host).map((tile) => tile.getAttribute("aria-label"))).toEqual(["a.png", "b.mp4", "c.png", "d.png, and 3 more"]);
    expect(album(host)!.querySelector("[data-album-more]")!.textContent).toBe("+3");
    // Nothing of the album is drawn a second time outside it, and the clip in it is its name: it plays in the gallery.
    expect(host.querySelectorAll("img").length).toBe(3);
    expect(host.querySelectorAll("video").length).toBe(0);
    expect(tiles(host).map((tile) => tile.querySelector("[data-album-video]") !== null)).toEqual([false, true, false, false]);
    expect(tiles(host)[1]!.textContent).toBe("b.mp4");
    expect(host.textContent).toContain("notes.pdf");
    expect(album(host)!.textContent).not.toContain("notes.pdf");
  });

  test("what the agent wrote under one is under it: under the album for its pictures, in the file's own column for a file", async () => {
    const host = await mount([{ ...picture("a.png"), caption: "The *first* of two" }, picture("b.png"), { ...paper, caption: "What was said" }]);
    const said = [...host.querySelectorAll<HTMLElement>("[data-file-caption]")];
    expect(said.map((words) => words.textContent)).toEqual(["The first of two", "What was said"]);
    expect(said[0]!.querySelector("em")!.textContent).toBe("first");
    expect(said[0]!.previousElementSibling).toBe(album(host));
    expect([said[1]!.parentElement!.textContent, said[1]!.closest("[data-file-rows]") !== null]).toEqual(["notes.pdfapplication/pdfWhat was said", true]);
  });

  test("the last tile opens the gallery on the fourth of seven, and the ones not drawn are gone through there", async () => {
    const host = await mount(SEVEN);
    tiles(host)[3]!.click();
    await eventually(() => shownName() === "d.png", 2_000, "the gallery");
    expect(counter()).toBe("4 / 7");
    dialog()!.querySelector<HTMLButtonElement>('[aria-label="The next picture"]')!.click();
    await eventually(() => shownName() === "e.png", 1_000, "the fifth");
    dialog()!.querySelector<HTMLButtonElement>('[aria-label="The next picture"]')!.click();
    await eventually(() => shownName() === "f.mp4", 1_000, "the clip");
    const video = dialog()!.querySelector<HTMLVideoElement>("video")!;
    expect(video.controls).toBe(true);
    expect(video.getAttribute("src")).toMatch(/files\/f\.mp4$/);
    expect(dialog()!.querySelector("img")).toBeNull();
  });

  test("in the gallery a drag and an arrow key on a clip are the clip's, and elsewhere they turn the set", async () => {
    const host = await mount([picture("a.png"), clip("b.mp4"), picture("c.png"), picture("d.png")]);
    tiles(host)[1]!.click();
    await eventually(() => shownName() === "b.mp4", 2_000, "the clip");
    const video = dialog()!.querySelector<HTMLVideoElement>("video")!;
    const pointer = (on: Element, type: string, x: number) => on.dispatchEvent(new dom.PointerEvent(type, { clientX: x, clientY: 400, pointerType: "touch", bubbles: true }) as never);
    pointer(video, "pointerdown", 300);
    pointer(video, "pointerup", 100);
    video.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }) as never);
    // Had either turned the set, one step back would not land on the first.
    dom.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "ArrowLeft" }) as never);
    await eventually(() => shownName() === "a.png", 1_000, "the first, one step back from the clip");
    // The same two, not on the clip.
    dom.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "ArrowRight" }) as never);
    await eventually(() => shownName() === "b.mp4", 1_000, "the next by key");
    pointer(dialog()!, "pointerdown", 300);
    pointer(dialog()!, "pointerup", 100);
    await eventually(() => shownName() === "c.png", 1_000, "the next by a swipe");
    // Escape closes it from the clip too.
    dom.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "ArrowLeft" }) as never);
    await eventually(() => shownName() === "b.mp4", 1_000, "back on the clip");
    dialog()!.querySelector("video")!.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as never);
    await eventually(() => dialog() === null || dialog()!.closest("[data-leaving]") !== null, 1_000, "closed");
  });

  test("two are an album of two with no count, three are one row, and four are all drawn", async () => {
    const two = await mount([picture("a.png"), clip("b.mp4")]);
    expect(tiles(two).length).toBe(2);
    expect(album(two)!.querySelector("[data-album-more]")).toBeNull();
    expect(album(two)!.className).toContain("grid-cols-2");
    unmount!();
    const three = await mount([picture("a.png"), picture("b.png"), picture("c.png")]);
    expect(album(three)!.className).toContain("grid-cols-3");
    unmount!();
    const four = await mount([picture("a.png"), picture("b.png"), picture("c.png"), picture("d.png")]);
    expect(tiles(four).length).toBe(4);
    expect(album(four)!.querySelector("[data-album-more]")).toBeNull();
    expect(album(four)!.className).toContain("grid-cols-2");
  });

  test("one video alone plays where it is, and one picture with a file is no album", async () => {
    const alone = await mount([clip("only.mp4")]);
    expect(album(alone)).toBeNull();
    expect(alone.querySelector("video")!.controls).toBe(true);
    unmount!();
    const withFile = await mount([picture("only.png"), paper]);
    expect(album(withFile)).toBeNull();
    expect(withFile.querySelector("img")!.className).toContain("max-h-48");
  });

  test("a tile the browser cannot draw leaves the album, which counts what is left", async () => {
    const host = await mount([picture("a.png"), picture("b.png"), clip("c.mp4"), picture("d.png"), picture("e.png")]);
    expect(album(host)!.querySelector("[data-album-more]")!.textContent).toBe("+1");
    const second = () => album(host)!.querySelector("img[alt='b.png']");
    await eventually(() => second() !== null, 1_000, "the second picture's turn");
    second()!.dispatchEvent(new dom.Event("error") as never);
    await eventually(() => album(host)!.dataset.album === "4", 1_000, "the picture out of the album");
    expect(tiles(host).map((tile) => tile.getAttribute("aria-label"))).toEqual(["a.png", "c.mp4", "d.png", "e.png"]);
    // It is still in the message, below the album.
    expect(album(host)!.textContent).not.toContain("b.png");
    expect(host.textContent).toContain("b.png");
    unmount!();
    // Down to one, there is no album: the one left is drawn as a picture alone is.
    const rest = await mount([picture("x.png"), picture("y.png")]);
    await eventually(() => album(rest)!.querySelectorAll("img").length === 2, 1_000, "both asked for");
    album(rest)!.querySelector("img[alt='x.png']")!.dispatchEvent(new dom.Event("error") as never);
    const left = () => rest.querySelector("img[alt='y.png']");
    await eventually(() => album(rest) === null && left() !== null, 1_000, "no album of one, and the turn of the one left");
    expect(left()!.className).toContain("max-h-48");
  });
});
