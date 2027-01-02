/**
 * The chats drawn from what this browser kept (`commons/lib/device-copy.ts`), as the page does it: opened far from its
 * Nouride, a conversation read before is there at once with no loading shape, says that it is as of then, and is
 * corrected by the daemon's answer. And everything that takes the copy away: signing out, a session that ended, another
 * account, an account that is an admin no more, a conversation deleted here or elsewhere, and the person's own choice.
 */

import { expect, test } from "bun:test";
import { onClass } from "./borrowed-globals.ts";
import { AT_REST, card, floatButton } from "./floating-chat-harness.ts";
import { before, box, browser, calm, farAway, forgetShape, line, LIST, NOTHING, ok, open, put, putAway, READ, readOnce, says, SHAPE, shapeDrawn, stopsLongTimers, transcript, turn, useKeptChats } from "./kept-chats-harness.ts";
import { answer, dom, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useKeptChats();

test("a conversation read before is there before the daemon has answered anything, with its list, and says it is as of then", async () => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host) => {
    expect(put).toEqual(["status", "approvals", "access"]);
    expect(says(host, "kept words")).toBe(true);
    expect(says(host, "the last line")).toBe(true);
    expect(shapeDrawn).toBe(false);
    expect(box(host)).toBe(true);
    expect(line(host)).toMatch(/^As of .+ · updating$/);
    // It was asked for all the same, and its answer takes the copy's place.
    expect(far.asked).toContain("/api/control/chat/open");
    answer({ ...READ, "/sessions/ses_1/turns": ok(transcript(turn("t1", "kept words"), turn("t9", "written since"))) });
    far.arrives();
    await eventually(() => says(host, "written since") && host.querySelector("[data-from-device]") === null, 3_000, "the daemon's answer in the copy's place");
    expect(says(host, "kept words")).toBe(true);
  });
});

test("what was so as the copy was made is not said of now: who was at work, what waited for a yes, and what was news", async () => {
  await before();
  const mission = { ...(WIRE["/missions/msn_1"] as { mission: Record<string, unknown> }).mission, id: "msn_9", title: "The nightly one", status: "done" };
  answer({
    ...READ,
    "/approvals": ok({ pending: [WAITS] }),
    "/missions": ok({ missions: [mission] }),
    "/health": ok({ ...(WIRE["/health"] as object), imageMovedTo: "ghcr.io/example/renamed" }),
  });
  await open("/chat/ses_1", async (host) => {
    await eventually(() => says(host, "rm -rf build") && says(host, "ghcr.io/example/renamed"), 3_000, "the approval and the banner, near its Nouride");
    await eventually(() => ["rm -rf build", '"working":true', "The nightly one", "ghcr.io/example/renamed"].every((words) => browser.found().includes(words)), 3_000, "and kept");
  });
  // Announced since as something else, by this browser: the copy is older than what was said.
  localStorage.setItem("nouride.mission-notices", JSON.stringify({ msn_9: "needs you" }));
  farAway();
  await open("/chat/ses_1", async (host) => {
    expect(says(host, "kept words")).toBe(true);
    expect(says(host, "rm -rf build")).toBe(false);
    expect(says(host, "Working")).toBe(false);
    expect(host.querySelector("[data-agent-state]")).toBeNull();
    expect(says(host, "ghcr.io/example/renamed")).toBe(false);
    expect(dom.document.body.textContent).not.toContain("The nightly one");
    expect(JSON.parse(localStorage.getItem("nouride.mission-notices")!)).toEqual({ msn_9: "needs you" });
  });
});

test("whether it is a copy is asked as its own answers come, and not at each of the many a page reads", async () => {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { useCopyShown } = await import("@/commons/hooks/use-from-device");
  const client = new QueryClient();
  let asked = 0;
  const stateOf = client.getQueryState.bind(client);
  client.getQueryState = ((key) => ((asked += 1), stateOf(key))) as typeof stateOf;
  const Line = () => (useCopyShown([["transcript", "ses_1"]]), null);
  const root = createRoot(dom.document.createElement("div") as never);
  flushSync(() => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Line))));
  /** How often it is asked for these answers, up to the conversation's own. */
  const askedFor = async (...keys: string[][]) => {
    const from = asked;
    for (const key of [...keys, ["transcript", "ses_1"]]) client.setQueryData(key, { said: asked });
    await eventually(() => asked > from, 2_000, "asked again");
    return asked - from;
  };
  // The first answer draws it anew, which asks once more.
  await askedFor();
  const once = await askedFor();
  expect(await askedFor(["status"], ["approvals"], ["transcript", "ses_2"])).toBe(once);
  root.unmount();
});

test("a daemon that does not answer covers nothing: what was kept stays, and the line says there is no connection", async () => {
  await before();
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  await open("/chat/ses_1", async (host) => {
    await eventually(() => line(host).endsWith("no connection"), 3_000, "the line");
    expect(says(host, "kept words")).toBe(true);
    expect(says(host, "Waiting for Nouride")).toBe(false);
    // A strip over the page says so for all of it, as for any page open when its Nouride goes away.
    expect(says(host, "Reconnecting to Nouride")).toBe(true);
  });
  expect(browser.found()).toContain("kept words");
});

/** Whether something was ever so of the conversation's place since, for however short a time. */
function ever(host: HTMLElement, holds: (place: Element) => boolean): () => boolean {
  let held = false;
  const watch = new MutationObserver(() => {
    const place = host.querySelector('[role="region"][aria-label="Conversation"]');
    held ||= place !== null && holds(place);
  });
  watch.observe(host, { childList: true, subtree: true });
  return () => {
    watch.disconnect();
    return held;
  };
}
/** No bar, no words and no shape. */
const blank = (place: Element) => (place.textContent ?? "") === "";

test.each([
  ["another conversation", "/chat/ses_1"],
  ["another page of the dashboard", "/agents"],
])("gone to from %s, a conversation read before is there with no loading shape and no blank between", async (_, from) => {
  await before("/chat/ses_2", "the other chat's words");
  await readOnce("/chat/ses_1", "kept words");
  farAway();
  await open(from, async (host, app) => {
    await eventually(() => host.querySelector("main") !== null, 2_000, "the page gone from");
    forgetShape();
    const wasBlank = ever(host, blank);
    app.navigate("/chat/ses_2");
    await eventually(() => says(host, "the other chat's words") && says(host, "the last line"), 3_000, "the other conversation, beside its list");
    expect(wasBlank()).toBe(false);
    expect(shapeDrawn).toBe(false);
    expect(says(host, "kept words")).toBe(false);
  });
});

test("the chat over another page draws a conversation read before the same way", async () => {
  await before();
  answer({ ...READ, ...AT_REST });
  await open("/agents", async (host) => {
    await eventually(() => floatButton(host) !== null, 3_000, "the chat's button");
    answer({ ...READ, ...AT_REST, "/sessions/ses_1/turns": { ...ok(null), hold: true } });
    forgetShape();
    floatButton(host)!.click();
    await eventually(() => card()?.textContent?.includes("kept words") === true, 3_000, "the conversation");
    // The panel's own list is read first, near its Nouride: what is drawn under its bar is not a shape that gives way.
    expect(card()!.querySelector(SHAPE)).toBeNull();
    expect(card()!.querySelector("[data-from-device]")).not.toBeNull();
    floatButton(host)!.click();
  });
});

test.each([
  ["a room", "/chat/room/room_1", "answered in the room"],
  ["a group on a chat app", "/chat/group/telegram/-100", "said in the group"],
])("%s read before is drawn the same way", async (_, path, words) => {
  await before(path, words);
  farAway();
  await open(path, async (host) => {
    await eventually(() => says(host, words), 1_000, "what was said there");
    expect(shapeDrawn).toBe(false);
    expect(host.querySelector("[data-from-device]")?.textContent).toMatch(/^As of /);
  });
});

test("a room is read once as it opens, though its row in the list moved since this browser kept it", async () => {
  await before("/chat/room/room_1", "answered in the room");
  const far = farAway();
  await open("/chat/room/room_1", async (host, app) => {
    answer({ ...READ, "/chat-list": ok({ ...LIST, rooms: [{ ...LIST.rooms[0]!, at: Date.now() }] }) });
    far.arrives();
    await eventually(() => host.querySelector("[data-from-device]") === null, 3_000, "the daemon's answer");
    await calm(app);
    expect(far.asked.filter((path) => ["/api/control/chat/open", "/api/control/rooms/room_1/turns"].includes(path))).toHaveLength(1);
  });
});

test("on a page that is not Chats nothing of it is drawn: what waits there is shown as it is, or not yet", async () => {
  await before();
  farAway();
  await open("/work", async () => {});
  expect(put).toEqual([]);
});

const WAITS = { id: "apr_1", agentId: "nouva", chatId: "web-1", gateway: "web:dashboard", tool: "exec", params: { command: "rm -rf build" }, grantable: false, requestedAt: 0, timeoutMs: 60_000 };
/** With one approval waiting as well, which this browser keeps with the rest. */
async function beforeWithApproval(): Promise<void> {
  await before();
  answer({ ...READ, "/approvals": ok({ pending: [WAITS] }) });
  await open("/chat/ses_1", async () => {
    await eventually(() => browser.found().includes("rm -rf build"), 3_000, "the approval, kept");
  });
}

test("gone from Chats before the daemon has answered, what waits is not drawn as it was; come back to, the chats are there", async () => {
  await beforeWithApproval();
  farAway();
  await open("/chat/ses_1", async (host, app) => {
    expect(dom.document.title).toMatch(/^\(\d+\) Nouride$/);
    app.navigate("/work");
    await eventually(() => app.location() === "/work" && dom.document.title === "Nouride" && host.querySelector(SHAPE) !== null, 3_000, "the other page, waiting for the daemon");
    expect(says(host, "rm -rf build")).toBe(false);
    const hadShape = ever(host, () => host.querySelector(SHAPE) !== null);
    app.navigate("/chat/ses_1");
    await eventually(() => says(host, "kept words") && says(host, "the last line"), 3_000, "the conversation beside its list");
    expect(hadShape()).toBe(false);
  });
});

test("a browser whose storage does not answer holds the page up for no more than a moment", async () => {
  await before();
  (await import("@/commons/lib/device-store")).letGoOfStore();
  browser.refuses.never = true;
  answer(READ);
  await open("/chat/ses_1", async (host) => {
    await eventually(() => says(host, "kept words"), 3_000, "the conversation, from the daemon");
  });
});

test("signing out leaves nothing of the chats in the browser, nor does what was still on its way to being kept", async () => {
  await before();
  answer(READ);
  await open("/chat/ses_1", async (host, app) => {
    await eventually(() => says(host, "kept words"), 3_000, "the conversation");
    // Read again this moment, and so about to be written down again.
    await app.queryClient.invalidateQueries({ queryKey: ["transcript", "ses_1"] });
    // The menu beside a chat is its icons alone: signed out from a page with the whole of it.
    app.navigate("/agents");
    const out = () => host.querySelector<HTMLElement>('button[aria-label="Sign out"]');
    await eventually(() => out() !== null, 2_000, "the menu");
    out()!.click();
    const confirm = () => [...host.ownerDocument.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Sign out");
    await eventually(() => confirm() !== undefined, 2_000, "the question");
    // Who is signed in is never answered again: signing out itself leaves nothing.
    answer({ ...READ, "/auth/me": { ...ok(null), hold: true } });
    confirm()!.click();
    await eventually(() => app.location() === "/login", 3_000, "the sign-in form");
    expect(browser.found()).not.toContain("kept words");
    await putAway();
    expect(browser.rows("page").map((row) => row.id)).toEqual(["whose"]);
    expect(browser.rows("chats")).toEqual([]);
  });
});

test("a session that ended elsewhere takes the copy with it: gone from the page and from the browser", async () => {
  await before();
  const far = farAway();
  await open("/chat/ses_1", async (host, app) => {
    expect(says(host, "kept words")).toBe(true);
    answer({ "/auth/me": { status: 401, body: { error: "not signed in" } } });
    far.arrives();
    await eventually(() => app.location() === "/login", 3_000, "the sign-in form");
    await eventually(() => browser.rows("chats").length === 0, 2_000, "the store emptied");
    expect(browser.found()).not.toContain("kept words");
    expect(says(host, "kept words")).toBe(false);
  });
});

const ME = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;

test("another account found signed in here sees none of it, on the page or in the browser", async () => {
  await beforeWithApproval();
  const far = farAway();
  await open("/chat/ses_1", async (host) => {
    expect(says(host, "kept words")).toBe(true);
    expect(dom.document.title).toMatch(/^\(\d+\) Nouride$/);
    // What the page asks for as them is still on its way: nothing but who they are takes the first account's away.
    const held = { ...ok(null), hold: true };
    answer({ ...READ, "/auth/me": ok({ ...ME, role: "viewer", actor: "rina", user: { ...ME.user, id: "usr_2", username: "rina", role: "viewer" } }), ...Object.fromEntries(["/sessions/ses_1/turns", "/chat-list", "/status", "/approvals", "/access", "/missions", "/skills/drafts", "/automations/waiting"].map((path) => [path, held])) });
    far.arrives();
    await eventually(() => !says(host, "kept words") && !says(host, "the last line"), 3_000, "the page without the first account's chats");
    await eventually(() => dom.document.title === "Nouride", 1_000, "nor what waited for them, in the menu and the tab");
    await eventually(() => !browser.found().includes("kept words"), 2_000, "the browser without them");
  });
  farAway();
  await open("/chat/ses_1", async (host) => expect(says(host, "kept words")).toBe(false));
});

test("an account that is an admin no more does not find the chats it read while it was", async () => {
  await before("/chat/ses_2", "the other chat's words");
  await readOnce("/chat/ses_1", "kept words");
  answer({ ...READ, "/auth/me": ok({ ...ME, role: "operator", user: { ...ME.user, role: "operator" } }), "/sessions/ses_1/turns": ok(NOTHING) });
  await open("/chat/ses_1", async (host) => {
    await eventually(() => !says(host, "kept words"), 3_000, "the conversation no longer theirs");
    // The one not opened again as well, which the daemon was never asked about.
    await eventually(() => !/kept words|the other chat's words/.test(browser.found()), 2_000, "and none kept");
  });
});

test("an admin who is one no more as their page is open: what it shows and keeps of what they read as one goes at once", async () => {
  await before();
  await open("/chat/ses_1", async (host, app) => {
    await eventually(() => says(host, "kept words"), 3_000, "the conversation");
    await calm(app);
    answer({ ...READ, "/auth/me": ok({ ...ME, role: "operator", user: { ...ME.user, role: "operator" } }), "/sessions/ses_1/turns": ok(NOTHING) });
    await app.queryClient.refetchQueries({ queryKey: ["me"] });
    await eventually(() => !says(host, "kept words"), 3_000, "the page without it");
    await putAway();
    expect(browser.found()).not.toContain("kept words");
  });
});

test.each([
  ["nobody", { status: 401, body: { error: "not signed in" } }, () => localStorage.getItem("nouride:last-session") === null],
  ["another account", ok({ ...ME, role: "operator", actor: "rina", user: { ...ME.user, id: "usr_2", username: "rina", role: "operator" } }), () => localStorage.getItem("nouride:last-session")?.includes("usr_2") === true],
] as const)("a chat gone to as it turns out that %s is signed in: what the browser was still reading of it is put on no page", async (_, me, isKnown) => {
  await before("/chat/ses_1", "kept words");
  await readOnce("/chat/ses_2", "the other chat's words");
  answer(READ);
  await open("/agents", async (_host, app) => {
    await calm(app);
    const { fillFromDevice } = await import("@/commons/lib/device-copy");
    let handOver = () => {};
    browser.handsOver = new Promise<void>((resolve) => (handOver = resolve));
    const filling = fillFromDevice([{ sessionId: "ses_2" }], { frame: true });
    answer({ ...READ, "/auth/me": me });
    await app.queryClient.refetchQueries({ queryKey: ["me"] });
    await eventually(isKnown, 3_000, "the page told who is signed in");
    handOver();
    await filling;
    expect(app.queryClient.getQueryData(["transcript", "ses_2"])).toBeUndefined();
    expect(JSON.stringify(app.queryClient.getQueryData(["chat-list", "mine"]) ?? null)).not.toContain("the last line");
  });
});

test("another Nouride at the same address takes away what was kept of the first one", async () => {
  await before("/chat/ses_2", "the other chat's words");
  await readOnce("/chat/ses_1", "kept words");
  answer({ ...READ, "/health": ok({ ...(WIRE["/health"] as object), install: "another-install" }), "/sessions/ses_1/turns": ok(NOTHING) });
  await open("/chat/ses_1", async () => {
    await eventually(() => !/kept words|the other chat's words/.test(browser.found()), 3_000, "what was kept of the first");
  });
});

test("a conversation deleted elsewhere is gone here with the daemon's answer, and the others stay", async () => {
  await before("/chat/ses_2", "the other chat's words");
  await readOnce("/chat/ses_1", "kept words");
  answer({ ...READ, "/sessions/ses_1/turns": ok(NOTHING) });
  await open("/chat/ses_1", async (host) => {
    await eventually(() => !says(host, "kept words"), 3_000, "the conversation gone from the page");
    await eventually(() => !browser.found().includes("kept words"), 3_000, "and from the browser");
  });
  expect(browser.found()).toContain("the other chat's words");
});

/** The button named so, pressed once it is there: in the dialog that is open, where one is. */
async function press(label: string): Promise<void> {
  const found = () =>
    [...(dom.document.querySelector("dialog[open]") ?? dom.document).querySelectorAll("button")].find((button) => (button.getAttribute("aria-label") ?? button.textContent ?? "").trim() === label);
  await eventually(() => found() !== undefined, 3_000, label);
  (found() as unknown as HTMLElement).click();
}

const OLDER = { id: "ses_1", agentId: "nouva", chatId: "web-1", gatewayId: "web:dashboard", updatedAt: Date.now() - 90_000, title: "the older one" };
test.each([
  ["a conversation, from its bar", "/chat/ses_1", "kept words", ["More for this conversation", "Delete conversation", "Delete"]],
  ["a room, from its settings", "/chat/room/room_1", "answered in the room", ["Room settings", "Delete room", "Delete room"]],
  ["a conversation, from History", "/chat/ses_1", "kept words", ["Nouva's conversations", "More for “the older one”", "Delete conversation", "Delete"]],
  ["a mission's, with the mission", "/missions/msn_1", "said in the mission", ["Delete", "Delete it"]],
])("%s: deleted here, it is gone from the browser at once, before anything is asked of it again", async (how, path, words, presses) => {
  await before("/chat/ses_2", "the other chat's words");
  await readOnce(path, words);
  const kept = { ...READ, "/sessions?agent=nouva": ok({ sessions: [OLDER], total: 1 }) };
  answer(kept);
  await open(how.endsWith("History") ? "/chat/ses_2" : path, async () => {
    for (const label of presses.slice(0, -1)) await press(label);
    const held = { ...ok(null), hold: true };
    answer({ ...kept, "/sessions/ses_1/turns": held, "/rooms/room_1/turns": held });
    await press(presses.at(-1)!);
    await eventually(() => !browser.found().includes(words), 3_000, "nothing kept of it");
  });
  expect(browser.found()).toContain("the other chat's words");
});

test("what was read and is not written down yet is written as the page is put away, the last it is told", async () => {
  await before();
  // What it writes by itself a moment after it read would say nothing of this, and on a busy machine that moment is soon over.
  stopsLongTimers();
  await open("/chat/ses_1", async (host, app) => {
    await eventually(() => says(host, "kept words"), 3_000, "the conversation");
    await calm(app);
    answer({ ...READ, "/sessions/ses_1/turns": ok(transcript(turn("t1", "kept words"), turn("t9", "written since"))) });
    await app.queryClient.refetchQueries({ queryKey: ["transcript", "ses_1"] });
    expect(browser.found()).not.toContain("written since");
    await putAway();
    expect(browser.found()).toContain("written since");
  });
});

test("read again a moment before it is deleted here, a conversation is not written down after that", async () => {
  await before();
  await open("/chat/ses_1", async (host, app) => {
    await eventually(() => says(host, "kept words"), 3_000, "the conversation");
    await calm(app);
    const { forgetChat } = await import("@/commons/lib/device-copy");
    await app.queryClient.refetchQueries({ queryKey: ["transcript", "ses_1"] });
    forgetChat({ sessionId: "ses_1" });
    await putAway();
    expect(browser.found()).not.toContain("kept words");
  });
});

test("one deleted in another tab is not kept again by this one, which still shows it, as it is put away", async () => {
  await before("/chat/ses_2", "the other chat's words");
  await readOnce("/chat/ses_1", "kept words");
  await open("/chat/ses_1", async (host, app) => {
    await eventually(() => says(host, "kept words"), 3_000, "the conversation");
    await calm(app);
    await putAway();
    // As that tab does it, to the storage that both have.
    await (await import("@/commons/lib/device-store")).dropChat("session ses_1");
    await putAway();
    expect(says(host, "kept words")).toBe(true);
    expect([browser.found().includes("kept words"), browser.found().includes("the other chat's words")]).toEqual([false, true]);
  });
});

test("a room deleted elsewhere is gone here too, where the daemon says there is none", async () => {
  await before("/chat/room/room_1", "answered in the room");
  const gone = { status: 404, body: { error: "no such room" } };
  answer({ ...READ, "/rooms/room_1": gone, "/rooms/room_1/turns": gone, "/rooms/room_1/live": gone });
  await open("/chat/room/room_1", async (host) => {
    await eventually(() => says(host, "This room is not here any more"), 3_000, "said gone");
    await eventually(() => !browser.found().includes("answered in the room"), 2_000, "and not kept");
  });
});

test("Nouride Home's window is asked to hold on to it where the device runs out of room; a browser, which may ask its person, is not", async () => {
  answer(READ);
  const asked: string[] = [];
  const opened = async (mark: string, keeps = true) => {
    localStorage.setItem("nouride-keep-chats", JSON.stringify(keeps));
    const giveBack = onClass(navigator, {
      get userAgent() { return `Mozilla/5.0 (Linux; Android 15; wv) Chrome/131.0 Mobile Safari/537.36${mark}`; },
      // A window that refuses it is no error to anybody.
      get storage() { return { persist: () => (asked.push(mark || "a browser"), Promise.reject(new Error("refused"))) }; },
    });
    try {
      await open("/chat/ses_1", (host) => eventually(() => says(host, "kept words"), 3_000, "the conversation, read"));
    } finally {
      giveBack();
    }
  };
  await opened("");
  await opened(" NourideHome/2", false);
  expect(asked).toEqual([]);
  await opened(" NourideHome/2");
  expect(asked).toEqual([" NourideHome/2"]);
});

test("turned off on My Account, what was kept is removed and nothing more is; turned on again, it is kept again", async () => {
  await before();
  answer(READ);
  const choice = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((input) => input.closest("label")?.textContent?.startsWith("Keep chats on this device"))!;
  await open("/account", async (host) => {
    await eventually(() => choice(host) !== undefined, 3_000, "the choice");
    expect(choice(host).checked).toBe(true);
    choice(host).click();
    await eventually(() => !choice(host).checked && !browser.found().includes("kept words"), 2_000, "what was kept, removed");
  });
  await open("/chat/ses_1", async (host) => {
    await eventually(() => says(host, "kept words"), 3_000, "the conversation, read");
    await putAway();
  });
  expect(browser.found()).not.toContain("kept words");
  await open("/account", async (host) => {
    await eventually(() => choice(host) !== undefined, 3_000, "the choice");
    choice(host).click();
    await eventually(() => choice(host).checked, 2_000, "turned on");
  });
  await readOnce("/chat/ses_1", "kept words");
});
