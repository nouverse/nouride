/**
 * An agent's tools, on a tab of their own: under Settings, among the budgets and the name, a person looking for what
 * an agent can do did not find them. What each test holds: the tab in the agent's bar, beside Access; the switches on
 * it and not on Settings; an agent on every tool (`*`, which the daemon hands as the whole list) with every box ticked,
 * and a line saying a later update's tools come on too, which a list of today's every tool does not get.
 */

import { describe, expect, test } from "bun:test";
import { act } from "react";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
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

  test("on `*`, a line says a later update's tools come on too, and it goes once a box is unticked", async () => {
    const every = PRESETS.groups.flatMap((group) => group.tools);
    const status = (star: boolean) => ({ ...STATUS, agents: STATUS.agents.map((agent) => (agent.id === "nouva" ? { ...agent, tools: every, everyTool: star } : agent)) });
    answer({ "/status": { status: 200, body: status(true) } });
    const seen = { before: false, after: true };
    await renderPage("/agents/nouva/tools", async (host) => {
      await eventually(() => host.querySelectorAll("fieldset label").length === every.length, 3_000, "a box for each tool");
      seen.before = host.querySelector("[data-every-tool]")?.textContent?.includes("a later update adds") === true;
      await act(async () => host.querySelector<HTMLInputElement>("fieldset label input")!.click());
      seen.after = host.querySelector("[data-every-tool]") !== null;
    });
    expect(seen).toEqual({ before: true, after: false });

    // Every box ticked by name is this release's list: no such line.
    answer({ "/status": { status: 200, body: status(false) } });
    let line = true;
    await renderPage("/agents/nouva/tools", async (host) => {
      await eventually(() => host.querySelectorAll("fieldset label").length === every.length, 3_000, "a box for each tool");
      line = host.querySelector("[data-every-tool]") !== null;
    });
    expect(line).toBe(false);
  });
});
