/**
 * A mission's model, picked on its page (`MissionModel`): the line under its name says what it works on and that a
 * pick is one, and **Change** opens the picker, a coding CLI's offered models or a provider's names, with the way back
 * to what it takes by itself. Each case is a way it could mislead: a pick read as the agent's own, a pick offered on a
 * mission that has ended, a CLI's list not offered, a way back that sends a name.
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
const detail = (mission: Record<string, unknown>) => ok({ ...shown, mission: { ...shown.mission, ...mission } });
const CLI_CHOICES = ok({ model: { own: "sonnet" }, effort: {}, efforts: ["low", "high"], cli: { id: "claude", name: "Claude Code", models: [{ value: "sonnet", name: "Sonnet 5.5" }, { value: "opus", name: "Opus 5.5" }, { value: "haiku", name: "Haiku 5.5" }] } });
const MODEL_CHOICES = ok({ model: { own: "own-model" }, effort: {}, efforts: ["low", "high"] });

const line = (host: HTMLElement) => host.querySelector("[data-works-on]")?.textContent ?? null;
const change = (host: HTMLElement) => host.querySelector("[data-model-change]") as HTMLButtonElement | null;
const panel = () => dom.document.querySelector('[role="dialog"][aria-label="The model this mission works on"]') as HTMLElement | null;
const field = () => panel()?.querySelector('input[role="combobox"]') as HTMLInputElement | null;
const rows = () => [...dom.document.querySelectorAll('ul[role="listbox"] [role="option"]')].map((row) => row.textContent?.trim() ?? "");
const row = (starts: string) => [...dom.document.querySelectorAll('ul[role="listbox"] [role="option"] button')].find((one) => one.textContent?.trim().startsWith(starts)) as HTMLButtonElement | undefined;
const submit = (form: Element) => form.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("submit", { bubbles: true, cancelable: true }));

async function opened(host: HTMLElement) {
  await eventually(() => change(host) !== null, 3_000, "Change");
  change(host)!.click();
  await eventually(() => field() !== null, 3_000, "the picker");
}

test("on a model: a name typed is sent for this mission, and nothing offers a way back before a pick", async () => {
  answer({ "/missions/msn_1": detail({ worksOn: { model: "strong-model", stronger: true } }), "/chat/choices": MODEL_CHOICES, "/chat/models": ok({ models: ["strong-model", "picked-model"] }) });
  const seen = { line: null as string | null, back: true, sent: [] as { path: string; body: unknown }[] };
  await renderPage("/missions/msn_1", async (host) => {
    await opened(host);
    seen.line = line(host);
    seen.back = panel()!.querySelector("[data-model-own]") !== null;
    type(field()!, "picked-model");
    const record = recordPosts({ "/missions/msn_1/model": ok({ worksOn: { model: "picked-model", stronger: false, chosen: true, own: "strong-model" }, plain: "Saved. It works on this model from its next turn." }) });
    submit(panel()!.querySelector("form")!);
    await eventually(() => record.posts.length > 0, 2_000, "the pick");
    record.restore();
    seen.sent = record.posts;
  });
  expect(seen.line).toBe(`Works on strong-model, Nouva's stronger model. A stronger model costs more.`);
  expect(seen.back).toBe(false);
  expect(seen.sent).toEqual([{ path: "/missions/msn_1/model", body: { model: "picked-model" } }]);
});

test("on a coding CLI with a pick: said as chosen, its CLI's models offered, and the way back sends null", async () => {
  answer({ "/missions/msn_1": detail({ worksOn: { model: "haiku", cli: "Claude Code", stronger: false, chosen: true, own: "opus" } }), "/chat/choices": CLI_CHOICES });
  const seen = { line: null as string | null, rows: [] as string[], back: "", sent: [] as { path: string; body: unknown }[] };
  await renderPage("/missions/msn_1", async (host) => {
    await opened(host);
    seen.line = line(host);
    await eventually(() => (panel()!.querySelector('button[aria-label="Show the whole list"]') as HTMLButtonElement | null)?.disabled === false, 3_000, "the list in the field");
    (panel()!.querySelector('button[aria-label="Show the whole list"]') as HTMLButtonElement).click();
    await eventually(() => rows().length > 0, 2_000, "the CLI's models");
    seen.rows = rows();
    seen.back = panel()!.querySelector("[data-model-own]")?.textContent?.trim() ?? "";
    const record = recordPosts({ "/missions/msn_1/model": ok({ plain: "Saved." }) });
    row("Sonnet 5.5")!.click();
    await eventually(() => record.posts.length > 0, 2_000, "the pick");
    record.restore();
    seen.sent = record.posts;
  });
  // Named as the CLI offers it, as the picker lists it: the line said "haiku", the value it is picked with.
  expect(seen.line).toBe("Works on Haiku 5.5, chosen for this mission.");
  // Each by the name its CLI gives it, over the name it takes.
  expect(seen.rows).toEqual(["Sonnet 5.5sonnet", "Opus 5.5opus", "Haiku 5.5haiku"]);
  expect(seen.back).toBe("Back to what it takes by itself (Opus 5.5)");
  expect(seen.sent).toEqual([{ path: "/missions/msn_1/model", body: { model: "sonnet" } }]);
});

test("the way back, pressed, sends null; and its own name picked from the list is the same as going back", async () => {
  answer({ "/missions/msn_1": detail({ worksOn: { model: "haiku", cli: "Claude Code", stronger: false, chosen: true, own: "opus" } }), "/chat/choices": CLI_CHOICES });
  const sent: unknown[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await opened(host);
    await eventually(() => panel()!.querySelector("[data-model-own]") !== null, 2_000, "the way back");
    const record = recordPosts({ "/missions/msn_1/model": ok({ plain: "Saved." }) });
    (panel()!.querySelector("[data-model-own]") as HTMLButtonElement).click();
    await eventually(() => record.posts.length > 0, 2_000, "the way back sent");
    record.restore();
    sent.push(...record.posts.map((post) => post.body));
    // Opened again: what it takes by itself, picked by its name from the list, is the way back too, not a pick.
    await opened(host);
    await eventually(() => (panel()!.querySelector('button[aria-label="Show the whole list"]') as HTMLButtonElement | null)?.disabled === false, 3_000, "the list in the field");
    (panel()!.querySelector('button[aria-label="Show the whole list"]') as HTMLButtonElement).click();
    await eventually(() => row("Opus 5.5") !== undefined, 2_000, "the list");
    const again = recordPosts({ "/missions/msn_1/model": ok({ plain: "Saved." }) });
    row("Opus 5.5")!.click();
    await eventually(() => again.posts.length > 0, 2_000, "its own picked");
    again.restore();
    sent.push(...again.posts.map((post) => post.body));
  });
  expect(sent).toEqual([{ model: null }, { model: null }]);
});

test("an ended mission offers no pick, and a phone opens it as a sheet", async () => {
  answer({ "/missions/msn_1": detail({ status: "done", seen: "done", endedAt: Date.now(), worksOn: { model: "strong-model", stronger: true } }) });
  let offered = true;
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => host.querySelector("h1") !== null, 2_000, "the page");
    offered = change(host) !== null;
  });
  expect(offered).toBe(false);

  dom.happyDOM.setViewport({ width: 390, height: 844 });
  answer({ "/missions/msn_1": detail({ worksOn: { model: "strong-model", stronger: true } }), "/chat/choices": MODEL_CHOICES, "/chat/models": ok({ models: [] }) });
  let sheet = false;
  // On a phone its model is in Details: the page's head has room for its name and what can be said to it.
  await renderPage("/missions/msn_1?tab=details", async (host) => {
    await opened(host);
    sheet = panel()?.hasAttribute("data-sheet") === true;
  });
  expect(sheet).toBe(true);
});
