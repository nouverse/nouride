/**
 * What a browser keeps of the chats (`commons/lib/device-store.ts`): whose it is, when it is thrown away, and how little a
 * browser that refuses it costs. Several pages of one browser are several copies of the module over one storage, as tabs
 * are: what one of them does, the others find.
 */

import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { join } from "node:path";
import { fakeIndexedDb, type FakeIndexedDb } from "./fake-indexed-db.ts";
import { borrowedGlobals } from "./borrowed-globals.ts";

type Store = typeof import("@/commons/lib/device-store");

const SOURCE = join(import.meta.dir, "..", "src", "commons", "lib", "device-store.ts");
const lent = borrowedGlobals();
let browser: FakeIndexedDb;
let opened = 0;
/** One more tab of this browser: a page of its own, with nothing of another's memory. */
const tab = async (): Promise<Store> => (await import(`${SOURCE}?tab=${(opened += 1)}`)) as Store;

beforeEach(() => {
  browser = fakeIndexedDb();
  lent.borrow({ indexedDB: browser.indexedDB });
});
afterEach(() => {
  setSystemTime();
  lent.giveBack();
});

const part = (data: unknown, at = Date.now()) => ({ data, at });
const said = (text: string, at?: number) => ({ transcript: part({ text }, at) });
const all = (id: string) => ({ frame: true, chats: [id] });
/** A page signed in as this account, which has read a conversation of theirs. */
async function signedIn(account: string, id: string, text: string): Promise<Store> {
  const store = await tab();
  await store.takeStore(account, Date.now());
  await store.keepFrame({ chats: part({ of: account }) });
  await store.keepChat(id, said(text));
  return store;
}
const later = (ms: number) => setSystemTime(Date.now() + ms);

test("what was read is there at the next opening: what is around the chats, and the conversation asked for", async () => {
  await signedIn("mira", "session a", "hello from Nova");
  const held = await (await tab()).takeStore("mira", Date.now(), all("session a"));
  expect(held?.frame?.chats?.data).toEqual({ of: "mira" });
  expect(held?.chats["session a"]?.transcript?.data).toEqual({ text: "hello from Nova" });
});

test("a conversation it has nothing of is left out of the answer, and what was not asked for too", async () => {
  await signedIn("mira", "session a", "hello");
  const store = await tab();
  expect(await store.takeStore("mira", Date.now(), { frame: false, chats: ["session b"] })).toEqual({ chats: {} });
  expect(await store.readStore({ frame: false, chats: ["session a", "session b"] })).toEqual({ chats: { "session a": { transcript: part({ text: "hello" }, expect.any(Number) as unknown as number) } } });
});

test("another account finds nothing of the last one's, and nothing of it is left in the browser", async () => {
  await signedIn("mira", "session a", "a secret of Mira's");
  const held = await (await tab()).takeStore("rina", Date.now(), all("session a"));
  expect(held).toEqual({ chats: {} });
  expect(browser.found()).not.toContain("secret");
});

test.each([
  // Told, and not done in the store yet: from that moment on.
  ["somebody signed out", (store: Store): void => void store.emptyStore()],
  ["another account is signed in", (store: Store): void => void store.takeStore("rina", Date.now())],
  // Which the store alone knows.
  ["another Nouride has answered", (store: Store): Promise<void> => store.keepOf({ install: "i2" })],
] as const)("what was being read as %s is given to nobody, though it was read before", async (_, happens) => {
  const store = await signedIn("mira", "session a", "a secret of Mira's");
  await store.keepOf({ install: "i1" });
  let handOver = () => {};
  browser.handsOver = new Promise<void>((resolve) => (handOver = resolve));
  const reading = store.readStore(all("session a"));
  // Read, and not with its page yet.
  await browser.quiet();
  await happens(store);
  handOver();
  expect(await reading).toBeNull();
});

// Who is signed in is asked again and again, and the store taken with each answer: the last taking may still be under way.
test.each([
  ["another account is signed in", (store: Store) => store.takeStore("rina", Date.now(), all("session a")), { chats: {} }],
  [
    "somebody signed out, and an answer from before names them still",
    (store: Store) => {
      const before = Date.now() - 1;
      void store.emptyStore();
      return store.takeStore("mira", before, all("session a"));
    },
    null,
  ],
] as const)("what is being taken as %s is given to nobody, nor what was being read beside it", async (_, happens, theirs) => {
  const store = await signedIn("mira", "session a", "a secret of Mira's");
  const taking = store.takeStore("mira", Date.now(), all("session a"));
  const reading = store.readStore(all("session a"));
  const next = happens(store);
  expect([await taking, await reading, await next]).toEqual([null, null, theirs]);
  expect(browser.found()).not.toContain("secret");
});

test("thrown away by the browser under an open tab and another account's since, it takes nothing of that tab's", async () => {
  const store = await signedIn("mira", "session a", "a secret of Mira's");
  browser.throwsAway();
  await signedIn("rina", "session b", "hello from Nova");
  await store.keepChat("session a", said("a secret of Mira's"));
  expect(await store.readStore(all("session b"))).toBeNull();
  expect(browser.found()).toContain("hello from Nova");
  expect(browser.found()).not.toContain("secret");
});

test("what is read while the browser still makes the store, as at a first opening, is kept once it is made", async () => {
  const store = await tab();
  // None of it is waited for, as the page waits for none of it.
  const taken = store.takeStore("mira", Date.now());
  const kept = [store.keepFrame({ chats: part({ of: "mira" }) }), store.keepChat("session a", said("the first words read")), store.keepOf({ install: "i1" })];
  expect(browser.found()).toBe("[]");
  await Promise.all([taken, ...kept]);
  const held = await (await tab()).takeStore("mira", Date.now(), all("session a"));
  expect([held?.frame?.chats?.data, held?.chats["session a"]?.transcript?.data]).toEqual([{ of: "mira" }, { text: "the first words read" }]);
  // And which Nouride it is of: another one at this address still empties it.
  const later = await tab();
  await later.takeStore("mira", Date.now());
  await later.keepOf({ install: "i2" });
  expect(browser.found()).not.toContain("the first words read");
});

test("read while the store is still being made, and another account is found signed in meanwhile: kept for neither, and what that one reads is", async () => {
  const store = await tab();
  const taken = store.takeStore("mira", Date.now());
  const kept = store.keepChat("session a", said("a secret of Mira's"));
  const theirs = store.takeStore("rina", Date.now());
  await Promise.all([taken, kept, theirs, store.keepChat("session b", said("read by Rina"))]);
  expect([browser.found().includes("secret"), browser.found().includes("read by Rina")]).toEqual([false, true]);
});

test.each([
  ["the person signs out", (store: Store) => store.emptyStore()],
  ["the page is done with it", async (store: Store) => store.letGoOfStore()],
])("nothing read before or after is kept when %s while the store is still being made", async (_, leave) => {
  const store = await tab();
  const taken = store.takeStore("mira", Date.now());
  const before = store.keepChat("session a", said("a secret of Mira's"));
  const left = leave(store);
  await Promise.all([taken, before, left, store.keepChat("session b", said("another secret"))]);
  await store.keepChat("session c", said("a third secret"));
  expect(browser.found()).not.toContain("secret");
});

test("signed out, nothing is left, and a tab that had not heard writes nothing more", async () => {
  const first = await signedIn("mira", "session a", "a secret of Mira's");
  const second = await tab();
  await second.takeStore("mira", Date.now());
  // What the first tab asked for before is answered after the second signed out.
  await second.emptyStore();
  expect(browser.found()).not.toContain("secret");
  await first.keepChat("session a", said("another secret"));
  await first.keepFrame({ chats: part("another secret") });
  expect(browser.found()).not.toContain("secret");
  expect(await first.readStore(all("session a"))).toBeNull();
});

test("a page that is done with the store writes nothing more to it, though it is the same account's still", async () => {
  const store = await signedIn("mira", "session a", "hello from Nova");
  store.letGoOfStore();
  await store.keepChat("session b", said("read since"));
  expect([browser.found().includes("hello from Nova"), browser.found().includes("read since")]).toEqual([true, false]);
});

test("who an answer names says nothing once somebody signed out after it was asked for", async () => {
  const store = await signedIn("mira", "session a", "hello");
  const askedAt = Date.now();
  later(10);
  await (await tab()).emptyStore();
  later(10);
  expect(await store.takeStore("mira", askedAt)).toBeNull();
  await store.keepChat("session a", said("read after the sign-out"));
  expect(browser.found()).not.toContain("read after");
  // Asked since, the same account is signed in again and the store is theirs, empty.
  expect(await store.takeStore("mira", Date.now(), all("session a"))).toEqual({ chats: {} });
});

test("a sign-out said to be still to come, by a clock since set back, does not keep the store closed for good", async () => {
  setSystemTime(new Date("2031-01-01T00:00:00Z"));
  await (await tab()).emptyStore();
  setSystemTime(new Date("2027-01-02T00:00:00Z"));
  const store = await tab();
  expect(await store.takeStore("mira", Date.now())).toBeNull();
  later(1_000);
  expect(await store.takeStore("mira", Date.now())).toEqual({ chats: {} });
});

test("the conversations opened last are kept, and no more than that: one opened again is not the oldest", async () => {
  const store = await tab();
  await store.takeStore("mira", Date.now());
  for (let n = 0; n < store.CHATS_KEPT; n += 1) {
    later(1);
    await store.keepChat(`session ${n}`, said(`words ${n}`));
  }
  later(1);
  await store.keepChat("session 0", said("read again"));
  later(1);
  await store.keepChat("session new", said("new"));
  const ids = browser.rows("chats").map((row) => row.id);
  expect(ids).toHaveLength(store.CHATS_KEPT);
  expect(ids).toContain("session 0");
  expect(ids).toContain("session new");
  expect(ids).not.toContain("session 1");
});

test("the later of two readings stays, whichever tab writes last, and what was not read this time stays too", async () => {
  const store = await signedIn("mira", "session a", "older");
  const now = Date.now();
  await store.keepChat("session a", { transcript: part({ text: "newest" }, now + 20), notes: part("the plan", now + 20) });
  await store.keepChat("session a", said("a slow tab's", now + 10));
  const held = await store.readStore({ frame: false, chats: ["session a"] });
  expect(held?.chats["session a"]).toEqual({ transcript: part({ text: "newest" }, now + 20), notes: part("the plan", now + 20) });
});

test("nothing is drawn of a store no session can still be open for", async () => {
  const { KEPT_MS } = await signedIn("mira", "session a", "a secret of Mira's");
  later(KEPT_MS + 1_000);
  expect(await (await tab()).takeStore("mira", Date.now(), all("session a"))).toEqual({ chats: {} });
  expect(browser.found()).not.toContain("secret");
});

test.each(["install", "epoch"] as const)("another Nouride at the same address, or this one put back to an older state, starts from nothing: another %s", async (which) => {
  const store = await signedIn("mira", "session a", "said at the first one");
  await store.keepOf({ install: "i1" });
  await store.keepOf({ epoch: "e1" });
  await store.keepOf({ install: "i1" });
  expect(browser.found()).toContain("said at the first one");
  await store.keepOf(which === "install" ? { install: "i2" } : { epoch: "e2" });
  expect(browser.found()).not.toContain("said at the first one");
  // The other of the two is known still, so that it is told from a third.
  expect(browser.rows("page")).toEqual([expect.objectContaining(which === "install" ? { account: "mira", install: "i2", epoch: "e1" } : { account: "mira", install: "i1", epoch: "e2" })]);
  // And this page goes on keeping, for the one it now reads.
  await store.keepChat("session b", said("said at the second"));
  expect((await (await tab()).takeStore("mira", Date.now(), all("session b")))?.chats["session b"]?.transcript?.data).toEqual({ text: "said at the second" });
});

test("a conversation dropped is gone, and the others stay", async () => {
  const store = await signedIn("mira", "session a", "hello");
  await store.keepChat("session b", said("kept"));
  await store.dropChat("session a");
  expect(browser.rows("chats").map((row) => row.id)).toEqual(["session b"]);
});

/** The storage as a page of another shape left it, with something in it. */
async function keptAt(shape: number): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve) => {
    const request = browser.indexedDB.open("nouride", shape);
    request.onupgradeneeded = () => void request.result.createObjectStore("chats", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
  });
  const transaction = db.transaction(["chats"], "readwrite");
  transaction.objectStore("chats").put({ id: "session a", of: "another shape" });
  await new Promise<void>((resolve) => (transaction.oncomplete = () => resolve()));
  db.onversionchange = () => db.close();
}

test("what a newer dashboard kept is deleted by this one, which then keeps its own", async () => {
  await keptAt(99);
  const store = await tab();
  expect(await store.takeStore("mira", Date.now(), all("session a"))).toEqual({ chats: {} });
  expect(browser.found()).not.toContain("another shape");
  await store.keepChat("session a", said("hello"));
  expect(browser.found()).toContain("hello");
});

test("a tab lets go at once when another brings a newer shape, and keeps nothing more", async () => {
  const store = await signedIn("mira", "session a", "hello");
  await keptAt(2);
  await store.keepChat("session b", said("too late"));
  expect(browser.found()).not.toContain("too late");
});

test.each([["throws"], ["fails"]] as const)("a browser that will not open it (it %s) keeps nothing, and nothing breaks", async (how) => {
  browser.refuses.open = how;
  const store = await tab();
  expect(await store.takeStore("mira", Date.now(), all("session a"))).toBeNull();
  await store.keepChat("session a", said("hello"));
  await store.keepFrame({});
  expect(await store.readStore(all("session a"))).toBeNull();
  await store.emptyStore();
});

test("a browser out of room keeps what it had, whole, and the next write that fits is kept", async () => {
  const store = await signedIn("mira", "session a", "hello");
  browser.refuses.write = true;
  await store.keepChat("session a", said("too much"));
  expect(browser.found()).toContain("hello");
  expect(browser.found()).not.toContain("too much");
  browser.refuses.write = false;
  later(5);
  await store.keepChat("session a", said("fits"));
  expect(browser.found()).toContain("fits");
});

test("signed out with no room left in the browser, nothing is left all the same, in any tab", async () => {
  const store = await signedIn("mira", "session a", "hello");
  const other = await tab();
  later(1);
  await other.takeStore("mira", Date.now());
  browser.refuses.write = true;
  await store.emptyStore();
  expect(browser.found()).not.toContain("hello");
  browser.refuses.write = false;
  await other.keepChat("session b", said("read before"));
  expect(browser.found()).not.toContain("read before");
  later(5);
  expect(await store.takeStore("rina", Date.now(), all("session a"))).toEqual({ chats: {} });
});

test("a connection the browser ended while the page was away is opened again at its next use, which loses nothing", async () => {
  const store = await signedIn("mira", "session a", "hello");
  browser.cut();
  await store.keepChat("session b", said("written after"));
  expect(browser.found()).toContain("written after");
  browser.cut();
  expect(Object.keys((await store.readStore({ frame: false, chats: ["session a", "session b"] }))?.chats ?? {})).toEqual(["session a", "session b"]);
});
