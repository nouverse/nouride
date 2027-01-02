/**
 * What a conversation shows of its files before anybody presses one, and what that costs: its pictures two on their way
 * at a time (`hooks/use-queued.ts`), asked for as they come near the view, each place held by a quiet shape until then;
 * a voice note's length in its turn among them; and nothing at all of a clip, or of a long sound, before it is played.
 *
 * Over HTTP/1.1 the files of a conversation held every connection the browser opens to the daemon, and a clip asked for
 * its first frame alone was read whole: seven megabytes, while a message just sent waited behind them.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { TurnAttachment } from "@nouride/wire";
import { borrowedGlobals, onClass } from "./borrowed-globals.ts";
import { dom, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const lent = borrowedGlobals();
let close: (() => void) | null = null;
afterEach(() => {
  close?.();
  close = null;
  lent.giveBack();
  Watch.all.length = 0;
});

/** The browser's own word on what is near the view, said by the test. */
class Watch {
  static all: Watch[] = [];
  place!: Element;
  constructor(readonly tell: (seen: { isIntersecting: boolean }[]) => void, readonly by: { root: Element | null; rootMargin: string }) {
    Watch.all.push(this);
  }
  observe(place: Element) {
    this.place = place;
  }
  disconnect() {
    Watch.all = Watch.all.filter((one) => one !== this);
  }
}

let drawn = 0;
/** A file no other test has asked for: what came once is remembered for as long as the page is open. */
const file = (name: string, mimeType: string, kind: string, bytes = 40_000): TurnAttachment => ({ name, mimeType, kind, bytes, direction: "out", url: `turns/turn_${drawn}/files/${name}` });
const picture = (name: string) => file(`${name}.png`, "image/png", "image");

/** A conversation's column with one list of files a message. */
async function conversation(...messages: TurnAttachment[][]) {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { AttachmentList } = await import("@/commons/components/chat/Attachments");
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  host.className = "flex-1 overflow-y-auto";
  dom.document.body.appendChild(host as never);
  const root = createRoot(host);
  const show = (...now: TurnAttachment[][]) =>
    flushSync(() => root.render(React.createElement(React.Fragment, null, ...now.map((files) => React.createElement(AttachmentList, { key: files[0]!.url!, sessionId: "ses_1", files })))));
  show(...messages);
  close = () => (root.unmount(), host.remove(), void (drawn += 1));
  const img = (name: string) => host.querySelector<HTMLImageElement>(`img[alt='${name}.png']`);
  return {
    host,
    show,
    img,
    /** Each picture's place, in the order of the conversation. */
    places: () => [...host.querySelectorAll<HTMLElement>("span[data-queued]")].map((place) => place.dataset.queued),
    /** What was asked of the daemon and has not come. */
    onTheirWay: () => [...host.querySelectorAll<HTMLImageElement>("[data-queued='asked'] img")].map((one) => one.alt.replace(".png", "")),
    say: (name: string, event: "load" | "error") => flushSync(() => void img(name)!.dispatchEvent(new dom.Event(event) as never)),
    /** What the browser says of each place, in the order of the conversation, drawn by the time it has said it. */
    isNear: Watch.all.map(({ tell }) => (isIntersecting: boolean) => flushSync(() => tell([{ isIntersecting }]))),
  };
}

describe("a conversation's pictures", () => {
  test("come two at a time: the next is asked for once one is there, cannot be had, or has left the page", async () => {
    const messages = ["a", "b", "c", "d", "e"].map((name) => [picture(name)]);
    const { onTheirWay, places, say, show, img } = await conversation(...messages);
    await eventually(() => onTheirWay().length > 0, 1_000, "the first two");
    expect([onTheirWay(), places()]).toEqual([["a", "b"], ["asked", "asked", "waits", "waits", "waits"]]);
    say("a", "load");
    await eventually(() => onTheirWay().includes("c"), 1_000, "the third, as the first is there");
    expect([onTheirWay(), places()]).toEqual([["b", "c"], ["there", "asked", "asked", "waits", "waits"]]);
    // One that cannot be drawn is a file's row from then on, with no place among the pictures.
    say("b", "error");
    await eventually(() => onTheirWay().includes("d"), 1_000, "the fourth, as the second cannot be had");
    expect([onTheirWay(), places()]).toEqual([["c", "d"], ["there", "asked", "asked", "waits"]]);
    show(...messages.filter((_, index) => index !== 2));
    await eventually(() => onTheirWay().includes("e"), 1_000, "the fifth, as the third is taken away");
    expect([onTheirWay(), img("a")!.isConnected]).toEqual([["d", "e"], true]);
  });

  test("another conversation opened in the middle of it begins with its own", async () => {
    const first = await conversation([picture("a")], [picture("b")], [picture("c")]);
    await eventually(() => first.onTheirWay().length === 2, 1_000, "the first two");
    close!();
    const next = await conversation([picture("x")], [picture("y")], [picture("z")]);
    await eventually(() => next.onTheirWay().length === 2, 1_000, "the next one's first two");
    expect(next.onTheirWay()).toEqual(["x", "y"]);
  });

  test("are asked for a screen before they are scrolled to, by the page's own scroller; one scrolled past before its turn is not", async () => {
    lent.borrow({ IntersectionObserver: Watch });
    const { host, onTheirWay, places, say, isNear } = await conversation([picture("a")], [picture("b")], [picture("c")], [picture("d")]);
    // A margin around the window does not reach into what scrolls inside it: nothing was there until it was in view.
    expect(Watch.all.map(({ by }) => [by.root === host, by.rootMargin])).toEqual(Array.from({ length: 4 }, () => [true, "800px 0px"]));
    const [a, b, c, d] = isNear;
    for (const tell of [a!, b!, c!]) tell(true);
    d!(false);
    await eventually(() => onTheirWay().length === 2, 1_000, "the two near the view");
    expect(onTheirWay()).toEqual(["a", "b"]);
    // Scrolled past: the third, which waits, leaves. The second is on its way and comes all the same, in the turn it has.
    d!(true);
    c!(false);
    b!(false);
    expect(onTheirWay()).toEqual(["a", "b"]);
    say("a", "load");
    await eventually(() => onTheirWay().includes("d"), 1_000, "the one scrolled to");
    expect([onTheirWay(), places()]).toEqual([["b", "d"], ["there", "asked", "waits", "asked"]]);
    c!(true);
    say("b", "load");
    await eventually(() => onTheirWay().includes("c"), 1_000, "the third, scrolled back to");
    expect(onTheirWay()).toEqual(["c", "d"]);
  });

  test("one that came is asked for with its page the next time, whoever waits: the browser has it", async () => {
    const kept = picture("kept");
    const first = await conversation([kept]);
    await eventually(() => first.onTheirWay().length === 1, 1_000, "its first time");
    first.say("kept", "load");
    close!();
    const again = await conversation([kept], [picture("a")], [picture("b")], [picture("c")]);
    // In the first draw, before any turn has begun.
    expect(again.onTheirWay()).toEqual(["kept"]);
    await eventually(() => again.onTheirWay().length > 1, 1_000, "the first two turns");
    // It holds nobody's turn, and gives none up.
    expect(again.onTheirWay()).toEqual(["kept", "a", "b"]);
    again.say("kept", "load");
    again.say("a", "load");
    await eventually(() => again.onTheirWay().includes("c"), 1_000, "the third");
    expect(again.onTheirWay()).toEqual(["b", "c"]);
  });

  /** Pictures alone, by their addresses, and how each stands. */
  async function alone(...sources: string[]) {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { flushSync } = await import("react-dom");
    const { QueuedPicture } = await import("@/commons/components/ui/QueuedPicture");
    const host = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.appendChild(host as never);
    const root = createRoot(host);
    close = () => (root.unmount(), host.remove());
    flushSync(() => root.render(React.createElement(React.Fragment, null, ...sources.map((src) => React.createElement(QueuedPicture, { key: src, src, alt: "", className: "", onError: () => {} })))));
    return {
      stages: () => [...host.querySelectorAll<HTMLElement>("[data-queued]")].map((place) => place.dataset.queued),
      say: (src: string, event: "load" | "error") => flushSync(() => void host.querySelector(`img[src='${src}']`)!.dispatchEvent(new dom.Event(event) as never)),
    };
  }

  test("the picture of a page, which no browser keeps, takes its turn each time", async () => {
    const seen: (string | undefined)[] = [];
    for (let time = 0; time < 2; time += 1) {
      const { stages, say } = await alone("page-of-nobody");
      seen.push(...stages());
      await eventually(() => stages()[0] === "asked", 1_000, "its turn");
      say("page-of-nobody", "load");
      seen.push(...stages());
      close!();
    }
    expect(seen).toEqual(["waits", "there", "waits", "there"]);
  });

  test("one that cannot be had gives up its turn where its place stays as well", async () => {
    const { stages, say } = await alone("one", "two", "three");
    await eventually(() => stages().join() === "asked,asked,waits", 1_000, "the first two");
    say("one", "error");
    await eventually(() => stages()[2] === "asked", 1_000, "the third");
  });

  test("each has its place from the first draw, held by a quiet shape of its size that goes as it comes", async () => {
    const { host, onTheirWay, say, img } = await conversation([picture("a")]);
    const shape = () => host.querySelector<HTMLElement>("[data-queued] > [aria-hidden='true']");
    // A tile as tall as a photograph is drawn: what stands below it does not move as it comes.
    expect([shape()!.className.split(" ").filter((one) => /^[hw]-/.test(one)), img("a")]).toEqual([["h-48", "w-64"], null]);
    await eventually(() => onTheirWay().length === 1, 1_000, "its turn");
    // Both in one cell, so that what has come of it is drawn over the shape and not beside it.
    expect([shape(), img("a")].map((one) => one!.className.includes("col-start-1 row-start-1"))).toEqual([true, true]);
    say("a", "load");
    expect([shape(), img("a")!.className.includes("max-h-48")]).toEqual([null, true]);
  });

  test("one the page has already is drawn with no shape before it", async () => {
    const kept = picture("kept");
    const first = await conversation([kept]);
    await eventually(() => first.onTheirWay().length === 1, 1_000, "its first time");
    first.say("kept", "load");
    close!();
    const giveBack = onClass(dom.HTMLImageElement.prototype, { get complete() { return true; }, get naturalWidth() { return 640; } });
    try {
      // No event has been heard of it: it was there as it was put in.
      expect((await conversation([kept])).places()).toEqual(["there"]);
    } finally {
      giveBack();
    }
  });
});

describe("a sound", () => {
  const sound = (host: HTMLElement) => host.querySelector("audio")!;

  test("that is short says how long it is, asked for in its turn among the pictures", async () => {
    const { host, onTheirWay, say } = await conversation([picture("a")], [picture("b")], [file("note.ogg", "audio/ogg", "voice", 90_000)], [picture("c")]);
    await eventually(() => onTheirWay().length === 2, 1_000, "the first two");
    expect(sound(host).preload).toBe("none");
    say("a", "load");
    await eventually(() => sound(host).preload === "metadata", 1_000, "the voice note's turn");
    expect(onTheirWay()).toEqual(["b"]);
    sound(host).dispatchEvent(new dom.Event("loadedmetadata") as never);
    await eventually(() => onTheirWay().includes("c"), 1_000, "the third picture, as its length is known");
    expect(sound(host).preload).toBe("metadata");
  });

  test("a browser that reads none of it and does not say so holds up nobody for longer than five seconds", async () => {
    const later = new Map<number, () => void>();
    const real = globalThis.setTimeout;
    lent.borrow({ setTimeout: ((run: () => void, ms?: number) => (ms === 5_000 ? (later.set(later.size + 1, run), later.size) : real(run, ms))) as typeof setTimeout });
    const { host, onTheirWay } = await conversation([file("note.ogg", "audio/ogg", "voice", 90_000)], [picture("a")], [picture("b")]);
    await eventually(() => onTheirWay().length === 1 && sound(host).preload === "metadata" && later.size === 1, 1_000, "the voice note and one picture");
    expect(onTheirWay()).toEqual(["a"]);
    later.get(1)!();
    await eventually(() => onTheirWay().length === 2, 1_000, "the next, five seconds later");
  });

  test("that is long, or of a length nobody knows, is not asked about, and takes nobody's turn", async () => {
    const { bytes, ...unknown } = file("old.mp3", "audio/mpeg", "audio");
    expect(bytes).toBeGreaterThan(0);
    const { host, onTheirWay } = await conversation([file("talk.mp3", "audio/mpeg", "audio", 6_000_000)], [unknown], [picture("a")], [picture("b")]);
    await eventually(() => onTheirWay().length === 2, 1_000, "both pictures");
    expect([...host.querySelectorAll("audio")].map((one) => [one.preload, one.controls])).toEqual([["none", true], ["none", true]]);
  });
});

describe("a clip", () => {
  const clip = (name: string) => file(`${name}.mp4`, "video/mp4", "video", 6_750_000);

  test("is not fetched before it is played: one alone keeps a clip's place, one of an album says its name", async () => {
    const { host } = await conversation([clip("alone")], [picture("a"), clip("among")]);
    const players = [...host.querySelectorAll("video")];
    expect(players.map((one) => [one.preload, one.controls, one.hasAttribute("autoplay")])).toEqual([["none", true, false]]);
    // Nothing says how wide and high it is before then.
    expect(players[0]!.className).toContain("aspect-[auto_16/9]");
    const tile = host.querySelector("[data-album] button[aria-label='among.mp4']")!;
    expect([tile.textContent, tile.querySelector("[data-album-video]") !== null]).toEqual(["among.mp4", true]);
  });

  test("the gallery plays it, and says so of one this browser cannot play, with the way to keep it", async () => {
    const { host } = await conversation([picture("a"), clip("among")]);
    const gallery = () => dom.document.querySelector('[role="dialog"]') as unknown as HTMLElement | null;
    const press = (label: string) => gallery()!.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click();
    host.querySelector<HTMLElement>("button[aria-label='among.mp4']")!.click();
    await eventually(() => gallery()?.querySelector("video") != null, 1_000, "the clip in the gallery");
    expect(gallery()!.querySelector("[role='status']")).toBeNull();
    gallery()!.querySelector("video")!.dispatchEvent(new dom.Event("error") as never);
    const says = "This browser cannot play it. Save it to watch it with something that does.";
    await eventually(() => gallery()!.querySelector("[role='status']")?.textContent === says, 1_000, "what it says instead");
    expect([gallery()!.querySelector("video"), gallery()!.querySelector("a[download='among.mp4']")?.textContent?.trim()]).toEqual([null, "save"]);
    // Of that clip alone: the picture beside it is a picture, and back at the clip it is still said.
    press("The picture before");
    await eventually(() => gallery()!.querySelector("img[alt='a.png']") !== null, 1_000, "the picture before it");
    expect(gallery()!.querySelector("[role='status']")).toBeNull();
    press("The next picture");
    await eventually(() => gallery()!.querySelector("[role='status']") !== null, 1_000, "the clip again");
  });
});
