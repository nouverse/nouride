/**
 * What a page of Chats asks as it opens (`commons/lib/chat-open.ts`): one request for all of it, which names what the
 * page holds already. Each reader of the page then has its part as if it had asked by itself, its refusal too. And where
 * the daemon does not know the request, or does not answer, each reads as it always did.
 */

import { describe, expect, setSystemTime, test } from "bun:test";
import type { Transcript } from "@nouride/wire";
import { livesAs } from "./chat-open-answer.ts";
import { before, browser, calm, farAway, LIST, lookedAtAgain, NOTHING, ok, open, putAway, READ, readOnce, says, transcript, turn, useKeptChats } from "./kept-chats-harness.ts";
import { answer, WIRE, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useKeptChats();

const ME = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
const as = (role: string) => ok({ ...ME, role, user: { ...ME.user, role } });
const OPEN = "/api/control/chat/open";
const corrected = (host: HTMLElement) => eventually(() => host.querySelector("[data-from-device], [data-copy]") === null, 3_000, "the daemon's answer in the copy's place");
const AROUND = ["status", "chats", "approvals", "access", "gateways", "drafts", "steps", "missions", "proposals", "knowledge", "health", "commands"];
const IN_SESSION = ["transcript", "notes", "choices", "artifact", "live"];
const IN_ROOM = ["transcript", "room", "pins", "live", "automations"];

describe("a page of Chats opened on a device that knows it asks once, for all it reads", () => {
  test.each([
    ["a conversation, for an admin", "admin", "/chat/ses_1", "kept words", [...AROUND, ...IN_SESSION], []],
    ["a conversation, for an operator", "operator", "/chat/ses_1", "kept words", [...AROUND, ...IN_SESSION], []],
    // What only an operator may read, no page of theirs asks for.
    ["a conversation, for who only looks", "viewer", "/chat/ses_1", "kept words", [...AROUND.filter((name) => !["proposals", "knowledge"].includes(name)), ...IN_SESSION], []],
    ["a room", "admin", "/chat/room/room_1", "answered in the room", [...AROUND, ...IN_ROOM], []],
    // A chat not begun is beside it there, which asks what its agent is answered with.
    ["the list, with no conversation open", "admin", "/chat", "in the room", AROUND, ["/api/control/chat/choices", "/api/control/agents/nouva/skills"]],
  ])("%s", async (_, role, path, words, parts, beside) => {
    const read = { ...READ, "/auth/me": as(role) };
    answer(read);
    await open(path, async (host) => {
      await eventually(() => says(host, words), 3_000, "what was read");
      await putAway();
      expect(browser.found()).toContain(words);
    });
    const far = farAway();
    await open(path, async (host, app) => {
      answer(read);
      far.arrives();
      await eventually(() => far.opens.length > 0, 3_000, "its answer");
      await corrected(host);
      await calm(app);
      expect(far.asked).toEqual([OPEN, ...beside]);
      expect([...far.opens[0]!.since.keys()].sort()).toEqual(["me", "setup", ...parts].sort());
      expect(says(host, words)).toBe(true);
    });
  });
});

test("what did not change since this device kept it is named and not sent, and is the daemon's word from then on", async () => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host, app) => {
    // A copy does not say who is at work (`device-copy.ts`).
    expect(host.querySelector('[data-chat-row] [data-agent-state], [aria-label="Chats"] [data-agent-state]')).toBeNull();
    far.arrives();
    await corrected(host);
    await calm(app);
    const [{ since, answer: answered }] = far.opens as [(typeof far.opens)[number]];
    const kept = [...AROUND, "transcript", "notes", "choices", "artifact"];
    expect(kept.filter((name) => !since.get(name))).toEqual([]);
    expect([...answered.same].sort()).toEqual([...kept].sort());
    expect(far.asked).toEqual([OPEN]);
    // Who is signed in, and what goes on at this moment, is asked anew each time.
    expect(Object.keys(answered.parts).sort()).toEqual(["live", "me", "setup"]);
    // What came back is the answer as it was read, not the copy of it that leaves out what goes on.
    expect(app.queryClient.getQueryData<typeof LIST>(["chat-list", "mine"])).toEqual(LIST);
    expect(app.queryClient.getQueryState(["transcript", "ses_1"])!.dataUpdatedAt).toBeGreaterThan(Date.now() - 2_000);
  });
});

test("what changed comes whole and takes the copy's place, beside what did not", async () => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host) => {
    answer({ ...READ, "/sessions/ses_1/turns": ok(transcript(turn("t1", "kept words"), turn("t2", "said since"))) });
    far.arrives();
    await eventually(() => says(host, "said since"), 3_000, "what was said since");
    expect(far.opens[0]!.answer.same).toContain("chats");
    expect(far.opens[0]!.answer.parts.transcript?.status).toBe(200);
    await putAway();
  });
  // And is what the next opening names, as the one this device has now.
  const next = farAway();
  await open("/chat/ses_1", async (host) => {
    next.arrives();
    await corrected(host);
    expect(next.opens[0]!.answer.same).toContain("transcript");
  });
});

test("what was changed on the page is not taken for the answer it came from: it is asked for whole", async () => {
  await before();
  await open("/chat/ses_1", async (host, app) => {
    await corrected(host);
    app.queryClient.setQueryData<Transcript>(["transcript", "ses_1"], (was) => ({ ...was!, turns: [...was!.turns, turn("t8", "put there by the page")] }));
    await putAway();
    expect(browser.found()).toContain("put there by the page");
  });
  const far = farAway();
  await open("/chat/ses_1", async (host) => {
    far.arrives();
    await eventually(() => !says(host, "put there by the page"), 3_000, "the daemon's answer in its place");
    expect(far.opens[0]!.since.has("transcript")).toBe(true);
    expect(far.opens[0]!.since.get("transcript")).toBeUndefined();
    expect(far.opens[0]!.since.get("notes")).toBeDefined();
  });
});

test("a part the daemon refuses is refused to its own reader alone", async () => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host, app) => {
    answer({ ...READ, "/missions": { status: 500, body: { error: "the missions could not be read" } } });
    far.arrives();
    await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "error", 3_000, "the refusal");
    await calm(app);
    expect(app.queryClient.getQueryState(["missions", "home"])!.error).toMatchObject({ status: 500, message: "the missions could not be read" });
    expect(app.queryClient.getQueryCache().getAll().filter((query) => query.state.status === "error").map((query) => query.queryKey)).toEqual([["missions", "home"]]);
    expect(far.asked).toEqual([OPEN]);
    expect(says(host, "kept words")).toBe(true);
  });
});

const ITSELF = ["/api/control/auth/me", "/api/control/setup/state", "/api/control/status", "/api/control/chat-list", "/api/control/approvals", "/api/control/sessions/ses_1/turns", "/api/control/sessions/ses_1/live", "/api/control/chat/choices"];
test.each([
  ["a daemon from before the request", { status: 404, body: { error: "not found" } }],
  ["a daemon that could not put it together", { status: 500, body: { error: "the disk is full" } }],
  ["an answer that is not an open", ok({})],
])("%s: each reader asks for its own", async (_, answered) => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host, app) => {
    answer({ ...READ, "/chat/open": answered, "/sessions/ses_1/turns": ok(transcript(turn("t1", "kept words"), turn("t2", "said since"))) });
    far.arrives();
    await eventually(() => says(host, "said since"), 3_000, "the conversation as it is");
    await calm(app);
    expect(ITSELF.filter((path) => !far.asked.includes(path))).toEqual([]);
  });
});

test("a part that is late is asked for by its reader, and holds up no other", async () => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host) => {
    answer({ ...READ, "/chat/choices": { ...ok(null), hold: true } });
    far.arrives();
    await corrected(host);
    await eventually(() => far.asked.length > 1, 3_000, "its own question");
    expect(far.asked).toEqual([OPEN, "/api/control/chat/choices"]);
  });
});

test("no answer at all is each reader's: nothing is asked for again one by one", async () => {
  await before();
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo) => {
    asked.push(new URL(String(input), "http://localhost").pathname);
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  await open("/chat/ses_1", async (host, app) => {
    await eventually(() => app.queryClient.getQueryState(["approvals"])?.status === "error", 3_000, "the failure");
    expect(asked).toEqual([OPEN]);
    expect(says(host, "kept words")).toBe(true);
  });
});

test("a session that is over: the open says so, and the page goes to the sign-in form with nothing of it left", async () => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host, app) => {
    const over = { status: 401, body: { error: "not signed in" } };
    answer({ "/chat/open": over, "/auth/me": over });
    far.arrives();
    await eventually(() => app.location() === "/login", 3_000, "the sign-in form");
    await eventually(() => browser.rows("chats").length === 0, 2_000, "the store emptied");
    expect(says(host, "kept words")).toBe(false);
  });
});

test("nobody was signed in here: who is comes first, and no open is asked for", async () => {
  const far = farAway();
  await open("/chat/ses_1", async (_, app) => {
    answer({ "/auth/me": { status: 401, body: { error: "not signed in" } } });
    far.arrives();
    await eventually(() => app.location() === "/login", 3_000, "the sign-in form");
    expect(far.asked).not.toContain(OPEN);
  });
});

describe("a conversation gone to on a page that is open", () => {
  /** On the first conversation with everything read; then what is asked from there on. */
  const from = async (go: (app: MountedApp, host: HTMLElement) => Promise<void>) => {
    await before("/chat/ses_2", "the other chat's words");
    await readOnce("/chat/ses_1", "kept words");
    const far = farAway();
    far.arrives();
    await open("/chat/ses_1", async (host, app) => {
      await corrected(host);
      await calm(app);
      far.asked.length = far.opens.length = 0;
      await go(app, host);
    });
    return far;
  };

  test("asks once, for that conversation alone", async () => {
    const far = await from(async (app, host) => {
      app.navigate("/chat/ses_2");
      await eventually(() => says(host, "the other chat's words"), 3_000, "the other conversation");
      await corrected(host);
      await calm(app);
    });
    expect(far.asked).toEqual([OPEN]);
    expect([...far.opens[0]!.since.keys()].sort()).toEqual([...IN_SESSION].sort());
    expect(far.opens[0]!.answer.same).toContain("transcript");
  });

  test("come back to, it names what the page read of it, and asks once more", async () => {
    const far = await from(async (app, host) => {
      app.navigate("/chat/ses_2");
      await eventually(() => says(host, "the other chat's words"), 3_000, "the other conversation");
      await calm(app);
      app.navigate("/chat/ses_1");
      await eventually(() => says(host, "kept words"), 3_000, "the first");
      await calm(app);
    });
    expect(far.asked).toEqual([OPEN, OPEN]);
    expect(far.opens[1]!.answer.same.sort()).toEqual([...IN_SESSION].sort());
  });

  test("a room asks once as well, for what is its own", async () => {
    const far = await from(async (app, host) => {
      app.navigate("/chat/room/room_1");
      await eventually(() => says(host, "answered in the room"), 3_000, "the room");
      await calm(app);
    });
    expect(far.asked).toEqual([OPEN]);
    expect([...far.opens[0]!.since.keys()].sort()).toEqual([...IN_ROOM].sort());
  });

  test("pressed again in the list, or with a pane opened beside it, it is on the page already and is not asked for", async () => {
    const far = await from(async (app) => {
      app.navigate("/chat/ses_1");
      await calm(app);
      app.navigate("/chat/ses_1?pane=agent%3Anouva");
      await eventually(() => "pane" in app.search(), 2_000, "the pane");
      await calm(app);
    });
    expect(far.asked).not.toContain(OPEN);
    expect(far.asked).not.toContain("/api/control/sessions/ses_1/turns");
  });
});

describe("the newest turn, which was over as the conversation was opened", () => {
  const openedWith = async (id: string) => {
    await before();
    const far = farAway();
    await open("/chat/ses_1", async (host, app) => {
      answer({ ...READ, "/sessions/ses_1/live": ok({ turn: null, over: { id, cursor: 7 }, jobs: [] }) });
      far.arrives();
      await corrected(host);
      await eventually(() => far.opens.length > 0, 3_000, "the answer");
      await calm(app);
    });
    return far.asked;
  };

  test("is in the history that came with it: nothing is read a second time", async () => {
    expect(await openedWith("t1")).toEqual([OPEN]);
  });

  test("and the next look asks for what is new after it, not for all of it again", async () => {
    await before();
    const far = farAway();
    far.arrives();
    answer({ ...READ, "/sessions/ses_1/live": ok({ turn: null, over: { id: "t1", cursor: 7 }, jobs: [] }) });
    await open("/chat/ses_1", async (host, app) => {
      await corrected(host);
      await calm(app);
      await lookedAtAgain();
      await eventually(() => far.asked.includes("/api/control/sessions/ses_1/live"), 2_000, "the next look");
      expect(far.queries[far.asked.indexOf("/api/control/sessions/ses_1/live")]).toBe("?after=7&turn=t1");
    });
  });

  test("is not in the history: it ended in between, and the history is read for it", async () => {
    const asked = await openedWith("t_since");
    expect(asked.slice(0, 2)).toEqual([OPEN, "/api/control/sessions/ses_1/turns"]);
    expect(asked.filter((path) => path === "/api/control/sessions/ses_1/turns")).toHaveLength(1);
  });
});

test("another account at this browser names nothing of what the one before was answered", async () => {
  await before();
  await readOnce("/chat/ses_1", "kept words");
  const far = farAway();
  await open("/chat/ses_1", async (host, app) => {
    answer({ ...READ, "/auth/me": ok({ ...ME, role: "operator", actor: "rina", user: { ...ME.user, id: "usr_2", username: "rina", role: "operator" } }), "/sessions/ses_1/turns": ok(NOTHING) });
    far.arrives();
    await eventually(() => !says(host, "kept words"), 3_000, "the page without the first account's chats");
    await calm(app);
    const { heldAnswer } = await import("@/commons/lib/answers");
    expect(JSON.stringify(heldAnswer("/api/control/sessions/ses_1/turns") ?? {})).not.toContain("kept words");
  });
});

test("a daemon whose database was put back to an older state: all that was kept of the one before goes, and is not written back", async () => {
  await before("/chat/ses_2", "the other chat's words");
  await open("/chat/ses_1", async (host) => {
    await corrected(host);
    await putAway();
    expect(browser.found()).toContain("the other chat's words");
  });
  livesAs("another");
  // The plan as it was before is on the page still, while the daemon has not answered for it.
  answer({ ...READ, "/sessions/ses_1/turns": ok(transcript(turn("t1", "as it was put back"))), "/sessions/ses_1/notes": { ...ok(null), hold: true } });
  try {
    await open("/chat/ses_1", async (host, app) => {
      await eventually(() => says(host, "as it was put back") && browser.found().includes("as it was put back"), 3_000, "the daemon's answer, kept");
      await putAway();
      expect(app.queryClient.getQueryData(["notes", "ses_1"])).toBeDefined();
      expect(browser.found()).not.toMatch(/the other chat's words|kept words/);
      expect(Object.keys(browser.rows("chats")[0]!.parts as object)).not.toContain("notes");
    });
  } finally {
    livesAs("one");
  }
});

test("signed out in another tab after the open was asked: its answer, from before that, takes the store for nobody", async () => {
  await before();
  const far = farAway();
  const asked = Date.now();
  try {
    await open(
      "/chat/ses_1",
      async (_, app) => {
        far.arrives();
        await eventually(() => app.queryClient.getQueryState(["me"])?.status === "success", 3_000, "who the daemon says it was");
        await browser.quiet();
        expect(browser.rows("page").map((row) => row.account)).toEqual([null]);
      },
      async () => {
        setSystemTime(asked + 10_000);
        await (await import("@/commons/lib/device-store")).emptyStore();
        setSystemTime(asked + 20_000);
      },
    );
  } finally {
    setSystemTime();
  }
});
