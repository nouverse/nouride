/**
 * A coding CLI's agent on the Skills page (0.8.13): Kuro, Nix and Nox wore a yellow "!" on the `nouride` skill, telling
 * the person to add a tool no coding CLI was given. Such a skill is not theirs: a quiet mark with why. An agent that
 * lacks a tool it can be given still gets the warning, saying where the tool is switched on. And the row's count is
 * its ticks: it read "7/7 on" beside three agents marked as not given the skill. In a file of its own over the shared
 * harness (`mount-harness.ts`).
 */

import { expect, test } from "bun:test";
import { overrides, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const row = (id: string, displayName: string, extra: Record<string, unknown> = {}) => ({ id, displayName, enabled: true, decided: false, missingTools: [], offered: !extra.notForCli, ...extra });

test("never given a tool the skill needs: a quiet mark, not a yellow \"!\" to fix; lacking one it can be given: where to switch it on", async () => {
  const updater = {
    name: "updater", description: "Update Nouride itself", scope: "builtin", path: "/srv/nouride/skills/updater/SKILL.md", requires: [], missing: [],
    needsTools: ["update", "nouride"], offGlobally: false, lastUsedAt: null,
    agents: [row("nouva", "Nouva"), row("kuro", "Kuro", { notForCli: ["update"] }), row("nero", "Nero", { missingTools: ["nouride"] }), row("nix", "Nix", { missingTools: ["nouride", "send_file"], offered: false })],
  };
  overrides["/skills/catalog"] = { status: 200, body: { skills: [updater], software: {}, poolDir: "/srv/skills", editable: true } };
  const html = await renderPage("/skills", async (host) => {
    ([...host.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.includes("Live")) as HTMLElement).click();
    await eventually(() => (host.textContent ?? "").includes("Update Nouride itself"), 2_000, "the Live list");
  });
  expect(html).toContain('title="Kuro answers through a coding CLI, which is never given update: this skill is not given to it."');
  expect(html).toContain("On for Nero, but Nero does not have nouride, which this skill needs, so it cannot use it. Switch that tool on under Tools in Nero's settings, or switch the skill off here.");
  expect(html).toContain("On for Nix, but Nix does not have nouride, send_file, which this skill needs, so it cannot use it. Switch those tools on under Tools in Nix's settings, or switch the skill off here.");
  expect(html).not.toContain("On for Kuro, but");
});

test("the row counts its ticks: an agent's switch on without a tool the skill needs is not one", async () => {
  // Four switches on, one tick: Kuro is never given a tool it needs, Nero and Nix each lack one.
  const row4 = {
    name: "updater", description: "Update Nouride itself", scope: "builtin", path: "/srv/nouride/skills/updater/SKILL.md", requires: [], missing: [],
    needsTools: ["update", "nouride"], offGlobally: false, lastUsedAt: null,
    agents: [row("nouva", "Nouva"), row("kuro", "Kuro", { notForCli: ["update"] }), row("nero", "Nero", { missingTools: ["nouride"] }), row("nix", "Nix", { missingTools: ["nouride"], offered: false }), row("nox", "Nox", { enabled: false, offered: false })],
  };
  overrides["/skills/catalog"] = { status: 200, body: { skills: [row4], software: {}, poolDir: "/srv/skills", editable: true } };
  let count = "";
  let ticks = 0;
  await renderPage("/skills", async (host) => {
    ([...host.querySelectorAll('[role="tab"]')].find((el) => el.textContent?.includes("Live")) as HTMLElement).click();
    await eventually(() => (host.textContent ?? "").includes("Update Nouride itself"), 2_000, "the Live list");
    count = host.querySelector('li div[title="The agents whose own switch is on, with every tool this skill needs."]')?.textContent?.trim() ?? "";
    ticks = [...host.querySelectorAll("li button.badge")].filter((chip) => chip.textContent?.trim().startsWith("✓")).length;
  });
  expect([count, ticks]).toEqual(["1/5 on", 1]);
});
