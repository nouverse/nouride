/**
 * A mission's own limits, changed on its page while it is under way (`ChangeLimits`): only what was retyped is sent, a
 * refusal is read where the number was typed, and no way to it stands where nothing could be changed: a mission that
 * ended, a reader, a draft, whose own form has them.
 */

import { afterEach, expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
const detail = (mission: Record<string, unknown> = {}) => ok({ ...shown, mission: { ...shown.mission, limits: { hours: 8, turns: 50, tokens: 357_638_291 }, turnsUsed: 12, tokensUsed: 107_600_000, workedMs: 133 * 60_000, ...mission } });

const change = (host: HTMLElement) => host.querySelector("[data-limits-change]") as HTMLButtonElement | null;
const panel = () => dom.document.querySelector('[role="dialog"][aria-label="The limits of this mission"]') as HTMLElement | null;
const inputs = () => [...(panel()?.querySelectorAll("input") ?? [])] as HTMLInputElement[];
const save = () => panel()!.querySelector('button[type="submit"]') as HTMLButtonElement;
const submit = () => panel()!.querySelector("form")!.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("submit", { bubbles: true, cancelable: true }));

async function opened(host: HTMLElement) {
  await eventually(() => change(host) !== null, 3_000, "Change limits");
  change(host)!.click();
  await eventually(() => inputs().length > 0, 3_000, "its fields");
}

test("its three numbers as they are, what is spent said, and only the one retyped sent", async () => {
  answer({ "/missions/msn_1": detail() });
  const seen = { values: [] as string[], text: "", idle: false, sent: [] as unknown[], closed: false };
  await renderPage("/missions/msn_1", async (host) => {
    await opened(host);
    seen.values = inputs().map((one) => one.value);
    seen.text = panel()!.textContent ?? "";
    seen.idle = save().disabled;
    type(inputs()[2]!, "400.5");
    await eventually(() => !save().disabled, 2_000, "Save");
    const record = recordPosts({ "/missions/msn_1/limits": ok({ limits: { hours: 8, turns: 50, tokens: 400_500_000 }, goesOn: false, plain: "Saved. It holds from now on, and what it is doing goes on." }) });
    submit();
    await eventually(() => record.posts.length > 0 && panel() === null, 3_000, "saved and closed");
    record.restore();
    seen.sent = record.posts;
    seen.closed = panel() === null;
  });
  // To two decimals where Continue had counted to the token, and that field left alone is not sent rounded.
  expect(seen.values).toEqual(["8", "50", "357.64"]);
  expect(seen.text).toContain("Used so far: 2h 13m of work · 12 turns · 107.6M tokens.");
  expect(seen.text).toContain("What it is doing now is not cut off.");
  expect(seen.idle).toBe(true);
  expect(seen.sent).toEqual([{ path: "/missions/msn_1/limits", body: { tokens: 400_500_000 } }]);
  expect(seen.closed).toBe(true);
});

test("refused: the reason is read in the panel, which stays with what was typed", async () => {
  answer({ "/missions/msn_1": detail() });
  const plain = "Nothing was changed. The mission has used that much already: The turns can be 13 at least.";
  const seen = { text: "", value: "" };
  await renderPage("/missions/msn_1", async (host) => {
    await opened(host);
    type(inputs()[1]!, "12");
    await eventually(() => !save().disabled, 2_000, "Save");
    const record = recordPosts({ "/missions/msn_1/limits": { status: 409, body: { error: "spent", plain } } });
    submit();
    await eventually(() => panel()?.textContent?.includes(plain) === true, 3_000, "why");
    record.restore();
    seen.text = panel()!.textContent ?? "";
    seen.value = inputs()[1]!.value;
    type(inputs()[1]!, "13");
    await eventually(() => panel()?.textContent?.includes(plain) === false, 2_000, "gone once retyped");
  });
  expect(seen.text).toContain(plain);
  expect(seen.value).toBe("12");
});

test("a coding CLI's has no Turns; a field emptied, or no number, is not sent; at a limit it says it goes on by itself", async () => {
  answer({ "/missions/msn_1": detail({ status: "waiting", waitKind: "limit", seen: "needs_you", reason: "its token limit (357.6M tokens)", shown: { turns: false, tokens: "known" } }) });
  const seen = { fields: 0, page: "", text: "", emptied: false, words: false };
  await renderPage("/missions/msn_1", async (host) => {
    await opened(host);
    seen.page = host.textContent ?? "";
    seen.fields = inputs().length;
    seen.text = panel()!.textContent ?? "";
    type(inputs()[0]!, "");
    await eventually(() => panel()!.textContent!.includes("A limit is a number"), 2_000, "what a limit is");
    seen.emptied = save().disabled;
    type(inputs()[0]!, "many");
    await eventually(() => inputs()[0]!.value === "many", 2_000, "typed");
    seen.words = save().disabled;
  });
  expect(seen.fields).toBe(2);
  expect(seen.text).not.toContain("Turns");
  expect(seen.text).not.toContain("12 turns");
  expect(seen.text).toContain("It goes on by itself once it is under all of them.");
  expect(seen.page).toContain("Change limits gives it a number of your own.");
  expect([seen.emptied, seen.words]).toEqual([true, true]);
});

test("a phone has it in a sheet; an ended mission, one only read and a draft have no way to it", async () => {
  dom.happyDOM.setViewport({ width: 390, height: 844 });
  answer({ "/missions/msn_1": detail() });
  let sheet = 0;
  await renderPage("/missions/msn_1", async (host) => {
    await opened(host);
    sheet = inputs().length;
  });
  expect(sheet).toBe(3);

  const offered: boolean[] = [];
  for (const mission of [{ status: "done", seen: "done", endedAt: Date.now() }, { status: "failed", seen: "ended", endedAt: Date.now() }, { changeable: false }, { status: "waiting", waitKind: "accept", seen: "needs_you", startedAt: null }]) {
    answer({ "/missions/msn_1": detail(mission) });
    await renderPage("/missions/msn_1", async (host) => {
      await eventually(() => host.querySelector("h1") !== null, 2_000, "the page");
      offered.push(change(host) !== null);
    });
  }
  expect(offered).toEqual([false, false, false, false]);
});
