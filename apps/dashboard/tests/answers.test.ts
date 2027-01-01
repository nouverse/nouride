/**
 * The answers a page holds and those on their way with another request (`commons/lib/answers.ts`): whose they are, and for
 * how long. What is read late, or after something was changed, is asked for again.
 */

import { afterEach, expect, setSystemTime, test } from "bun:test";
import { post, request } from "@/commons/lib/api.client";
import { askedSince, bringAnswer, followAnswers, forgetAnswers, heldAnswer, holdAnswer, leaveAnswers, takeAnswer } from "@/commons/lib/answers";

afterEach(() => {
  setSystemTime();
  forgetAnswers();
});

const brought = (data: unknown) => ({ status: 200, data });

test("an answer on its way is the first reader's: whoever asks again asks the daemon", async () => {
  bringAnswer("/a", Promise.resolve(brought("one")), 10);
  expect(askedSince("/a")).toBe(10);
  expect(askedSince("/b")).toBeUndefined();
  expect(await takeAnswer("/a")).toEqual(brought("one"));
  expect(askedSince("/a")).toBeUndefined();
  expect(takeAnswer("/a")).toBeUndefined();
});

test("one that came and was not read in five seconds is old: read then, it is asked for again", async () => {
  const came = Date.now();
  setSystemTime(came);
  bringAnswer("/a", Promise.resolve(brought("one")), came);
  bringAnswer("/b", Promise.resolve(brought("two")), came);
  // However long the link takes, one still on its way is waited for.
  bringAnswer("/slow", new Promise(() => {}), came);
  await Promise.resolve();
  setSystemTime(came + 4_000);
  expect(await takeAnswer("/a")).toEqual(brought("one"));
  setSystemTime(came + 6_000);
  expect(askedSince("/b")).toBeUndefined();
  expect(takeAnswer("/b")).toBeUndefined();
  expect(takeAnswer("/slow")).toBeDefined();
});

test("one that fails and is never read is no error of the page's", async () => {
  const unhandled: unknown[] = [];
  const listen = (reason: unknown) => void unhandled.push(reason);
  process.on("unhandledRejection", listen);
  bringAnswer("/a", Promise.reject(new Error("no connection")), 0);
  // The end of this go of the event loop, where one nobody handled is told.
  await new Promise((resolve) => setImmediate(resolve));
  process.off("unhandledRejection", listen);
  expect(unhandled).toEqual([]);
  expect(takeAnswer("/a")).rejects.toThrow("no connection");
});

test("something is changed here: what was asked before that is not what is read after it", async () => {
  const near = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (path: string, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${path}`);
    return new Response(JSON.stringify("after"), { headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  try {
    bringAnswer("/a", Promise.resolve(brought("before")), 0);
    bringAnswer("/b", Promise.resolve(brought("before")), 0);
    expect(await request<string>("/a")).toBe("before");
    await post("/c", {});
    expect(await request<string>("/b")).toBe("after");
  } finally {
    globalThis.fetch = near;
  }
  expect(asked).toEqual(["POST /c", "GET /b"]);
});

test("an answer is held with its mark where an opening may ask for it again, and no other is", () => {
  followAnswers(["/a"]);
  holdAnswer("/a", "one", "m1");
  holdAnswer("/of-a-page", "two", "m2");
  expect(heldAnswer("/a")).toEqual({ data: "one", mark: "m1" });
  expect(heldAnswer("/of-a-page")).toBeUndefined();
  // A newer one with no mark is not the one that had it.
  holdAnswer("/a", "three", null);
  expect(heldAnswer("/a")).toBeUndefined();
});

test("nothing is held of a conversation the page lets go of, nor of a person who is not signed in any more", () => {
  followAnswers(["/a", "/b"]);
  holdAnswer("/a", "one", "m1");
  holdAnswer("/b", "two", "m2");
  leaveAnswers(["/a"]);
  holdAnswer("/a", "again", "m3");
  expect(heldAnswer("/a")).toBeUndefined();
  bringAnswer("/b", Promise.resolve(brought("theirs")), 0);
  forgetAnswers();
  expect(heldAnswer("/b")).toBeUndefined();
  expect(takeAnswer("/b")).toBeUndefined();
});
