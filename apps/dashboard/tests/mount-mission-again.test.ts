/**
 * An ended mission that goes on: Continue at its head while its folder is kept, Reopen on one that is done, which asks what is still missing and
 * opens it again with that, and what goes along. Nothing is opened again without a word of what is missing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const PAGE = "/missions/msn_1";
const T = 1_760_000_000_000;
const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
type Over = Record<string, unknown>;
const record = (mission: Over = {}, more: Over = {}) => ({ [PAGE]: ok({ ...shown, mission: { ...shown.mission, ...mission }, ...more }) });
const DONE = { status: "done", seen: "done", endedAt: T, report: "All of it is in." };
const ENDED: Record<string, Over> = { done: DONE, failed: { status: "failed", seen: "ended", endedAt: T, reason: "no way in" }, stopped: { status: "stopped", seen: "ended", endedAt: T, reason: "stopped by Rina" } };

const one = <E extends HTMLElement = HTMLElement>(host: ParentNode, selector: string) => host.querySelector<E>(selector);
const all = (host: ParentNode, selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const text = (host: ParentNode, selector: string) => one(host, selector)?.textContent ?? "";
const drawn = (host: HTMLElement) => eventually(() => one(host, "main h1") !== null && one(host, '[role="tab"]') !== null, 3_000, "the page");
const action = (host: HTMLElement, name: string) => all(host, "[data-actions] button").find((button) => button.textContent?.trim() === name) as HTMLButtonElement | undefined;
const words = (host: HTMLElement) => one<HTMLTextAreaElement>(host, '[data-tell="open"] textarea');

describe("an ended mission", () => {
  test("offers to go on while its folder is kept: Continue as its one button where it ended short, Reopen among the words where it is done; with its folder gone, and to one who only reads, it does not", async () => {
    const seen: Record<string, unknown> = {};
    const cases: [string, Over, Over][] = [
      ...Object.entries(ENDED).map(([state, over]) => [state, over, { reopens: true }] as [string, Over, Over]),
      ["folder gone", DONE, {}],
      ["another's", { ...DONE, changeable: false, person: { key: "rina", name: "Rina" } }, { reopens: true }],
      ["at work", {}, {}],
    ];
    for (const [state, over, more] of cases) {
      answer(record(over, more));
      await renderPage(PAGE, async (host) => {
        await drawn(host);
        // Nothing is written to it before that is pressed: its result is what the page is for now.
        const [on, reopen] = [action(host, "Continue"), action(host, "Reopen")];
        seen[state] = [on ? (on.className.includes("btn-primary") ? "Continue!" : "Continue") : reopen ? (reopen.className.includes("btn-primary") ? "Reopen!" : "Reopen") : null, words(host) !== null && state !== "at work"];
      });
    }
    expect(seen).toEqual({ done: ["Reopen", false], failed: ["Continue!", false], stopped: ["Continue!", false], "folder gone": [null, false], "another's": [null, false], "at work": [null, false] });
  });

  test("pressed, it asks what is missing, ready to type; sent with that and its files, it goes on, and the words are in the list", async () => {
    answer(record(DONE, { reopens: true }));
    const seen = { focused: false, label: "", example: "", under: "", empty: true, toast: "", head: "", top: "", box: true };
    let sent: unknown[] = [];
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      action(host, "Reopen")!.click();
      await eventually(() => words(host) !== null && host.ownerDocument.activeElement === words(host), 3_000, "the box, ready to type");
      seen.focused = true;
      seen.label = text(host, "[data-tell] label > span");
      seen.example = words(host)!.placeholder;
      seen.under = text(host, "[data-tell] form");
      const go = () => all(host, "[data-tell] form button").find((button) => button.textContent?.trim() === "Reopen") as HTMLButtonElement;
      seen.empty = go().disabled;
      type(words(host)!, "The refund rule is not on the page yet");
      await eventually(() => !go().disabled, 2_000, "something to send");
      const posts = recordPosts({ [`${PAGE}/continue`]: ok({ mission: shown.mission }) });
      answer(record({ status: "queued", seen: "working", endedAt: null, told: [{ id: "n1", by: "Gading", mine: true, at: T + 60, text: "The refund rule is not on the page yet" }] }));
      go().click();
      await eventually(() => one(host, "[data-history] > li") !== null, 3_000, "in the list");
      posts.restore();
      sent = posts.posts;
      seen.top = text(host, "[data-history] > li");
      seen.head = text(host, "main header");
      seen.toast = host.ownerDocument.body.textContent ?? "";
      seen.box = words(host)?.value === "";
    });
    expect(seen).toMatchObject({ focused: true, label: "Reopen this mission", example: "What is still missing?", empty: true, box: true });
    expect(seen.under).toContain("Nouva goes on in the same folder, from here.");
    expect(sent).toEqual([{ path: `${PAGE}/continue`, body: { text: "The refund rule is not on the page yet" } }]);
    expect(seen.top).toContain("Your note to Nouva");
    expect(seen.head).toContain("Working · queued");
    expect(seen.toast).toContain("Mission goes on");
  });

  test("what to know about what went along is said with it: a folder its agent may not open yet", async () => {
    answer(record(DONE, { reopens: true }));
    let said = "";
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      action(host, "Reopen")!.click();
      await eventually(() => words(host) !== null, 3_000, "the box");
      type(words(host)!, "The letters are missing");
      const go = all(host, "[data-tell] form button").find((button) => button.textContent?.trim() === "Reopen") as HTMLButtonElement;
      await eventually(() => !go.disabled, 2_000, "something to send");
      const posts = recordPosts({ [`${PAGE}/continue`]: ok({ mission: shown.mission, said: "", plain: "Its agent cannot open /srv/letters yet, and asks for it if the work needs it." }) });
      go.click();
      await eventually(() => (host.ownerDocument.body.textContent ?? "").includes("Mission goes on"), 3_000, "the toast");
      posts.restore();
      said = host.ownerDocument.body.textContent ?? "";
    });
    expect(said).toContain("Mission goes onIts agent cannot open /srv/letters yet, and asks for it if the work needs it.");
  });

  test("refused, what was written stays, and why is said", async () => {
    answer(record(DONE, { reopens: true }));
    const seen = { words: "", said: "" };
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      action(host, "Reopen")!.click();
      await eventually(() => words(host) !== null, 3_000, "the box");
      type(words(host)!, "One page is missing");
      const go = all(host, "[data-tell] form button").find((button) => button.textContent?.trim() === "Reopen") as HTMLButtonElement;
      await eventually(() => !go.disabled, 2_000, "something to send");
      const posts = recordPosts({ [`${PAGE}/continue`]: { status: 409, body: { error: "its folder is gone", plain: "Its folder has been removed, so there is nothing left to go on from." } } });
      go.click();
      await eventually(() => (host.ownerDocument.body.textContent ?? "").includes("nothing left to go on from"), 3_000, "why");
      posts.restore();
      seen.words = words(host)?.value ?? "";
      seen.said = host.ownerDocument.body.textContent ?? "";
    });
    expect(seen.words).toBe("One page is missing");
    expect(seen.said).toContain("Could not continue it");
  });
});

describe("the folder it works in", () => {
  test("names the branch its work is on where that is a copy made for it, and none where it works in a folder as it is", async () => {
    const seen: Record<string, string> = {};
    for (const [state, over] of Object.entries({ own: { workdir: "/srv/w/private/nix/missions/msn_1/worktree/apps", branch: null }, named: { workdir: "/srv/w/private/nix/missions/msn_1/worktree", branch: "feat/shop" }, given: { workdir: "/srv/projects/shop", branch: "feat/shop" }, folder: { workdir: "/srv/w/private/nix/missions/msn_1", branch: null } })) {
      answer(record(over));
      await renderPage(`${PAGE}?tab=details`, async (host) => {
        await drawn(host);
        await eventually(() => one(host, "[data-folder]") !== null, 3_000, "the folder");
        seen[state] = text(host, "[data-branch]");
      });
    }
    expect(seen).toEqual({ own: "mission/msn_1", named: "feat/shop", given: "", folder: "" });
  });
});
