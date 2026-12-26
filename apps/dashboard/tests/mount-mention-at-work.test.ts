/**
 * The names offered while `@` is typed in a room, with an agent at work there. One working on what this person asked
 * reads what they send it into its turn, so it can be tagged. The menu refused every agent at work, and said to ask
 * again once it was done, of a message the daemon would have taken. One working for somebody else is refused as before,
 * and so is a file, which no turn at work reads.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { LiveTurn } from "@nouride/wire";
import { answer, dom, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { answered, atWork, ok, roomPages } from "./room-pages.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.localStorage.clear());

const LATER = "working, ask again when it finishes";
const NOW = "working, will read this too";
const SHOT = new File([new Uint8Array(4)], "shot.png", { type: "image/png" });

const box = (host: HTMLElement) => host.querySelector<HTMLTextAreaElement>("textarea[data-composer]")!;
/** The names offered, in their order: each with what is said of it, and whether it can be picked. */
const offered = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLButtonElement>("button")]
    .filter((button) => /^@\w/.test(button.textContent ?? ""))
    .map((button) => [button.textContent!.match(/^@(nix|nouva)/)![1], button.textContent!.includes(LATER) ? LATER : button.textContent!.includes(NOW) ? NOW : "", !button.disabled]);
const enter = (host: HTMLElement) => box(host).dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as unknown as Event);

/** The room open with Nouva at work in it, and `@` typed in its box. */
async function tagging(more: Partial<LiveTurn>, check: (host: HTMLElement) => Promise<void>) {
  answer({ ...roomPages({ live: [{ ...atWork(answered("turn_1", "nouva", "", { prompt: "book the ferry" })), ...more }] }), "/chat/upload": ok({ files: [{ path: "/srv/uploads/up_1-shot.png", name: SHOT.name, mimeType: SHOT.type, bytes: SHOT.size }] }) });
  await renderPage("/chat/room/room_1", async (host) => {
    await eventually(() => box(host) !== null && !box(host).disabled && host.querySelector('[data-agent="nouva"]') !== null, 4_000, "the room, and Nouva at work in it");
    type(box(host), "@");
    await eventually(() => offered(host).length === 2, 2_000, "the names");
    await check(host);
  });
}

describe("a name offered while its agent works", () => {
  test("on what this person asked: it can be tagged, in its place, and the row says it reads this too", async () => {
    await tagging({ readsYours: true }, async (host) => {
      expect(offered(host)).toEqual([["nouva", NOW, true], ["nix", "", true]]);
      enter(host);
      await eventually(() => box(host).value === "@nouva ", 2_000, "Nouva tagged");
    });
  });

  test("for somebody else: last, refused, and the row says when to ask", async () => {
    await tagging({}, async (host) => {
      expect(offered(host)).toEqual([["nix", "", true], ["nouva", LATER, false]]);
      // The one Enter picks is one that can be.
      enter(host);
      await eventually(() => box(host).value === "@nix ", 2_000, "Nix tagged");
    });
  });

  test("for somebody else, and the only one the letters fit: Enter leaves what is typed as it is", async () => {
    await tagging({}, async (host) => {
      type(box(host), "@nou");
      await eventually(() => offered(host).length === 1, 2_000, "Nouva alone");
      enter(host);
      // What Enter did is drawn by now, had it done anything.
      await new Promise((drawn) => setImmediate(drawn));
      expect(box(host).value).toBe("@nou");
      expect(offered(host)).toEqual([["nouva", LATER, false]]);
    });
  });

  test("done, and its answer still being written out: free, like anybody else", async () => {
    await tagging({ status: "done", reply: "Booked." }, async (host) => {
      expect(offered(host)).toEqual([["nouva", "", true], ["nix", "", true]]);
    });
  });

  test("with a file attached: refused too, since no turn at work reads a file", async () => {
    const posted = recordPosts();
    try {
      await tagging({ readsYours: true }, async (host) => {
        const pasted = new (dom as unknown as typeof globalThis).Event("paste", { bubbles: true, cancelable: true });
        Object.defineProperty(pasted, "clipboardData", { value: { files: [SHOT], getData: () => "" } });
        box(host).dispatchEvent(pasted);
        await eventually(() => offered(host)[1]?.[1] === LATER, 3_000, "the row says so");
        expect(offered(host)).toEqual([["nix", "", true], ["nouva", LATER, false]]);
      });
    } finally {
      posted.restore();
    }
  });
});
