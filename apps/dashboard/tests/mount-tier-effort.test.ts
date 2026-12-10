/**
 * Each tier's effort on an agent's Model tab (`AgentModelTiers`): under each tier's model, a level or Inherit, with
 * what it inherits named; a pick is sent as that tier's effort, and a level the daemon refuses (one its coding CLI does
 * not offer) is said under the form with the reason the daemon gave.
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, enabled, press, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const status = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const TIERS = {
  small: { own: null, inherits: "test-model", effort: { own: "low", inherits: "medium" } },
  high: { own: null, inherits: "test-model", effort: { own: null, inherits: "medium" } },
};
const withTiers = () => answer({ "/status": { status: 200, body: { ...status, agents: status.agents.map((agent) => ({ ...agent, tiers: TIERS })) } } });
const select = (host: HTMLElement, tier: string) => host.querySelector<HTMLSelectElement>(`select[data-tier-effort="${tier}"]`)!;
const pick = (element: HTMLSelectElement, value: string) => {
  element.value = value;
  element.dispatchEvent(new dom.Event("change", { bubbles: true }) as unknown as Event);
};

describe("a tier's effort on an agent's Model tab", () => {
  test("each tier shows its own or Inherit with what it inherits, and a pick is sent as that tier's effort", async () => {
    withTiers();
    const seen = { small: "", high: "", inherit: "" };
    let sent: { path: string; body: unknown }[] = [];
    await renderPage("/agents/nouva/model", async (host) => {
      await eventually(() => host.querySelector("select[data-tier-effort]") !== null, 3_000, "the efforts");
      seen.small = select(host, "small").value;
      seen.high = select(host, "high").value;
      seen.inherit = select(host, "high").options[0]?.textContent ?? "";
      const record = recordPosts({ "/agents/nouva/tiers": { status: 200, body: { ok: true } } });
      pick(select(host, "high"), "xhigh");
      await enabled(host, "Save Tiers");
      press(host, "Save Tiers");
      await eventually(() => record.posts.length > 0, 2_000, "the save");
      record.restore();
      sent = record.posts;
    });
    expect(seen).toEqual({ small: "low", high: "", inherit: "Inherit (medium)" });
    // The tier picked, and nothing else: the models and the small tier's effort are left as they are.
    expect(sent).toEqual([{ path: "/agents/nouva/tiers", body: { highEffort: "xhigh" } }]);
  });

  test("Inherit takes the tier's own away; a refused level is said with the daemon's reason", async () => {
    withTiers();
    let sent: unknown[] = [];
    let said = "";
    await renderPage("/agents/nouva/model", async (host) => {
      await eventually(() => host.querySelector("select[data-tier-effort]") !== null, 3_000, "the efforts");
      const record = recordPosts({ "/agents/nouva/tiers": { status: 400, body: { error: "highEffort: its CLI does not offer `max`", plain: "max is not offered for the model it is on: it offers low, medium, high, xhigh." } } });
      pick(select(host, "small"), "");
      pick(select(host, "high"), "max");
      await enabled(host, "Save Tiers");
      press(host, "Save Tiers");
      await eventually(() => host.textContent?.includes("max is not offered") === true, 2_000, "the reason");
      said = host.textContent ?? "";
      record.restore();
      sent = record.posts.map((post) => post.body);
    });
    expect(sent).toEqual([{ smallEffort: null, highEffort: "max" }]);
    expect(said).toContain("max is not offered for the model it is on: it offers low, medium, high, xhigh.");
  });
});
