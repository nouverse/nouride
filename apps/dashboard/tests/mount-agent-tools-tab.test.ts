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

const PRESETS = WIRE["/setup/presets"] as { groups: { label: string; tools: string[] }[]; hints: Record<string, string>; presets: { id: string; tools: string[] }[] };
const EIGHT = ["ask_agent", "attachment_read", "notes", "mission", "work", "schedule", "persona", "skill_root"];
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

  test("every tool an agent can hold has a switch, the eight that once followed the daemon among them, each in a group a person can read", async () => {
    let seen: Record<string, string> = {};
    await renderPage("/agents/nouva/tools", async (host) => {
      await eventually(() => boxes(host).length === every.length, 3_000, "a box for each tool");
      seen = Object.fromEntries([...host.querySelectorAll("fieldset")].flatMap((group) => [...group.querySelectorAll("label")].map((label) => [label.textContent ?? "", group.querySelector("legend")?.textContent ?? ""])));
    });
    expect(EIGHT.filter((name) => !(name in seen))).toEqual([]);
    expect(EIGHT.map((name) => seen[name])).not.toContain("Other");
    expect([seen.mission, seen.ask_agent, seen.attachment_read, seen.persona]).toEqual(["Missions and automations", "Planning and other agents", "Files", "Its own persona and skills"]);
  });

  test("a switch that takes more with it says so under it, and the words wrap on a phone; one with nothing to say has no line", async () => {
    const seen = { ask: "", mission: "", classes: [] as string[], lines: 0, read: false };
    await renderPage("/agents/nouva/tools", async (host) => {
      await eventually(() => host.querySelector('[data-tool-hint="ask_agent"]') !== null, 3_000, "the hints");
      seen.ask = host.querySelector('[data-tool-hint="ask_agent"]')?.textContent ?? "";
      seen.mission = host.querySelector('[data-tool-hint="mission"]')?.textContent ?? "";
      seen.classes = (host.querySelector('[data-tool-hint="ask_agent"]')?.getAttribute("class") ?? "").split(/\s+/);
      seen.lines = host.querySelectorAll("[data-tool-hint]").length;
      seen.read = host.querySelector('[data-tool-hint="read"]') !== null;
    });
    // The daemon's own words, as its route sent them.
    expect(seen.ask).toBe(PRESETS.hints.ask_agent!);
    expect(seen.ask).toContain("also stops handing work to another agent by tagging it in a group");
    expect(seen.mission).toBe("Off, no mission can be started for this agent.");
    expect(seen.classes).toEqual(expect.arrayContaining(["text-xs", "[overflow-wrap:anywhere]"]));
    expect(seen.lines).toBe(Object.keys(PRESETS.hints).length);
    expect(seen.read).toBe(false);
  });

  test("a tool an update added since the list was last saved is marked new, and only that one", async () => {
    answer({ "/status": { status: 200, body: { ...STATUS, agents: STATUS.agents.map((agent) => (agent.id === "nouva" ? { ...agent, tools: ["read"], everyTool: false, newTools: ["work"] } : agent)) } } });
    let marked: string[] = [];
    let on: boolean | undefined;
    await renderPage("/agents/nouva/tools", async (host) => {
      await eventually(() => boxes(host).length === every.length, 3_000, "a box for each tool");
      const rows = [...host.querySelectorAll("fieldset label")].filter((label) => [...label.querySelectorAll("[data-tag]")].some((tag) => tag.textContent?.trim() === "New"));
      marked = rows.map((label) => label.querySelector(".font-mono")?.textContent ?? "");
      on = rows[0]?.querySelector<HTMLInputElement>("input")?.checked;
    });
    expect(marked).toEqual(["work"]);
    // New is not on: a list a person picked does not grow by itself.
    expect(on).toBe(false);
  });

  test("a Custom agent's switches start with what every agent held, and what the person unticks stays unticked", async () => {
    const custom = PRESETS.presets.find((preset) => preset.id === "custom")!.tools;
    expect([...custom].sort()).toEqual([...EIGHT].sort());
    const seen = { first: [] as string[], changed: [] as string[], after: [] as string[] };
    await renderPage("/agents", async (host) => {
      await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.includes("New Agent")), 3_000, "the agents page");
      await act(async () => ([...host.querySelectorAll("button")].find((button) => button.textContent?.includes("New Agent")) as HTMLElement).click());
      const radio = (label: string) => [...host.querySelectorAll<HTMLElement>('button[role="radio"]')].find((button) => button.textContent?.startsWith(label))!;
      await eventually(() => radio("Custom") !== undefined, 3_000, "the presets");
      const ticked = () => boxes(host).filter((box) => box.checked).map((box) => box.closest("label")?.textContent ?? "").sort();
      await act(async () => radio("Custom").click());
      await eventually(() => boxes(host).length > 0, 3_000, "the switches");
      seen.first = ticked();
      // The person changes the picks, goes to another preset and comes back: the picks are theirs, not the start's again.
      // Which box a press changes is not asked: this DOM hands a press inside the field's own label on to its first box too.
      await act(async () => boxes(host).find((box) => box.closest("label")?.textContent === "mission")!.click());
      seen.changed = ticked();
      await act(async () => radio("Developer").click());
      await act(async () => radio("Custom").click());
      seen.after = ticked();
    });
    expect(seen.first).toEqual([...EIGHT].sort());
    expect(seen.changed).not.toEqual(seen.first);
    expect(seen.after).toEqual(seen.changed);
  });
});
