/**
 * The credentials a person sent, held under handles: for their own conversation, an hour from when they were last
 * sent, the same handle for the same value, and never more of them than the ceiling.
 */

import { describe, expect, test } from "bun:test";
import { handlesIn, TransientSecrets } from "../src/transient.ts";

const HOUR = 60 * 60_000;

describe("TransientSecrets", () => {
  test("a handle is a shell variable, and holds its value for its own conversation only", () => {
    const held = new TransientSecrets();
    const handle = held.hold("s3cr3t-Value-1", { scope: "chat-a", label: "a password or key", from: "u1" });
    expect(handle).toMatch(/^\$TMP_SECRET_[0-9A-F]{12}$/);
    expect(held.get(handle, "chat-a")).toMatchObject({ value: "s3cr3t-Value-1", label: "a password or key", from: "u1", name: handle.slice(1) });
    expect(held.get(handle.slice(1), "chat-a")?.value).toBe("s3cr3t-Value-1");
    expect(held.get(handle, "chat-b")).toBeUndefined();
    expect(held.valuesFor("chat-a")).toEqual({ [handle.slice(1)]: "s3cr3t-Value-1" });
    expect(held.valuesFor("chat-b")).toEqual({});
  });

  test("the same value sent again in the same conversation is the same handle, and its hour starts over", () => {
    let now = 0;
    const held = new TransientSecrets({ now: () => now });
    const first = held.hold("s3cr3t-Value-1", { scope: "chat-a", label: "x", from: "u1" });
    now = HOUR - 1;
    expect(held.hold("s3cr3t-Value-1", { scope: "chat-a", label: "x", from: "u1" })).toBe(first);
    // Another conversation's copy is its own.
    expect(held.hold("s3cr3t-Value-1", { scope: "chat-b", label: "x", from: "u1" })).not.toBe(first);
    now = HOUR + 10;
    expect(held.get(first, "chat-a")?.value).toBe("s3cr3t-Value-1");
    now = 2 * HOUR;
    expect(held.get(first, "chat-a")).toBeUndefined();
  });

  test("gone an hour after it was sent, and gone when let go", () => {
    let now = 0;
    const held = new TransientSecrets({ now: () => now });
    const handle = held.hold("s3cr3t-Value-1", { scope: "chat-a", label: "x", from: "u1" });
    now = HOUR - 1;
    expect(held.values()).toEqual({ [handle.slice(1)]: "s3cr3t-Value-1" });
    now = HOUR;
    expect(held.values()).toEqual({});

    const again = held.hold("s3cr3t-Value-2", { scope: "chat-a", label: "x", from: "u1" });
    held.release(again);
    expect(held.get(again, "chat-a")).toBeUndefined();
  });

  test("never more than its ceiling — the oldest go first", () => {
    const held = new TransientSecrets({ max: 3 });
    const handles = ["v-0000001", "v-0000002", "v-0000003", "v-0000004"].map((value) => held.hold(value, { scope: "s", label: "x", from: "u" }));
    expect(Object.keys(held.values())).toEqual(handles.slice(1).map((handle) => handle.slice(1)));
  });

  test("past its ceiling the conversation that holds the most gives up its oldest: nobody's flood takes another's away", () => {
    const held = new TransientSecrets({ max: 5 });
    const hold = (scope: string, value: string) => held.hold(value, { scope, label: "x", from: "u" });
    const mine = hold("chat-a", "mine-0001");
    const theirs = Array.from({ length: 9 }, (_, n) => hold("chat-b", `theirs-${n}`));
    expect(held.get(mine, "chat-a")?.value).toBe("mine-0001");
    expect(Object.keys(held.valuesFor("chat-b"))).toEqual(theirs.slice(-4).map((handle) => handle.slice(1)));
    // One more in the smaller conversation is held beside it, and it is the larger that makes room.
    hold("chat-a", "mine-0002");
    expect(Object.values(held.valuesFor("chat-a"))).toEqual(["mine-0001", "mine-0002"]);
    expect(Object.values(held.valuesFor("chat-b"))).toEqual(["theirs-6", "theirs-7", "theirs-8"]);
  });

  test("a long value takes the room of several, and the conversation that takes the most of it makes room", () => {
    const held = new TransientSecrets({ max: 7 });
    const hold = (scope: string, value: string) => held.hold(value, { scope, label: "x", from: "u" });
    for (const n of [1, 2, 3]) hold("chat-a", `short-000${n}`);
    hold("chat-b", "k".repeat(2 * 64));
    hold("chat-b", "K".repeat(2 * 64));
    expect(Object.keys(held.values())).toHaveLength(5);
    hold("chat-c", "one-more-01");
    expect(Object.values(held.values()).map((value) => value.slice(0, 7))).toEqual(["short-0", "short-0", "short-0", "KKKKKKK", "one-mor"]);
    // What it gave up is room it has again: the next to make some is the one that takes more now.
    hold("chat-c", "one-more-02");
    hold("chat-c", "one-more-03");
    expect(Object.values(held.valuesFor("chat-b"))).toEqual(["K".repeat(2 * 64)]);
    expect(Object.values(held.valuesFor("chat-a"))).toEqual(["short-0002", "short-0003"]);
  });

  test("room is made for more than the next one: what they are masked by is made anew whenever one goes", () => {
    const held = new TransientSecrets({ max: 80 });
    for (let n = 0; n <= 80; n += 1) held.hold(`value-${n}`, { scope: "s", label: "x", from: "u" });
    expect(Object.values(held.values())).toEqual(Array.from({ length: 70 }, (_, n) => `value-${n + 11}`));
  });

  test("where each conversation holds one, the one held longest goes, and what was sent last is held", () => {
    const held = new TransientSecrets({ max: 3 });
    const hold = (n: number) => held.hold(`value-000${n}`, { scope: `chat-${n}`, label: "x", from: "u" });
    const handles = [1, 2, 3].map(hold);
    // Sent again, the first is the newest.
    expect(hold(1)).toBe(handles[0]!);
    hold(4);
    expect(Object.values(held.values())).toEqual(["value-0003", "value-0001", "value-0004"]);
  });

  test("a value let go is sent anew under a handle of its own", () => {
    const held = new TransientSecrets();
    const meta = { scope: "chat-a", label: "x", from: "u" };
    const first = held.hold("s3cr3t-Value-1", meta);
    held.release(first);
    const again = held.hold("s3cr3t-Value-1", meta);
    expect(again).not.toBe(first);
    expect(held.valuesFor("chat-a")).toEqual({ [again.slice(1)]: "s3cr3t-Value-1" });
  });

  test("tens of thousands are held one after another without a wait", () => {
    const held = new TransientSecrets({ max: 60_000 });
    const began = performance.now();
    for (let n = 0; n < 60_000; n += 1) held.hold(`Hunter${n}!x`, { scope: `chat-${n % 3}`, label: "x", from: "u" });
    expect(performance.now() - began).toBeLessThan(2_000);
    expect(Object.keys(held.values())).toHaveLength(60_000);
  });
});

describe("handlesIn", () => {
  test("each handle a command names, once — and nothing that only starts like one", () => {
    expect(handlesIn('curl -H "Authorization: Bearer $TMP_SECRET_0A1B2C3D4E5F" https://x && echo $TMP_SECRET_0A1B2C3D4E5F $TMP_SECRET_FFFFFFFFFFFF')).toEqual([
      "$TMP_SECRET_0A1B2C3D4E5F",
      "$TMP_SECRET_FFFFFFFFFFFF",
    ]);
    expect(handlesIn("$TMP_SECRET_0A1B2C3D4E5FG $TMP_SECRET_0A1B $TMP_SECRET_0a1b2c3d4e5f")).toEqual([]);
  });
});

describe("the ceiling, against a printed credential file", () => {
  test("hundreds held — a few long .env files across a few chats — push out nothing a chat still uses", () => {
    const held = new TransientSecrets();
    const first = held.hold("sent-in-chat-Value", { scope: "chat-a", label: "a password or key", from: "u1" });
    for (let i = 0; i < 400; i += 1) held.hold(`VAR_${i}-value-x9Q`, { scope: `chat-${i % 4}`, label: `VAR_${i} in .env`, from: "u1" });
    expect(held.get(first, "chat-a")?.value).toBe("sent-in-chat-Value");
  });
});
