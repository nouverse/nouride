/**
 * A room's bar and its settings (`RoomHeader.tsx`, `RoomSettings.tsx`), through the whole app on the room's own page.
 *
 * The bar held the agents' tags, who answers, a button to add an agent and a menu; it is one row with one button now, and
 * all of that is in the settings it opens. Each case is a way they would say or send something else than the chat does,
 * lose what was typed, change a room without asking, or offer somebody what is not theirs to change.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { UntaggedAnswer } from "@nouride/wire";
import { answer, dom, dropdown, press, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { as, line, ok, recordWrites, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => void dom.happyDOM.setViewport({ width: 1024, height: 768 }));
const phone = () => dom.happyDOM.setViewport({ width: 390, height: 844 });

const ROOM = "/chat/room/room_1";
const TOPIC = "/chat/room/room_2";
const body = () => dom.document.body as unknown as HTMLElement;
const at = () => dom.document.activeElement as unknown as HTMLElement | null;
const escape = (from: { dispatchEvent: (event: Event) => boolean } = dom.document as never) => from.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as never);

/** The room's bar, by its name's button: the app has a header of its own on a phone. */
const bar = (host: HTMLElement) => host.querySelector("header h2 button")?.closest<HTMLElement>("header") ?? null;
const opener = (host: HTMLElement) => bar(host)?.querySelector<HTMLButtonElement>('button[aria-label$="settings"]') ?? null;
/** The settings while they are open: on their way out they are `inert`. */
const settings = () => [...body().querySelectorAll<HTMLElement>('[role="dialog"]')].find((one) => /^(Room|Topic) settings$/.test(one.getAttribute("aria-label") ?? "") && !one.closest("[inert]")) ?? null;
const question = () => body().querySelector<HTMLElement>("dialog[open]");
const said = (words: string) => eventually(() => body().textContent?.includes(words) === true, 3_000, `“${words}”`);

async function open(host: HTMLElement): Promise<HTMLElement> {
  await eventually(() => opener(host) !== null, 4_000, "the room's bar");
  opener(host)!.click();
  await eventually(() => settings() !== null, 2_000, "the settings");
  return settings()!;
}
/** The chat list's row and the room itself, by which the bar's button is drawn, are read in any order. */
const drawn = (host: HTMLElement) => eventually(() => opener(host) !== null, 4_000, "the room's bar");

/** What is in the settings, without the question they ask with, which stands closed in them. */
const inside = <T extends HTMLElement>(selector: string) => [...settings()!.querySelectorAll<T>(selector)].filter((one) => !one.closest("dialog"));
const heads = () => inside("h3, label").map((one) => one.textContent?.trim());
const field = () => settings()?.querySelector<HTMLInputElement>("label input") ?? null;
const chips = () => inside("[data-agent-chip]").map((one) => `${one.textContent?.trim()}${one.querySelector("button") ? " ✕" : ""}`);
const rows = () => inside("button").map((one) => one.textContent?.trim()).filter(Boolean);
const who = () => dropdown(settings()!, "Who answers a message that tags nobody");

const PUT_NAME = "PUT /rooms/room_1/title";

describe("a room's bar", () => {
  test("is one row: the faces, the name, how many are in it, and one button, with nothing of what it held before", async () => {
    answer(roomPages({ members: ["nouva", "nix", "nexa"] }));
    await renderPage(ROOM, async (host) => {
      await drawn(host);
      const header = bar(host)!;
      expect(header.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Nouva, Nix, Nexa");
      expect([...header.querySelectorAll("button")].map((one) => one.getAttribute("aria-label") ?? one.textContent)).toEqual(["Launch", "Room settings"]);
      expect(header.textContent).toBe("Launch3 agents and you");
      expect(header.querySelectorAll("ul, [aria-haspopup=menu]")).toHaveLength(0);
    });
  });

  test("a room nobody named goes by its agents, and one agent is not said as several", async () => {
    const pages = roomPages({ members: ["nix"] });
    const { room } = pages["/rooms/room_1"]!.body as { room: Record<string, unknown> };
    answer({ ...pages, "/rooms/room_1": ok({ room: { ...room, title: undefined } }) });
    await renderPage(ROOM, async (host) => {
      await eventually(() => bar(host)?.textContent === "Nix1 agent and you", 4_000, "the bar");
    });
  });

  test("its button and its name open the settings, which take the focus and give it back to the one pressed", async () => {
    answer(roomPages({}));
    await renderPage(ROOM, async (host) => {
      await drawn(host);
      for (const button of [opener(host)!, bar(host)!.querySelector<HTMLButtonElement>("h2 button")!]) {
        expect(button.getAttribute("aria-haspopup")).toBe("dialog");
        button.focus();
        button.click();
        // On itself and not on its first field: a letter typed at once would be the room's name.
        await eventually(() => settings() !== null && at() === settings(), 2_000, "the settings in focus");
        escape();
        await eventually(() => settings() === null && at() === button, 2_000, "the settings put away, and the focus on what opened them");
      }
    });
  });
});

describe("the settings, for an admin", () => {
  test("hold the name, who answers with no tag, the agents and the room's end, in that order", async () => {
    answer(roomPages({}));
    await renderPage(ROOM, async (host) => {
      await open(host);
      expect(settings()!.querySelector("h2")!.textContent).toBe("Room settings");
      expect(heads()).toEqual(["Name", "Who answers a message with no tag", "Agents in this room"]);
      expect(field()!.value).toBe("Launch");
      expect(chips()).toEqual(["Nouva ✕", "Nix ✕"]);
      expect(rows()).toEqual(["Default", "Add an agent", "Delete room"]);
    });
  });
});

describe("who answers a message with no tag", () => {
  const picks = async (row: UntaggedAnswer) => {
    answer(roomPages({ row }));
    let seen: { holds: string | null; offered: string[]; now: string } = { holds: null, offered: [], now: "" };
    await renderPage(ROOM, async (host) => {
      await open(host);
      const now = settings()!.textContent!.match(/Now: [^.]+? without a tag/)?.[0] ?? "";
      seen = { holds: who().holds(), offered: await who().open(), now };
    });
    return seen;
  };

  test("is picked among the room's own agents, a tag needed and the default, which says who that is now", async () => {
    // Nexa is an agent here and not in the room: the router answers a room by its members.
    const offered = ["Default", "A tag is needed", "Nouva", "Nix"];
    expect(await picks({ untagged: "nouva" })).toEqual({ holds: "Default", offered, now: "Now: Nouva answers without a tag" });
    expect(await picks({})).toEqual({ holds: "Default", offered, now: "Now: nobody answers without a tag" });
    // Its own choice made, the default says nothing of who it would be.
    expect(await picks({ mention: { requireTag: true } })).toEqual({ holds: "A tag is needed", offered, now: "" });
    expect(await picks({ mention: { requireTag: false, answerer: "nix" }, untagged: "nix" })).toEqual({ holds: "Nix", offered, now: "" });
  });

  test("in a room outside the reader's own list, it is what the room itself says", async () => {
    answer(roomPages({ untagged: "nix", row: null }));
    await renderPage(ROOM, async (host) => {
      await open(host);
      expect(settings()!.textContent).toContain("Now: Nix answers without a tag");
    });
  });

  test("picked, it is sent as /mention writes it, and the settings and the line under the box follow", async () => {
    answer(roomPages({}));
    const posted = recordPosts({ "/groups/mention": ok({ ok: true, mention: { requireTag: false, answerer: "nix" }, untagged: "nix" }) });
    try {
      await renderPage(ROOM, async (host) => {
        await open(host);
        expect(host.textContent).toContain("No tag: Nouva answers.");
        // What the daemon says of the room once it is changed.
        answer(roomPages({ row: { mention: { requireTag: false, answerer: "nix" }, untagged: "nix" } }));
        await who().pick("Nix");
        await eventually(() => host.textContent?.includes("No tag: Nix answers.") === true, 4_000, "the line under the box");
        expect(who().holds()).toBe("Nix");
        await said("Nix answers in Launch when nobody is tagged");
      });
      expect(posted.posts).toEqual([{ path: "/groups/mention", body: { gatewayId: "web:dashboard", chatId: "room_1", mention: "agent", agent: "nix" } }]);
    } finally {
      posted.restore();
    }
  });

  test("a tag needed and the default are each sent as what they are, and what is picked already sends nothing", async () => {
    for (const [row, label, sent] of [
      [{ untagged: "nouva" }, "A tag is needed", { mention: "required" }],
      [{ mention: { requireTag: true } }, "Default", { mention: "default" }],
      [{ mention: { requireTag: true } }, "A tag is needed", null],
    ] as const) {
      answer(roomPages({ row }));
      const posted = recordPosts({ "/groups/mention": ok({ ok: true }) });
      try {
        await renderPage(ROOM, async (host) => {
          await open(host);
          await who().pick(label);
          await eventually(() => body().querySelector('[role="listbox"]') === null, 2_000, "the list closed");
          if (sent) await eventually(() => posted.posts.length > 0, 2_000, "the change");
        });
        expect(posted.posts, label).toEqual(sent ? [{ path: "/groups/mention", body: { gatewayId: "web:dashboard", chatId: "room_1", ...sent } }] : []);
      } finally {
        posted.restore();
      }
    }
  });

  test("a change the daemon refuses is said in its words, and what was picked stays as it was", async () => {
    answer(roomPages({}));
    const posted = recordPosts({ "/groups/mention": { status: 400, body: { error: "`nix` is not in this room", plain: "That agent is not in this room. Add it to the room first." } } });
    try {
      await renderPage(ROOM, async (host) => {
        await open(host);
        await who().pick("Nix");
        await eventually(() => settings()!.textContent?.includes("That agent is not in this room.") === true, 3_000, "the refusal");
        expect(who().holds()).toBe("Default");
      });
    } finally {
      posted.restore();
    }
  });
});

describe("the name", () => {
  /** The room under the name it was last given, as the daemon answers once a change is saved. */
  const named = (title: string | undefined, path: "/rooms/room_1" | "/rooms/room_2" = "/rooms/room_1") => {
    const pages = roomPages({});
    const { room } = pages[path]!.body as { room: Record<string, unknown> };
    return { ...pages, [path]: ok({ room: { ...room, title } }) };
  };
  const enter = () => field()!.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as never);
  /** Left for another field, as a browser tells it: React hears a blur as `focusout`. */
  const leave = () => field()!.dispatchEvent(new dom.FocusEvent("focusout", { bubbles: true }) as never);
  const naming = async (path: string, writes: string, during: (host: HTMLElement, writes: string[], app: { back: () => void }) => Promise<void>): Promise<string[]> => {
    const sent = recordWrites({ [writes]: { room: {} } });
    try {
      await renderPage(path, async (host, app) => {
        await open(host);
        await during(host, sent.writes, app);
      });
    } finally {
      sent.restore();
    }
    return sent.writes;
  };

  test("Enter saves it once, and leaving the field after that sends nothing more; the bar follows", async () => {
    answer(named("Launch"));
    const sent = await naming(ROOM, PUT_NAME, async (host, writes) => {
      type(field()!, "  Night crew ");
      answer(named("Night crew"));
      enter();
      leave();
      await eventually(() => bar(host)!.querySelector("h2")!.textContent === "Night crew", 3_000, "the bar's name");
      await said("Renamed to Night crew");
      leave();
      expect(field()!.value).toBe("Night crew");
      expect(writes).toHaveLength(1);
    });
    expect(sent).toEqual([`${PUT_NAME} {"title":"Night crew"}`]);
  });

  test("leaving the field saves it, and the name it had already sends nothing", async () => {
    answer(named("Launch"));
    const sent = await naming(ROOM, PUT_NAME, async (_host, writes) => {
      type(field()!, "Launch ");
      leave();
      type(field()!, "Night crew");
      leave();
      await eventually(() => writes.length > 0, 2_000, "the change");
    });
    expect(sent).toEqual([`${PUT_NAME} {"title":"Night crew"}`]);
  });

  test("Escape puts back the name it had and leaves the settings open; the next closes them, and nothing is sent", async () => {
    answer(named("Launch"));
    const sent = await naming(ROOM, PUT_NAME, async () => {
      type(field()!, "Night crew");
      await eventually(() => field()!.value === "Night crew", 1_000, "what was typed");
      escape(field()!);
      await eventually(() => field()!.value === "Launch", 1_000, "the name it had");
      expect(settings()).not.toBeNull();
      escape(field()!);
      await eventually(() => settings() === null, 2_000, "the settings put away");
    });
    expect(sent).toEqual([]);
  });

  test("typed and the settings put away around it, it is saved", async () => {
    answer(named("Launch"));
    const sent = await naming(ROOM, PUT_NAME, async (_host, writes) => {
      type(field()!, "Night crew");
      // By Escape from outside the field, which is never told that it was left.
      escape();
      await eventually(() => settings() === null && writes.length > 0, 2_000, "the change");
    });
    expect(sent).toEqual([`${PUT_NAME} {"title":"Night crew"}`]);
  });

  test("typed in one room and gone back to another, it is the first one's and never the other's", async () => {
    answer(named("Launch"));
    const sent = recordWrites({ [PUT_NAME]: { room: {} }, "PUT /rooms/room_2/title": { room: {} } });
    try {
      await renderPage(ROOM, async (host, app) => {
        await eventually(() => host.querySelector('a[href$="/chat/room/room_2"]') !== null, 4_000, "the topic's row");
        host.querySelector<HTMLElement>('a[href$="/chat/room/room_2"]')!.click();
        await eventually(() => app.location() === TOPIC && opener(host)?.getAttribute("aria-label") === "Topic settings", 4_000, "the topic");
        opener(host)!.click();
        await eventually(() => settings() !== null, 2_000, "its settings");
        type(field()!, "Port papers");
        app.back();
        await eventually(() => app.location() === ROOM && opener(host)?.getAttribute("aria-label") === "Room settings", 4_000, "the room again");
        await eventually(() => sent.writes.length > 0, 2_000, "the change");
        // The room gone back to did not open its own.
        expect(settings()).toBeNull();
      });
      expect(sent.writes).toEqual(['PUT /rooms/room_2/title {"title":"Port papers"}']);
    } finally {
      sent.restore();
    }
  });

  test("emptied, a room goes by its agents, as the empty field says", async () => {
    answer(named("Launch"));
    const sent = await naming(ROOM, PUT_NAME, async (host) => {
      type(field()!, " ");
      answer(named(undefined));
      expect(field()!.placeholder).toBe("Nouva, Nix");
      enter();
      await eventually(() => bar(host)!.querySelector("h2")!.textContent === "Nouva, Nix", 3_000, "the bar's name");
      await said("Named after its agents");
    });
    expect(sent).toEqual([`${PUT_NAME} {"title":null}`]);
  });

  test("emptied, a topic keeps the one it has: it is known by it", async () => {
    answer(named("Port permits", "/rooms/room_2"));
    const sent = await naming(TOPIC, "PUT /rooms/room_2/title", async () => {
      expect(field()!.value).toBe("Port permits");
      type(field()!, "");
      await eventually(() => field()!.value === "", 1_000, "the empty field");
      enter();
      await eventually(() => field()!.value === "Port permits", 1_000, "the name it had");
    });
    expect(sent).toEqual([]);
  });

  test("refused, it is said in the daemon's words and stays in the field, to be sent again", async () => {
    // Over the page's own answers: the harness says 200 to a write nobody answers for.
    answer({ ...named("Launch"), "/rooms/room_1/title": { status: 404, body: { error: "no such room", plain: "That room is not there any more. Reload the page." } } });
    await renderPage(ROOM, async (host) => {
      await open(host);
      type(field()!, "Night crew");
      enter();
      await said("That room is not there any more.");
      expect(body().textContent).toContain("Could not rename the room");
      expect(field()!.value).toBe("Night crew");
      const sent = recordWrites({ [PUT_NAME]: { room: {} } });
      try {
        enter();
        await eventually(() => sent.writes.length === 1, 2_000, "sent again");
      } finally {
        sent.restore();
      }
    });
  });
});

describe("the agents in the room", () => {
  test("one more joins at a press, from those that are not in it", async () => {
    answer(roomPages({}));
    const posted = recordPosts({ "/rooms/room_1/members": ok({ room: {}, added: true }) });
    try {
      await renderPage(ROOM, async (host) => {
        await open(host);
        const add = dropdown(settings()!, "Add an agent");
        expect(await add.open()).toEqual(["Nexa"]);
        answer(roomPages({ members: ["nouva", "nix", "nexa"] }));
        await add.pick("Nexa");
        await eventually(() => chips().length === 3, 3_000, "the agent in the room");
        await said("Nexa joined the room");
        expect(bar(host)!.textContent).toContain("3 agents and you");
        // Nobody is left to add.
        expect(add.button()).toBeUndefined();
      });
      expect(posted.posts).toEqual([{ path: "/rooms/room_1/members", body: { agentId: "nexa" } }]);
    } finally {
      posted.restore();
    }
  });

  test("one that somebody else added meanwhile is in the room, and is not said to have joined by this press", async () => {
    answer(roomPages({}));
    const posted = recordPosts({ "/rooms/room_1/members": ok({ room: {}, added: false }) });
    try {
      await renderPage(ROOM, async (host) => {
        await open(host);
        answer(roomPages({ members: ["nouva", "nix", "nexa"] }));
        await dropdown(settings()!, "Add an agent").pick("Nexa");
        await eventually(() => chips().length === 3, 3_000, "the agent in the room");
        expect(body().textContent).not.toContain("joined the room");
      });
    } finally {
      posted.restore();
    }
  });

  test("one is taken out only once asked about, and the last one has no way off", async () => {
    answer(roomPages({}));
    const sent = recordWrites({ "DELETE /rooms/room_1/members/nix": { room: {}, removed: true } });
    const off = (name: string) => settings()!.querySelector<HTMLButtonElement>(`button[aria-label="Take ${name} off"]`);
    try {
      await renderPage(ROOM, async (host) => {
        await open(host);
        off("Nix")!.click();
        await eventually(() => question() !== null, 2_000, "the question");
        expect(question()!.textContent).toContain("Take Nix out of this room?It stops getting messages here. What it already said stays in the room.");
        press(question()!, "Cancel");
        await eventually(() => question() === null, 2_000, "the question put away");
        expect(sent.writes).toEqual([]);
        off("Nix")!.click();
        await eventually(() => question() !== null, 2_000, "the question again");
        answer(roomPages({ members: ["nouva"] }));
        press(question()!, "Take out");
        await eventually(() => chips().length === 1, 3_000, "the agent gone");
        await said("Nix left the room");
        expect(chips()).toEqual(["Nouva"]);
      });
      expect(sent.writes).toEqual(["DELETE /rooms/room_1/members/nix"]);
    } finally {
      sent.restore();
    }
  });

  test("a change the daemon refuses is said, and the room stays as it was", async () => {
    answer(roomPages({}));
    const posted = recordPosts({ "/rooms/room_1/members": { status: 404, body: { error: "no such agent", plain: "That agent is not there any more. Reload the page." } } });
    try {
      await renderPage(ROOM, async (host) => {
        await open(host);
        await dropdown(settings()!, "Add an agent").pick("Nexa");
        await said("That agent is not there any more.");
        expect(chips()).toEqual(["Nouva ✕", "Nix ✕"]);
      });
    } finally {
      posted.restore();
    }
  });
});

/** What is asked of one room once it is deleted: its page is on screen until it has been left. */
function askedAfterDelete(chatId: string) {
  const sent = recordWrites({ [`DELETE /rooms/${chatId}`]: { ok: true, turns: 0, events: 0, messages: 0, files: 0, stopped: 0 } });
  const asked: string[] = [];
  const under = globalThis.fetch;
  globalThis.fetch = ((input: string, init?: RequestInit) => {
    const { pathname } = new URL(String(input), "http://localhost");
    if (sent.writes.length > 0) asked.push(pathname.replace(/^\/api\/control/, ""));
    return under(input, init);
  }) as typeof fetch;
  return {
    /** But its live turns, which are looked at all the time a room is open. */
    ofRoom: () => asked.filter((path) => path.startsWith(`/rooms/${chatId}`) && !path.endsWith("/live")),
    listed: () => asked.includes("/chat-list"),
    restore: () => {
      globalThis.fetch = under;
      sent.restore();
    },
  };
}

describe("the room's end", () => {
  test("a topic deleted is left for the room it was made in and a room for Chats, and neither is asked for again", async () => {
    answer(roomPages({ messages: [line("m1", "the port")] }));
    for (const [path, act, goesTo] of [[TOPIC, "Delete topic", ROOM], [ROOM, "Delete room", "/chat"]] as const) {
      const after = askedAfterDelete(path.split("/").at(-1)!);
      try {
        await renderPage(path, async (host, app) => {
          await open(host);
          press(settings()!, act);
          await eventually(() => question() !== null, 2_000, "the question");
          press(question()!, act);
          await eventually(() => app.location() !== path && after.listed(), 3_000, "the page left, and the list read again");
          expect([act, app.location()]).toEqual([act, goesTo]);
        });
        expect([act, ...after.ofRoom()]).toEqual([act]);
      } finally {
        after.restore();
      }
    }
  });

  test("is asked about, with whose conversations go and that its topics stay; then it is deleted and the page left", async () => {
    answer(roomPages({}));
    const sent = recordWrites({ "DELETE /rooms/room_1": { ok: true, turns: 3, events: 0, messages: 1, files: 0, stopped: 0 } });
    try {
      await renderPage(ROOM, async (host, app) => {
        await open(host);
        press(settings()!, "Delete room");
        await eventually(() => question() !== null, 2_000, "the question");
        expect(question()!.textContent).toContain("Delete this room?The room, its history, and every member's conversation in it are deleted: Nouva, Nix. Anything running here is cancelled. Its topics stay, each a room of its own. There is no undo.");
        press(question()!, "Cancel");
        await eventually(() => question() === null, 2_000, "the question put away");
        expect([settings() !== null, sent.writes.length]).toEqual([true, 0]);
        press(settings()!, "Delete room");
        await eventually(() => question() !== null, 2_000, "the question again");
        press(question()!, "Delete room");
        await eventually(() => app.location() === "/chat" && settings() === null, 3_000, "the page left");
        await said("Room deleted");
      });
      expect(sent.writes).toEqual(["DELETE /rooms/room_1"]);
    } finally {
      sent.restore();
    }
  });
});

describe("for who may not change all of it", () => {
  test("an account that is no admin reads who answers, and changes the rest", async () => {
    answer(roomPages({ me: as("operator") }));
    await renderPage(ROOM, async (host) => {
      await open(host);
      expect(who().button()).toBeUndefined();
      expect(settings()!.textContent).toContain("Who answers a message with no tagNouva answersAgents in this room");
      expect(field()!.value).toBe("Launch");
      expect(chips()).toEqual(["Nouva ✕", "Nix ✕"]);
      expect(rows()).toEqual(["Add an agent", "Delete room"]);
    });
  });

  test("an account that only looks reads all of it, and has nothing to press but the close", async () => {
    answer(roomPages({ me: as("viewer"), row: { mention: { requireTag: true } } }));
    for (const path of [ROOM, TOPIC]) {
      await renderPage(path, async (host) => {
        await open(host);
        const kind = path === ROOM ? "room" : "topic";
        expect(settings()!.textContent).toStartWith(`${path === ROOM ? "Room" : "Topic"} settingsName${path === ROOM ? "Launch" : "Port permits"}Who answers a message with no tagA tag is neededAgents in this ${kind}NouvaNix`);
        expect(inside("input, select, textarea")).toHaveLength(0);
        // The one in its head and the shade beside it.
        expect(inside("button").map((one) => one.getAttribute("aria-label"))).toEqual(["Close", "Close"]);
      });
    }
  });
});

describe("a topic's settings", () => {
  test("say topic, and mark it as done or open it again, which its bar says", async () => {
    const pages = (doneAt?: number) => {
      const all = roomPages({ messages: [line("m1", "the port")] });
      const { room } = all["/rooms/room_2"]!.body as { room: { topic: Record<string, unknown> } };
      return { ...all, "/rooms/room_2": ok({ room: { ...room, topic: { ...room.topic, ...(doneAt ? { doneAt } : {}) } } }) };
    };
    answer(pages());
    const sent = recordWrites({ "PUT /rooms/room_2/topic": { room: {} }, "DELETE /rooms/room_2": { ok: true, turns: 0, events: 0, messages: 0, files: 0, stopped: 0 } });
    try {
      await renderPage(TOPIC, async (host, app) => {
        await open(host);
        expect(settings()!.getAttribute("aria-label")).toBe("Topic settings");
        expect(heads()).toEqual(["Name", "Who answers a message with no tag", "Agents in this topic"]);
        expect(rows()).toEqual(["Default", "Add an agent", "Mark as done", "Delete topic"]);
        expect(bar(host)!.textContent).toContain("Topic in Launch · Research · 2 agents and you");
        answer(pages(1));
        press(settings()!, "Mark as done");
        await eventually(() => bar(host)!.textContent?.includes("Topic in Launch · Research · Done · 2 agents and you") === true, 3_000, "the bar");
        answer(pages());
        press(settings()!, "Open again");
        await eventually(() => rows().includes("Mark as done"), 3_000, "open again");
        press(settings()!, "Delete topic");
        await eventually(() => question() !== null, 2_000, "the question");
        // A topic has none of its own to say anything about.
        expect(question()!.textContent).toContain("Delete this topic?The topic, its history, and every member's conversation in it are deleted: Nouva, Nix. Anything running here is cancelled. There is no undo.");
        press(question()!, "Delete topic");
        await eventually(() => app.location() === ROOM && opener(host)?.getAttribute("aria-label") === "Room settings", 3_000, "its room");
        await said("Topic deleted");
      });
      expect(sent.writes).toEqual(['PUT /rooms/room_2/topic {"done":true}', 'PUT /rooms/room_2/topic {"done":false}', "DELETE /rooms/room_2"]);
    } finally {
      sent.restore();
    }
  });
});

describe("where it opens", () => {
  test("a dialog over the page from a tablet's width up, closed by its button and by a press beside it", async () => {
    answer(roomPages({}));
    await renderPage(ROOM, async (host) => {
      for (const close of ["button.btn", "button.modal-backdrop"]) {
        const box = await open(host);
        expect([box.classList.contains("modal-open"), box.hasAttribute("data-sheet")]).toEqual([true, false]);
        [...box.querySelectorAll<HTMLButtonElement>(close)].find((one) => one.getAttribute("aria-label") === "Close")!.click();
        await eventually(() => settings() === null, 2_000, "the settings put away");
      }
    });
  });

  test("a sheet on a phone, with everything in it", async () => {
    phone();
    answer(roomPages({}));
    await renderPage(ROOM, async (host) => {
      const sheet = await open(host);
      expect([sheet.hasAttribute("data-sheet"), sheet.classList.contains("modal")]).toEqual([true, false]);
      expect(sheet.querySelector("[data-sheet-grab] h2")!.textContent).toBe("Room settings");
      await eventually(() => field() !== null, 2_000, "what is in it");
      expect(heads()).toEqual(["Name", "Who answers a message with no tag", "Agents in this room"]);
      expect(rows()).toEqual(["Default", "Add an agent", "Delete room"]);
      // The keyboard would come up over it.
      expect(at()).toBe(sheet);
      sheet.querySelector<HTMLButtonElement>('[data-sheet-grab] button[aria-label="Close"]')!.click();
      await eventually(() => settings() === null, 2_000, "the sheet put away");
      // Seen to go with what it held, not emptied as it slides.
      expect([sheet.hasAttribute("data-open"), sheet.querySelectorAll("[data-agent-chip]").length]).toEqual([false, 2]);
    });
  });

  test("Escape closes what is on top alone: an open list, the question, then the settings", async () => {
    answer(roomPages({}));
    await renderPage(ROOM, async (host) => {
      await open(host);
      await who().open();
      escape(at()!);
      await eventually(() => body().querySelector('[role="listbox"]') === null, 2_000, "the list closed");
      expect(settings()).not.toBeNull();
      press(settings()!, "Delete room");
      await eventually(() => question() !== null, 2_000, "the question");
      escape();
      expect(settings()).not.toBeNull();
      press(question()!, "Cancel");
      await eventually(() => question() === null, 2_000, "the question put away");
      escape();
      await eventually(() => settings() === null, 2_000, "the settings put away");
    });
  });
});
