/**
 * The pictures of a page take turns (`lib/picture-queue.ts`): two on their way at a time, the one nearest to the middle
 * of the window next, whoever asked first. A turn is given up once, by what came, what cannot be had and what nobody
 * looks for any more alike.
 *
 * A browser has six connections to one host over HTTP/1.1. A conversation's pictures held them all, and a message just
 * sent stood behind photographs further up that nobody had scrolled to.
 */

import { beforeEach, expect, jest, test } from "bun:test";
import { inQueue } from "@/commons/lib/picture-queue";
import { useBorrowedGlobals } from "./borrowed-globals.ts";
import { eventually } from "./wait.ts";

const borrow = useBorrowedGlobals();
beforeEach(() => borrow({ window: { innerHeight: 900 } }));

/** What has begun, in order, and a picture 100 px high whose middle stands `from` the top of the window. */
function aPage() {
  const begun: string[] = [];
  const places = new Map<string, number>();
  const at = (name: string) => ({ getBoundingClientRect: () => ({ top: places.get(name)! - 50, bottom: places.get(name)! + 50 }) }) as unknown as Element;
  return {
    begun,
    move: (name: string, to: number) => void places.set(name, to),
    picture: (name: string, from: number) => {
      places.set(name, from);
      return inQueue(at(name), () => void begun.push(name));
    },
  };
}

test("two at a time, the nearest to the middle of the window first, whichever was drawn first", async () => {
  const { begun, picture } = aPage();
  const far = picture("far above", -700);
  const top = picture("at the top", 60);
  const middle = picture("in the middle", 470);
  const below = picture("just below", 980);
  // None begins as it is drawn: the first drawn is a conversation's oldest.
  expect(begun).toEqual([]);
  await eventually(() => begun.length > 0, 1_000, "the first turns");
  expect(begun).toEqual(["in the middle", "at the top"]);
  middle();
  expect(begun).toEqual(["in the middle", "at the top", "just below"]);
  top();
  below();
  expect(begun).toEqual(["in the middle", "at the top", "just below", "far above"]);
  far();
});

test("how near one is, is asked at its turn: what was scrolled to meanwhile is next", async () => {
  const { begun, move, picture } = aPage();
  const ends = [picture("a", 450), picture("b", 460), picture("c", 900), picture("d", 1_800)];
  await eventually(() => begun.length === 2, 1_000, "the first turns");
  move("c", -900);
  move("d", 300);
  ends[0]!();
  expect(begun).toEqual(["a", "b", "d"]);
  for (const end of ends) end();
});

test("a turn is given up once: said twice, it lets one more begin, not two", async () => {
  const { begun, picture } = aPage();
  const ends = ["a", "b", "c", "d", "e"].map((name, index) => picture(name, 450 + index));
  await eventually(() => begun.length === 2, 1_000, "the first turns");
  // It came, and then its place was taken away.
  ends[0]!();
  ends[0]!();
  expect(begun).toEqual(["a", "b", "c"]);
  for (const end of ends) end();
});

test("one that has not come in twenty seconds gives its turn away, and no second one before it is there", () => {
  jest.useFakeTimers();
  try {
    const { begun, picture } = aPage();
    const ends = ["a", "b", "c", "d", "e"].map((name, index) => picture(name, 450 + index));
    jest.advanceTimersByTime(19_999);
    expect(begun).toEqual(["a", "b"]);
    jest.advanceTimersByTime(60_000);
    expect(begun).toEqual(["a", "b", "c"]);
    // What does come goes on giving its turn to the next.
    ends[2]!();
    expect(begun).toEqual(["a", "b", "c", "d"]);
    // The first came after all: it has no turn to give, and the second, which waited for that, is the late one now.
    ends[0]!();
    expect(begun).toEqual(["a", "b", "c", "d"]);
    jest.advanceTimersByTime(1_000);
    expect(begun).toEqual(["a", "b", "c", "d", "e"]);
    for (const end of ends) end();
    // Every turn is back: the next page has its two.
    const next = aPage();
    const more = ["one", "two", "three"].map((name, index) => next.picture(name, 450 + index));
    jest.advanceTimersByTime(1);
    expect(next.begun).toEqual(["one", "two"]);
    for (const end of more) end();
  } finally {
    jest.useRealTimers();
  }
});

test("one that leaves before its turn never begins, and takes nobody's turn with it", async () => {
  const { begun, picture } = aPage();
  const ends = ["a", "b", "c", "d"].map((name, index) => picture(name, 450 + index));
  await eventually(() => begun.length === 2, 1_000, "the first turns");
  ends[2]!();
  expect(begun).toEqual(["a", "b"]);
  ends[1]!();
  expect(begun).toEqual(["a", "b", "d"]);
  // Left at once, before any had begun: the next page's own two begin.
  for (const end of ends) end();
  const next = aPage();
  next.picture("gone", 450)();
  const kept = [next.picture("one", 500), next.picture("two", 510)];
  await eventually(() => next.begun.length === 2, 1_000, "the next page's");
  expect(next.begun).toEqual(["one", "two"]);
  for (const end of kept) end();
});
