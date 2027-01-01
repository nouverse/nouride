/**
 * An answer that goes on (`web/mcp/stream.ts`): how a message is written, and that it ends once, whichever side ends it.
 * Nothing of it is held for a reader that takes nothing, and nothing of a stream that ended goes on (`listening.ts`).
 */

import { afterEach, expect, spyOn, test } from "bun:test";
import type { McpSurface } from "@/modules/mcp-server/surface.ts";
import type { McpToken } from "@/modules/mcp-server/tokens.store.ts";
import { Clients, newSession } from "@/modules/web/mcp/clients.ts";
import { heardWhileItRuns, listening } from "@/modules/web/mcp/listening.ts";
import { MessageStream } from "@/modules/web/mcp/stream.ts";

/** The timers begun and not cleared since the test asked. */
function timers() {
  const going = new Set<unknown>();
  const { setInterval: begin, clearInterval: clear } = globalThis;
  const spies = [
    spyOn(globalThis, "setInterval").mockImplementation(((...args: Parameters<typeof setInterval>) => {
      const timer = begin(...args);
      going.add(timer);
      return timer;
    }) as typeof setInterval),
    spyOn(globalThis, "clearInterval").mockImplementation(((timer: Parameters<typeof clearInterval>[0]) => (going.delete(timer), clear(timer))) as typeof clearInterval),
  ];
  undo.push(() => spies.forEach((spy) => spy.mockRestore()));
  return going;
}
const undo: (() => void)[] = [];
afterEach(() => {
  for (const one of undo.splice(0)) one();
});

/** One, with what says that its reader's request is over, and how often it said that it ended. */
function stream(gone = new AbortController()) {
  const said = { ended: 0 };
  return { said, gone, to: new MessageStream(gone.signal, () => (said.ended += 1)) };
}

test("each message is one event, its line breaks among its words, and silence is a comment", async () => {
  const { to, said } = stream();
  expect(Object.fromEntries(to.response.headers)).toMatchObject({ "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
  to.keep();
  to.send({ text: "one\n\ntwo" });
  to.end();
  to.send({ text: "late" });
  to.keep();
  expect(await to.response.text()).toBe(': keep-alive\n\nevent: message\ndata: {"text":"one\\n\\ntwo"}\n\n');
  to.end();
  expect(said.ended).toBe(1);
});

test("a reader that lets go of it ends it, and so does one whose request is over", async () => {
  const left = stream();
  const reader = left.to.response.body!.getReader();
  left.to.keep();
  await reader.read();
  await reader.cancel();
  expect(left.said.ended).toBe(1);
  left.to.send({});

  const over = stream();
  over.gone.abort();
  expect(over.said.ended).toBe(1);
  expect(await over.to.response.text()).toBe("");

  // Ended here with words its reader has not taken yet, and then let go of there: over once.
  const both = stream();
  both.to.keep();
  both.to.end();
  await both.to.response.body!.cancel();
  expect(both.said.ended).toBe(1);
});

test("one whose request was over before it began ends at its first write, once whoever made it is ready", () => {
  const gone = new AbortController();
  gone.abort();
  const { to, said } = stream(gone);
  expect(said.ended).toBe(0);
  to.keep();
  expect(said.ended).toBe(1);
});

test("a call that has ended, or whose client has left, is not heard from again", async () => {
  const going = timers();
  const ends = Promise.withResolvers<object>();
  const answered = heardWhileItRuns("p", new AbortController().signal, () => ends.promise);
  const gone = new AbortController();
  heardWhileItRuns("p", gone.signal, () => new Promise(() => {}));
  expect(going.size).toBe(2);
  ends.resolve({ id: 1 });
  expect(await answered.text()).toContain('data: {"id":1}');
  expect(going.size).toBe(1);
  gone.abort();
  expect(going.size).toBe(0);
});

test("a stream that has ended holds nothing any more: no timer, no listener, no place among the open ones", () => {
  const going = timers();
  const token = { id: "c1" } as McpToken;
  const surface: Pick<McpSurface, "hear" | "news" | "offered" | "listens"> = {
    hear: () => () => void (held.listeners -= 1),
    news: () => null,
    offered: () => ({ tools: [], prompts: [], resources: [] }),
    listens: () => {},
  };
  const held = { listeners: 1, stops: 1 };
  const clients = new Clients();
  const gone = new AbortController();
  listening(clients.of("c1", newSession()), token, { clients, surface, gone: gone.signal, stillHeld: () => token, untilStopped: () => () => void (held.stops -= 1) });
  expect([going.size, clients.streamsOf("c1"), held]).toEqual([1, 1, { listeners: 1, stops: 1 }]);
  gone.abort();
  expect([going.size, clients.streamsOf("c1"), held]).toEqual([0, 0, { listeners: 0, stops: 0 }]);
});

test("a reader that takes nothing for a thousand writes is given up on", () => {
  const { to, said } = stream();
  for (let n = 0; n < 1_000; n += 1) to.send({ n });
  expect(said.ended).toBe(0);
  for (let n = 0; n < 10; n += 1) to.send({ n });
  expect(said.ended).toBe(1);
});
