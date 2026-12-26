/**
 * How many missions run at once, as the two pages that set it say it: an agent's own number has no most, and one the
 * server holds to fewer, or has no room for, is saved with a note of that and of where it is raised. A person set ten
 * and got four, and no page said why.
 */

import { expect, test } from "bun:test";
import type { AgentSummary, MissionSettings } from "@nouride/wire";
import { answer, enabled, press, recordPosts, renderPage, RESPONSES, type as typed, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

/** The daemon's answer of the limits, on a server with room for four and one agent at the number they share. */
const limits = (more: Partial<MissionSettings>): { status: number; body: unknown } => {
  const base = WIRE["/policy/missions"] as MissionSettings;
  return { status: 200, body: { ...base, room: 4, following: 1, ...more } };
};
/** nouva with a number of its own, or none. */
const agentWith = (missionsPerAgent: number | null) => {
  const status = RESPONSES["/status"] as { agents: AgentSummary[] };
  return { status: 200, body: { ...status, agents: status.agents.map((agent) => ({ ...agent, missionsPerAgent })) } };
};
const said = (host: HTMLElement) => host.querySelector("[data-mission-slots]")?.textContent?.trim() ?? null;
const numbers = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('input[type="number"]')];
/** The number under "At once" on an agent's Settings page, which holds other numbers beside it. */
const atOnce = (host: HTMLElement) => [...host.querySelectorAll("label")].find((label) => label.textContent?.trim() === "At once")?.querySelector("input") as HTMLInputElement;
/** Save, of the card that number is in: every card on that page has one. */
const save = (host: HTMLElement) => [...(atOnce(host).closest(".card, section")?.querySelectorAll("button") ?? [])].find((button) => button.textContent === "Save") as HTMLButtonElement;

const HELD = "This server runs at most 4 missions at once across every agent, as many as it has room for. To let more run, raise “On this server” under Limits on the Missions page.";

test("ten for one agent is saved, and its page says the server runs four, with a link to where that is raised", async () => {
  answer({ "/status": agentWith(2), "/policy/missions": limits({}) });
  await renderPage("/agents/nouva/settings", async (host, app) => {
    await eventually(() => atOnce(host)?.value === "2", 4_000, "the agent's own number");
    expect(said(host)).toBe("");
    const record = recordPosts();
    typed(atOnce(host), "10");
    await eventually(() => said(host) !== "", 2_000, "the note, as it is typed");
    expect(said(host)).toBe(HELD);
    expect(host.textContent).toContain("Up to 10 at once, each in a folder of its own.");
    save(host).click();
    await eventually(() => record.posts.length > 0, 2_000, "the save");
    record.restore();
    expect(record.posts).toEqual([{ path: "/agents/nouva/missions", body: { perAgent: 10 } }]);

    // Its link opens Limits, on the page and in the address.
    (host.querySelector("[data-mission-slots] a") as HTMLElement).click();
    await eventually(() => app.location().endsWith("/missions") && numbers(host).length === 5, 4_000, "the limits, open");
    expect(app.search()).toEqual({ tab: "limits" });
  });
});

test("a number that is not a whole one from 1 up is not saved, and says nothing of the server", async () => {
  answer({ "/status": agentWith(10), "/policy/missions": limits({}) });
  await renderPage("/agents/nouva/settings", async (host) => {
    await eventually(() => said(host) === HELD, 4_000, "the note of the number it has");
    for (const wrong of ["0", "1.5", "-1", ""]) {
      typed(atOnce(host), wrong);
      await eventually(() => host.textContent?.includes("A whole number, 1 or more.") === true, 2_000, `${wrong} refused`);
      expect([save(host).disabled, said(host), atOnce(host).max]).toEqual([true, "", ""]);
      typed(atOnce(host), "11");
      await eventually(() => !save(host).disabled, 2_000, "a number that is");
    }
  });
});

test("an agent that follows the number they share is told of that one", async () => {
  answer({ "/status": agentWith(null), "/policy/missions": limits({ perAgent: 6, auto: false, maxRunning: 5 }) });
  await renderPage("/agents/nouva/settings", async (host) => {
    await eventually(() => said(host) !== null && said(host) !== "", 4_000, "the note");
    expect(said(host)).toBe("This server runs at most 5 missions at once across every agent. To let more run, raise “On this server” under Limits on the Missions page. It has room for about 4: with more it can get slow or run out of memory.");
  });
});

test("Limits takes ten for an agent and ten for the server in one save, and says what that can cost", async () => {
  answer({ "/policy/missions": limits({}) });
  await renderPage("/missions?tab=limits", async (host) => {
    await eventually(() => numbers(host).length === 5, 4_000, "the limits, open from the address");
    expect(said(host)).toBe("");
    const [each, server] = numbers(host) as [HTMLInputElement, HTMLInputElement];
    typed(each, "10");
    await eventually(() => said(host) !== "", 2_000, "the note of the agents' number");
    expect(said(host)).toBe("This server runs at most 4 missions at once across every agent, as many as it has room for. To let more run, raise “On this server”.");
    expect([each.max, server.max]).toEqual(["", "10"]);
    typed(server, "10");
    await eventually(() => said(host)?.startsWith("This server has room for about 4") === true, 2_000, "the note of the server's");
    expect(said(host)).toBe("This server has room for about 4 missions at once. With more it can get slow or run out of memory.");
    const record = recordPosts();
    await enabled(host, "Save");
    press(host, "Save");
    await eventually(() => record.posts.length > 0, 2_000, "the save");
    record.restore();
    expect(record.posts).toEqual([{ path: "/policy/missions", body: { perAgent: 10, maxRunning: 10 } }]);
  });
});

test("0 and 1.5 for an agent are held back on Limits too", async () => {
  answer({ "/policy/missions": limits({}) });
  await renderPage("/missions?tab=limits", async (host) => {
    await eventually(() => numbers(host).length === 5, 4_000, "the limits, open from the address");
    const saves = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Save") as HTMLButtonElement;
    for (const wrong of ["0", "1.5"]) {
      typed(numbers(host)[0]!, wrong);
      await eventually(() => numbers(host)[0]!.getAttribute("aria-invalid") === "true", 2_000, `${wrong} refused`);
      expect([saves().disabled, said(host)]).toEqual([true, ""]);
      typed(numbers(host)[0]!, "3");
      await eventually(() => !saves().disabled, 2_000, "a number that is");
    }
  });
});

/** What a phone is not drawn: Tailwind's own class for it, since a test's page has no stylesheet. */
const onAPhone = (button: HTMLElement) => !button.className.split(" ").includes("max-sm:hidden");

test("on a phone Limits are not offered, but the ones a link opened can be closed", async () => {
  answer({ "/policy/missions": limits({}) });
  const limitsButton = (host: HTMLElement) => [...host.querySelectorAll("button")].find((button) => /^(Close limits|Limits)$/.test(button.textContent?.trim() ?? "")) as HTMLElement;
  await renderPage("/missions?tab=limits", async (host) => {
    await eventually(() => numbers(host).length === 5, 4_000, "the limits, open from the address");
    expect([limitsButton(host).textContent, onAPhone(limitsButton(host))]).toEqual(["Close limits", true]);
    limitsButton(host).click();
    await eventually(() => numbers(host).length === 0, 2_000, "the limits, closed");
    expect([limitsButton(host).textContent, onAPhone(limitsButton(host))]).toEqual(["Limits", false]);
  });
  // The page with no such link opens as it did.
  await renderPage("/missions", async (host) => {
    await eventually(() => limitsButton(host) !== undefined, 2_000, "the page");
    expect([numbers(host).length, limitsButton(host).textContent]).toEqual([0, "Limits"]);
  });
});
