/**
 * How it runs, on an agent's Brain: Save sends what was changed on the page. A field changed and put back was still
 * sent, over a change somebody else had made to it meanwhile.
 */

import { expect, test } from "bun:test";
import type { AgentCli, AgentSummary } from "@nouride/wire";
import { answer, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const STATUS = WIRE["/status"] as { agents: AgentSummary[] };
const BRAIN = { cli: "claude-code", profile: "default", permissions: "folder", model: null, models: [], effort: null, efforts: [], effortChoices: ["low", "medium", "high"], effortDefault: null, unavailable: null } as unknown as AgentCli;
const PAGE = {
  "/status": ok({ ...STATUS, agents: [{ ...STATUS.agents[0]!, external: { cli: "claude-code", profile: "default", name: "Claude Code" } }] }),
  "/cli-accounts": ok({ clis: [{ id: "claude-code", name: "Claude Code", installed: true, install: "", shared: false, canLogin: true, installs: true, accounts: [{ name: "default", signedIn: true, agents: [] }] }] }),
  "/external-clis/claude-code/job": ok({ job: null }),
  "/external-clis": ok({ clis: [{ id: "claude-code", name: "Claude Code", installed: true, install: "", experimental: false }] }),
  "/agents/nouva/cli/profiles": ok({ profiles: [{ name: "default", inUse: true, signedIn: true, reason: null }], separate: false, models: [] }),
};

test("a field put back as it was is not sent", async () => {
  answer({ ...PAGE, "/agents/nouva/cli": ok(BRAIN) });
  const record = recordPosts({ "/agents/nouva/cli": ok({ ok: true }) });
  try {
    await renderPage("/agents/nouva/brain", async (host, app) => {
      const radios = () => [...host.querySelectorAll<HTMLInputElement>('input[name="preset"]')];
      radios()[2]!.click();
      await eventually(() => radios()[2]!.checked, 2_000, "picked");
      radios()[0]!.click();
      await eventually(() => radios()[0]!.checked, 2_000, "put back");
      // Somebody else changes it meanwhile.
      answer({ ...PAGE, "/agents/nouva/cli": ok({ ...BRAIN, permissions: "risky" }) });
      await app.queryClient.invalidateQueries();
      await eventually(() => radios()[1]!.checked, 3_000, "their change drawn");
      press(host.querySelector<HTMLElement>("[data-how-it-runs]")!, "Save");
      await eventually(() => host.textContent!.includes("Saved."), 3_000, "saved");
      expect(radios()[1]!.checked).toBe(true);
    });
  } finally {
    record.restore();
  }
  expect(record.posts.filter((post) => post.path === "/agents/nouva/cli").map((post) => post.body)).toEqual([{}]);
});

test("a model typed and put back as it was follows what somebody else sets meanwhile", async () => {
  const on = (model: string) => ({ "/status": ok({ ...STATUS, agents: [{ ...STATUS.agents[0]!, model }] }) });
  answer(on("model-a"));
  await renderPage("/agents/nouva/brain", async (host, app) => {
    const field = () => host.querySelector<HTMLInputElement>('form[data-how-it-runs] input[role="combobox"]')!;
    await eventually(() => field()?.value === "model-a", 3_000, "the form");
    field().focus();
    type(field(), "model-b");
    await eventually(() => field().value === "model-b", 2_000, "typed");
    type(field(), "model-a");
    await eventually(() => field().value === "model-a", 2_000, "put back");
    // Left, as a person leaves a field: it then shows what the form holds.
    field().blur();
    answer(on("model-c"));
    await app.queryClient.invalidateQueries();
    await eventually(() => field().value === "model-c", 3_000, "their change drawn");
  });
});
