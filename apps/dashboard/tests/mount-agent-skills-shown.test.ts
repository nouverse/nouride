/**
 * An agent's Skills tab, by what a row is: All, Live, Off and Needs setup above the list, each with its count.
 *
 * And a skill switched off for every agent, on this page: its row was struck through and marked, and carried a switch
 * that was on, because the switch drew the agent's own choice. It is off here whatever that choice is, and the switch
 * moves nothing: drawn off and locked, its mark the way to where it is turned on.
 */

import { describe, expect, test } from "bun:test";
import type { AgentSkill } from "@nouride/wire";
import { answer, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const row = (name: string, over: Partial<AgentSkill> = {}): AgentSkill => ({ name, description: `about ${name}`, scope: "shared", path: `/p/${name}/SKILL.md`, requires: [], missing: [], enabled: true, decided: false, offGlobally: false, toggleable: true, ...over });
const SKILLS = [
  row("github"),
  row("competitor-analysis", { missing: ["scc"], requires: ["scc"] }),
  row("device-mockup", { enabled: false, decided: true }),
  row("android-adb", { offGlobally: true }),
  row("house-rules", { scope: "project", toggleable: false }),
];

function daemon(skills: AgentSkill[] = SKILLS, editable = true) {
  answer({
    "/status": { status: 200, body: { status: "ready", gateways: [], providers: [], uptimeMs: 1000, agents: [{ id: "nouva", displayName: "Nouva", enabled: true, state: "running", provider: "p", model: "m", tools: [], skills: [] }] } },
    "/agents/nouva/skills": { status: 200, body: { skills, editable } },
  });
}

const tabs = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[role="tablist"][aria-label="Which skills"] [role="tab"]')];
const tabSays = (host: HTMLElement) => tabs(host).map((tab) => tab.textContent!.replace(/\s+/g, " ").trim().replace(/(\D)(\d)/, "$1 $2"));
const press = (host: HTMLElement, label: string) => tabs(host).find((tab) => tab.textContent!.trim().startsWith(label))!.click();
const listed = (host: HTMLElement) => [...host.querySelectorAll("ul > li span.font-medium")].map((name) => name.textContent!.trim());
const switchOf = (host: HTMLElement, name: string) => [...host.querySelectorAll<HTMLLIElement>("ul > li")].find((item) => item.querySelector("span.font-medium")?.textContent?.trim() === name)?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? null;

describe("an agent's skills, by what a row is", () => {
  test("four tabs with their counts, and each lists its own: a skill off for every agent is off, and one missing a program is live and needs setup", async () => {
    daemon();
    const seen: Record<string, string[]> = {};
    let says: string[] = [];
    await renderPage("/agents/nouva/skills", async (host) => {
      await eventually(() => listed(host).length === 5, 3_000, "the five rows");
      says = tabSays(host);
      for (const label of ["Live", "Off", "Needs setup", "All"]) {
        press(host, label);
        await eventually(() => tabs(host).find((tab) => tab.textContent!.trim().startsWith(label))?.getAttribute("aria-selected") === "true", 3_000, `the ${label} tab`);
        seen[label] = listed(host);
      }
    });
    expect(says).toEqual(["All 5", "Live 3", "Off 2", "Needs setup 1"]);
    expect(seen).toEqual({
      Live: ["github", "competitor-analysis", "house-rules"],
      Off: ["device-mockup", "android-adb"],
      "Needs setup": ["competitor-analysis"],
      All: ["github", "competitor-analysis", "device-mockup", "android-adb", "house-rules"],
    });
  });

  test("the words filter narrows the tab it is on, and a tab with nothing says what that means", async () => {
    daemon();
    const said: string[] = [];
    await renderPage("/agents/nouva/skills", async (host) => {
      await eventually(() => listed(host).length === 5, 3_000, "the five rows");
      press(host, "Off");
      await eventually(() => listed(host).length === 2, 3_000, "the two off");
      type(host.querySelector<HTMLInputElement>('input[placeholder="Filter skills"]')!, "github");
      await eventually(() => listed(host).length === 0, 3_000, "nothing off matches");
      said.push(host.querySelector("p.text-center")?.textContent?.trim() ?? "");
      press(host, "Live");
      await eventually(() => listed(host).length === 1, 3_000, "the one live match");
      said.push(listed(host).join(","));
    });
    expect(said).toEqual(["Nothing under Off matches “github”.", "github"]);

    // Every skill live and none wanting: the Off and Needs setup tabs say so, in a sentence each.
    daemon([row("github"), row("deploy")]);
    const none: string[] = [];
    await renderPage("/agents/nouva/skills", async (host) => {
      await eventually(() => listed(host).length === 2, 3_000, "the two rows");
      for (const label of ["Off", "Needs setup"]) {
        press(host, label);
        await eventually(() => listed(host).length === 0, 3_000, `nothing under ${label}`);
        none.push(host.querySelector("p.text-center")?.textContent?.trim() ?? "");
      }
    });
    expect(none).toEqual(["Nothing is off: this agent reaches for every skill in the pool.", "Nothing waits on a program: every live skill has what it needs on this server."]);
  });

  test("a skill off for every agent has its switch off and locked, and its mark leads to where it is turned on", async () => {
    daemon();
    const posts = recordPosts({ "/agents/nouva/skills": { status: 200, body: { ok: true } } });
    const seen: { off?: unknown; mark?: unknown; own?: unknown } = {};
    let line = "";
    await renderPage("/agents/nouva/skills", async (host) => {
      await eventually(() => listed(host).length === 5, 3_000, "the five rows");
      const everywhere = switchOf(host, "android-adb")!;
      seen.off = { checked: everywhere.checked, disabled: everywhere.disabled, label: everywhere.getAttribute("aria-label") };
      const badge = [...host.querySelectorAll<HTMLElement>("ul > li .badge")].find((one) => one.textContent?.trim() === "Off for every agent")!;
      seen.mark = { tag: badge.tagName, href: badge.getAttribute("href") };
      // One switched off here alone is this agent's to switch back: off, and not locked.
      const here = switchOf(host, "device-mockup")!;
      seen.own = { checked: here.checked, disabled: here.disabled };
      here.click();
      await eventually(() => posts.posts.length > 0, 3_000, "the switch sent");
      line = [...host.querySelectorAll("span")].map((span) => span.textContent ?? "").find((text) => text.includes("Skills Workshop")) ?? "";
    });
    expect(seen.off).toEqual({ checked: false, disabled: true, label: "android-adb is off for every agent" });
    expect(seen.mark).toEqual({ tag: "A", href: "/dashboard/skills" });
    expect(seen.own).toEqual({ checked: false, disabled: false });
    expect(posts.posts.map((post) => post.body)).toEqual([{ changes: { "device-mockup": true } }]);
    expect(line).toStartWith("2 of 5 off. ");
  });
});

describe("an agent's skills that could not be read", () => {
  test("say the error, and nothing of an empty pool or of a role", async () => {
    daemon();
    answer({ "/agents/nouva/skills": { status: 500, body: { error: "the skills folder cannot be read" } } });
    let said = "";
    await renderPage("/agents/nouva/skills", async (host) => {
      await eventually(() => host.textContent!.includes("the skills folder cannot be read"), 3_000, "the error");
      said = host.textContent!;
    });
    expect(said).not.toContain("No skills yet");
    expect(said).not.toContain("Read only");
  });
});
