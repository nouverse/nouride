/**
 * Who does a new mission and what it works on, in the New mission form (`MissionWorker`): its agent is the one agent
 * dropdown, and under it a model and an effort for this mission alone, offered once the daemon has said what that agent
 * can be given. A pick made is sent; one left alone is not, and another agent clears both, since its models and levels
 * are its own.
 */

import { expect, test } from "bun:test";
import { typing } from "../src/commons/lib/shell-worker.ts";
import { answer, buttons, dom, dropdown, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const CHOICES = ok({ model: { own: "own-model" }, effort: {}, efforts: ["low", "high"] });
const MODELS = ok({ models: ["strong-model", "picked-model"] });
const status = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
// Two agents switched on, the first the orchestrator: the form's agent can be changed.
const TWO = ok({ ...status, orchestrator: "nouva", agents: [status.agents[0]!, { ...status.agents[0]!, id: "nix", displayName: "Nix" }] });
const MADE = { status: 201, body: { mission: { ...(WIRE["/missions"] as { missions: Record<string, unknown>[] }).missions[0]!, id: "msn_1" } } };

const model = (host: HTMLElement) => host.querySelector<HTMLInputElement>('[data-mission-worker] input[role="combobox"]');
const chips = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('[data-mission-worker] [data-effort-chips="Effort"] [role="radio"]')];
const chip = (host: HTMLElement, words: string) => chips(host).find((one) => one.textContent?.trim() === words)!;
const checked = (host: HTMLElement) => chips(host).filter((one) => one.getAttribute("aria-checked") === "true").map((one) => one.textContent?.trim());
const goal = (host: HTMLElement) => host.querySelector('textarea[placeholder^="Upgrade the API"]') as HTMLTextAreaElement;

async function form(host: HTMLElement) {
  press(host, "New mission");
  await eventually(() => buttons(host).includes("Start now"), 2_000, "the form");
  await eventually(() => model(host) !== null && chips(host).length > 0, 3_000, "its model and effort");
}

test("the agent is the one dropdown, and the model and the effort wait for what that agent can be given", async () => {
  answer({ "/status": TWO, "/chat/choices": CHOICES, "/chat/models": MODELS });
  const seen = { held: "", agents: [] as string[], selects: -1, words: [] as (string | undefined)[], first: [] as (string | undefined)[] };
  await renderPage("/missions", async (host) => {
    await form(host);
    const agent = dropdown(host, "Agent");
    seen.held = agent.holds() ?? "";
    seen.agents = await agent.open();
    seen.selects = host.querySelectorAll("form select").length;
    seen.words = chips(host).map((one) => one.textContent?.trim());
    seen.first = checked(host);
  });
  expect(seen.held).toBe("Nouva (orchestrator)");
  expect(seen.agents).toEqual(["Nouva (orchestrator)", "Nix"]);
  expect(seen.selects).toBe(0);
  expect(seen.words).toEqual(["Its own", "low", "high"]);
  expect(seen.first).toEqual(["Its own"]);
});

test("a model typed and a level pressed are sent with the mission; each left alone is not", async () => {
  answer({ "/status": TWO, "/chat/choices": CHOICES, "/chat/models": MODELS });
  const sent: { path: string; body: unknown }[] = [];
  await renderPage("/missions", async (host) => {
    await form(host);
    const record = recordPosts({ "/missions": MADE });
    type(goal(host), "Tidy the notes");
    await enabled(host, "Start now");
    type(model(host)!, "picked-model");
    chip(host, "high").click();
    await eventually(() => checked(host)[0] === "high" && model(host)!.value === "picked-model", 2_000, "the picks");
    press(host, "Start now");
    await eventually(() => record.posts.length > 0, 2_000, "the mission made");
    sent.push(...record.posts);
    record.restore();
  });
  expect(sent).toEqual([{ path: "/missions", body: { agent: "nouva", goal: "Tidy the notes", model: "picked-model", effort: "high" } }]);
});

test("with neither touched the post carries neither key", async () => {
  answer({ "/status": TWO, "/chat/choices": CHOICES, "/chat/models": MODELS });
  const sent: { path: string; body: unknown }[] = [];
  await renderPage("/missions", async (host) => {
    await form(host);
    const record = recordPosts({ "/missions": MADE });
    type(goal(host), "Tidy the notes");
    await enabled(host, "Start now");
    press(host, "Start now");
    await eventually(() => record.posts.length > 0, 2_000, "the mission made");
    sent.push(...record.posts);
    record.restore();
  });
  expect(sent).toEqual([{ path: "/missions", body: { agent: "nouva", goal: "Tidy the notes" } }]);
  expect(Object.keys(sent[0]!.body as object)).not.toContain("model");
  expect(Object.keys(sent[0]!.body as object)).not.toContain("effort");
});

test("another agent clears a model typed and an effort picked", async () => {
  answer({ "/status": TWO, "/chat/choices": CHOICES, "/chat/models": MODELS });
  const seen = { before: { model: "", effort: [] as (string | undefined)[] }, after: { model: "x", effort: [] as (string | undefined)[] }, sent: [] as { path: string; body: unknown }[] };
  await renderPage("/missions", async (host) => {
    await form(host);
    type(model(host)!, "picked-model");
    chip(host, "high").click();
    await eventually(() => checked(host)[0] === "high" && model(host)!.value === "picked-model", 2_000, "the picks");
    seen.before = { model: model(host)!.value, effort: checked(host) };
    const agent = dropdown(host, "Agent");
    await agent.pick("Nix");
    // The new agent's own answer lands before what it shows is read: its field is empty and "Its own" is the one checked.
    await eventually(() => dropdown(host, "Agent").holds() === "Nix" && model(host) !== null && chips(host).length > 0 && checked(host)[0] === "Its own", 3_000, "the other agent's choices");
    seen.after = { model: model(host)!.value, effort: checked(host) };
    const record = recordPosts({ "/missions": MADE });
    type(goal(host), "Tidy the notes");
    await enabled(host, "Start now");
    press(host, "Start now");
    await eventually(() => record.posts.length > 0, 2_000, "the mission made");
    seen.sent = record.posts;
    record.restore();
  });
  expect(seen.before).toEqual({ model: "picked-model", effort: ["high"] });
  expect(seen.after).toEqual({ model: "", effort: ["Its own"] });
  const body = seen.sent[0]!.body as Record<string, unknown>;
  expect(body.agent).toBe("nix");
  expect(Object.keys(body)).not.toContain("model");
  expect(Object.keys(body)).not.toContain("effort");
});

test("a goal half written keeps an update from reloading the page, though its field was left", async () => {
  answer({ "/status": TWO, "/chat/choices": CHOICES, "/chat/models": MODELS });
  const held: boolean[] = [];
  const holds = () => held.push(typing(dom.document as unknown as Document));
  await renderPage("/missions", async (host) => {
    await form(host);
    holds();
    goal(host).focus();
    type(goal(host), "Tidy the notes");
    goal(host).blur();
    holds();
  });
  holds();
  // Empty, then half written, and nothing left of it once the page is gone.
  expect(held).toEqual([false, true, false]);
});
