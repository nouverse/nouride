/**
 * An agent's tools, on a tab of their own: under Settings, among the budgets and the name, a person looking for what
 * an agent can do did not find them. What each test holds: the tab in the agent's bar, beside Access; the switches on
 * it and not on Settings; an agent on every tool (`*`, which the daemon hands as the whole list) with every box ticked;
 * the Every tool box, which is the star: ticked, the boxes are locked on and `*` is saved; unticked, they are picked
 * one by one and saved as a list, every one of today's included.
 */

import { describe, expect, test } from "bun:test";
import { act } from "react";
import { answer, enabled, press, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const PRESETS = WIRE["/setup/presets"] as { groups: { label: string; tools: string[] }[] };
const STATUS = WIRE["/status"] as { agents: { id: string; tools: string[] }[] } & Record<string, unknown>;

describe("an agent's Tools tab", () => {
  test("in the agent's bar, after Access, and it holds the switches Settings no longer does", async () => {
    const tabs: string[] = [];
    let saveOnTools = false;
    await renderPage("/agents/nouva/tools", async (host) => {
      await eventually(() => host.textContent?.includes("Save tools") === true, 3_000, "the tools");
      saveOnTools = true;
      for (const link of host.querySelectorAll<HTMLAnchorElement>("a[href^='/dashboard/agents/nouva']")) tabs.push(link.textContent?.trim() ?? "");
    });
    expect(saveOnTools).toBe(true);
    expect(tabs.indexOf("Tools")).toBe(tabs.indexOf("Access") + 1);
    expect(await renderPage("/agents/nouva/settings")).not.toContain("Save tools");
  });

  test("an agent on every tool has every box ticked", async () => {
    const every = PRESETS.groups.flatMap((group) => group.tools);
    answer({ "/status": { status: 200, body: { ...STATUS, agents: STATUS.agents.map((agent) => (agent.id === "nouva" ? { ...agent, tools: every } : agent)) } } });
    const seen = { boxes: 0, unticked: [] as string[] };
    await renderPage("/agents/nouva/tools", async (host) => {
      await eventually(() => host.querySelectorAll("fieldset label").length === every.length, 3_000, "a box for each tool");
      const rows = [...host.querySelectorAll("fieldset label")];
      seen.boxes = rows.length;
      seen.unticked = rows.filter((row) => !row.querySelector<HTMLInputElement>("input")!.checked).map((row) => row.textContent ?? "");
    });
    expect(seen.boxes).toBe(every.length);
    expect(every).toContain("ask_choice");
    expect(seen.unticked).toEqual([]);
  });

  const every = PRESETS.groups.flatMap((group) => group.tools);
  const status = (star: boolean) => ({ ...STATUS, agents: STATUS.agents.map((agent) => (agent.id === "nouva" ? { ...agent, tools: every, everyTool: star } : agent)) });
  const EVERY = "[data-every-tool] input";
  const boxes = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>("fieldset label input")];

  test("on `*`, Every tool is ticked and the boxes are locked on; unticked, they are picked one by one and saved as a list", async () => {
    answer({ "/status": { status: 200, body: status(true) } });
    const record = recordPosts({ "/agents/nouva/tools": { status: 200, body: { ok: true } } });
    const seen = { every: false, locked: false, saveOff: false, open: false, stillTicked: false };
    try {
      await renderPage("/agents/nouva/tools", async (host) => {
        await eventually(() => boxes(host).length === every.length, 3_000, "a box for each tool");
        seen.every = host.querySelector<HTMLInputElement>(EVERY)!.checked;
        seen.locked = boxes(host).every((box) => box.checked && box.disabled);
        seen.saveOff = [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Save tools")!.disabled;
        await act(async () => host.querySelector<HTMLInputElement>(EVERY)!.click());
        seen.open = boxes(host).every((box) => !box.disabled);
        seen.stillTicked = boxes(host).every((box) => box.checked);
        await act(async () => boxes(host).find((box) => box.closest("label")?.textContent === "exec")!.click());
        await enabled(host, "Save tools");
        await act(async () => press(host, "Save tools"));
        await eventually(() => record.posts.length > 0, 2_000, "the save");
      });
    } finally {
      record.restore();
    }
    expect(seen).toEqual({ every: true, locked: true, saveOff: true, open: true, stillTicked: true });
    expect(record.posts).toEqual([{ path: "/agents/nouva/tools", body: { tools: every.filter((tool) => tool !== "exec") } }]);
  });

  test("on a list, Every tool is unticked; ticked, it locks the boxes on and saves the star", async () => {
    answer({ "/status": { status: 200, body: status(false) } });
    const record = recordPosts({ "/agents/nouva/tools": { status: 200, body: { ok: true } } });
    const seen = { every: true, open: false, locked: false };
    try {
      await renderPage("/agents/nouva/tools", async (host) => {
        await eventually(() => boxes(host).length === every.length, 3_000, "a box for each tool");
        seen.every = host.querySelector<HTMLInputElement>(EVERY)!.checked;
        seen.open = boxes(host).every((box) => !box.disabled);
        await act(async () => host.querySelector<HTMLInputElement>(EVERY)!.click());
        seen.locked = boxes(host).every((box) => box.checked && box.disabled);
        await enabled(host, "Save tools");
        await act(async () => press(host, "Save tools"));
        await eventually(() => record.posts.length > 0, 2_000, "the save");
      });
    } finally {
      record.restore();
    }
    expect(seen).toEqual({ every: false, open: true, locked: true });
    expect(record.posts).toEqual([{ path: "/agents/nouva/tools", body: { tools: ["*"] } }]);
  });
});
