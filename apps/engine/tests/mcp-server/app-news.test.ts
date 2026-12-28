/**
 * What happens in the daemon that an app may be told of, picked out of the parts it happens in (`boot/app-news.ts`); and
 * what is remembered of the clients it is told to (`web/mcp/clients.ts`). What each connection is told of it is
 * `app-stream.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { APP_GATEWAY_ID, LOCAL_GATEWAY_ID } from "@nouride/shared";
import { appNews } from "@/boot/app-news.ts";
import type { EventRow } from "@/modules/events/events.store.ts";
import type { Happened } from "@/modules/mcp-server/news.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { Clients, newSession, underWay } from "@/modules/web/mcp/clients.ts";

describe("what is news", () => {
  /** The parts of a daemon, each said by the test, and what was told of them. */
  function daemon(open: Partial<Mission>[] = []) {
    let turns = (_: Partial<EventRow>): void => {};
    let question = (_: { id: string; gatewayId: string; chatId: string }): void => {};
    let mission = (_: Mission): void => {};
    const told: Happened[] = [];
    const hears = appNews({
      events: { subscribe: (filter, listener) => (expect(filter).toEqual({ kinds: ["turn"] }), (turns = (row) => listener(row as EventRow)), () => {}) },
      missions: { stillOpen: () => open as Mission[] },
      onQuestion: (hear) => ((question = hear), () => {}),
      onMission: (hear) => ((mission = hear), () => {}),
    });
    const stop = hears((happened) => told.push(happened));
    return { told, stop, turns: (row: Partial<EventRow>) => turns(row), question: (one: Parameters<typeof question>[0]) => question(one), mission: (one: Partial<Mission>) => mission(one as Mission) };
  }

  test("a turn's end in an app's conversation: not its start, and no other chat's", () => {
    const { told, turns } = daemon();
    const at = { gatewayId: APP_GATEWAY_ID, chatId: "mcp-0123456789ab-0123456789ab", turnId: "trn_1" };
    turns({ ...at, data: { phase: "start" } });
    turns({ ...at, data: { phase: "note" } });
    turns({ ...at, gatewayId: LOCAL_GATEWAY_ID, data: { phase: "end" } });
    turns({ ...at, data: { phase: "end", status: "done" } });
    expect(told).toEqual([{ kind: "turn", turn: "trn_1", at: { gatewayId: APP_GATEWAY_ID, chatId: at.chatId } }]);
  });

  test("a mission's change, where it stands otherwise than when the daemon started or since", () => {
    const { told, mission, stop } = daemon([{ id: "msn_1", status: "running", waitKind: null, reason: null }]);
    const states: Partial<Mission>[] = [
      { id: "msn_1", status: "running", waitKind: null, reason: null },
      { id: "msn_1", status: "waiting", waitKind: "approval", reason: "#1 rm" },
      { id: "msn_1", status: "waiting", waitKind: "approval", reason: "#1 rm" },
      { id: "msn_1", status: "waiting", waitKind: "approval", reason: "#2 mv" },
      { id: "msn_1", status: "waiting", waitKind: "input", reason: "#2 mv" },
      { id: "msn_1", status: "done", waitKind: null, reason: null },
      // Its last turn is counted after its end.
      { id: "msn_1", status: "done", waitKind: null, reason: null },
      { id: "msn_1", status: "stopped", waitKind: null, reason: "late" },
      // Opened again.
      { id: "msn_1", status: "queued", waitKind: null, reason: null },
      { id: "msn_2", status: "failed", waitKind: null, reason: "before this daemon" },
    ];
    const counts = states.map((state) => (mission(state), told.length));
    expect(counts).toEqual([0, 1, 1, 2, 3, 4, 4, 4, 5, 5]);
    expect(told.every((one) => one.kind === "mission" && one.id === "msn_1")).toBe(true);
    stop();
    mission({ id: "msn_1", status: "running", waitKind: null, reason: null });
    expect(told).toHaveLength(5);
  });

  test("a question, by its id and the conversation it came up in", () => {
    const { told, question } = daemon();
    question({ id: "apr_1", gatewayId: "telegram:main", chatId: "814" });
    expect(told).toEqual([{ kind: "question", id: "apr_1", at: { gatewayId: "telegram:main", chatId: "814" } }]);
  });
});

describe("the clients of a connection", () => {
  test("a session is one client of one connection, and an id of anybody else's names none", () => {
    const clients = new Clients();
    const session = newSession();
    const client = clients.of("c1", session);
    expect(clients.of("c1", session)).toBe(client);
    expect(clients.of("c2", session)).not.toBe(client);
    for (const other of [undefined, "", "x".repeat(10_000), `${session} `, session.toUpperCase()]) {
      expect(clients.of("c1", other)).not.toBe(clients.of("c1", other));
      expect(clients.of("c1", other).session).toBeNull();
    }
  });

  test("those not heard from the longest are let go of, and never one with a call or a stream of its own", async () => {
    const clients = new Clients(4);
    const [caller, listener, lately, idle] = [newSession(), newSession(), newSession(), newSession()].map((session) => clients.of("c", session));
    const known = (one: typeof caller) => clients.of("c", one!.session!) === one;
    const { promise: ran, resolve: over } = Promise.withResolvers<void>();
    const call = underWay(caller!, 1, new AbortController().signal, () => ran);
    const { closed } = clients.opened(listener!);
    // Heard from again: the one that never was is older now, and is let go of for the next.
    expect(known(lately)).toBe(true);
    clients.of("c", newSession());
    expect([known(caller), known(listener), known(lately), known(idle)]).toEqual([true, true, true, false]);
    for (let n = 0; n < 9; n += 1) clients.of("c", newSession());
    expect([known(caller), known(listener), known(lately)]).toEqual([true, true, false]);
    closed();
    over();
    await call;
    for (let n = 0; n < 9; n += 1) clients.of("c", newSession());
    expect([known(caller), known(listener)]).toEqual([false, false]);
  });

  test("a call is ended by its id, or as its request is gone, and an id used again is the later call's", async () => {
    const client = new Clients().of("c", newSession());
    const gone = new AbortController();
    /** A call that runs until the test ends it. */
    const begin = (id: string | number, request: AbortSignal) => {
      const { promise, resolve, reject } = Promise.withResolvers<string>();
      let signal!: AbortSignal;
      const call = underWay(client, id, request, (given) => ((signal = given), promise));
      return { resolve, reject, call, off: () => signal.aborted };
    };
    const [first, second, third] = [begin(1, gone.signal), begin(1, new AbortController().signal), begin("1", gone.signal)];
    client.calls.get(1)!();
    expect([first, second, third].map(({ off }) => off())).toEqual([false, true, false]);
    gone.abort();
    expect([first, second, third].map(({ off }) => off())).toEqual([true, true, true]);
    first.resolve("came to something");
    expect(await first.call).toBe("came to something");
    expect([...client.calls.keys()]).toEqual([1, "1"]);
    second.reject(new Error("came to nothing"));
    third.resolve("");
    await expect(second.call).rejects.toThrow("came to nothing");
    await third.call;
    expect(client.calls.size).toBe(0);
  });

  test("one called off comes to nothing for its client, and one that was only ended says how it stands", async () => {
    const client = new Clients().of("c", newSession());
    const request = new AbortController().signal;
    /** A call that says how it stands as soon as it is to end. */
    const untilEnded = (id: number, ends: (off: () => void) => void) =>
      underWay(client, id, request, (signal, off) => {
        const { promise, resolve } = Promise.withResolvers<string>();
        signal.addEventListener("abort", () => resolve("at work"));
        ends(off);
        return promise;
      });
    expect(await untilEnded(1, () => client.calls.get(1)!())).toBeNull();
    expect(await untilEnded(2, (off) => off())).toBe("at work");
    // Called off as it had come to an end: whichever was first, nothing more is said of it.
    expect(await untilEnded(3, (off) => (off(), client.calls.get(3)!()))).toBeNull();
  });

  test("of a client's streams the newest speaks, and the one before it once that is closed", () => {
    const clients = new Clients();
    const [client, other] = [clients.of("c", newSession()), clients.of("c", newSession())];
    const [older, newer, others] = [clients.opened(client), clients.opened(client), clients.opened(other)];
    expect([older.speaks(), newer.speaks(), others.speaks()]).toEqual([false, true, true]);
    expect([clients.streamsOf("c"), clients.streamsOf("d")]).toEqual([3, 0]);
    newer.closed();
    newer.closed();
    expect([older.speaks(), newer.speaks()]).toEqual([true, false]);
    expect(clients.streamsOf("c")).toBe(2);
  });
});
