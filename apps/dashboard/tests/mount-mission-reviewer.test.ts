/**
 * A mission without the reviewer, wherever one is made or changed: the New mission form, a draft's form and an
 * automation's mission step. It is a choice only where there are checks, since with neither nothing would judge the
 * result; the daemon refuses that too, and a form that offered it would let a person meet the refusal.
 */

import { expect, test } from "bun:test";
import type { AutomationStep } from "@nouride/wire";
import { answer, buttons, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { TWO_AGENTS, automation, barButton, detail, field, flowDrawn, stepCard } from "./automation-fixtures.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const FIRST = (WIRE["/missions"] as { missions: Record<string, unknown>[] }).missions[0]!;
const OFFERED = "Skip the reviewer: the checks alone decide";
const NEEDED = "With no checks, the reviewer decides";

/** The choice as the form shows it: its words, whether it is ticked, and whether it can be. */
function choice(host: HTMLElement): { words: string; ticked: boolean; may: boolean } {
  const label = [...host.querySelectorAll("form label")].find((one) => [OFFERED, NEEDED].includes(one.textContent?.trim() ?? ""))!;
  const box = label.querySelector("input")!;
  return { words: label.textContent!.trim(), ticked: box.checked, may: !box.disabled };
}
const tick = (host: HTMLElement) => [...host.querySelectorAll("form label")].find((one) => one.textContent?.trim() === OFFERED)!.querySelector("input")!.click();
const labelled = <T extends HTMLElement>(host: HTMLElement, words: string, tag: string) => [...host.querySelectorAll("form label")].find((one) => one.querySelector("span")?.textContent === words)!.querySelector<T>(tag)!;

test("a new mission: offered once a check is typed, and gone again with the last check, whatever was ticked", async () => {
  const seen: ReturnType<typeof choice>[] = [];
  const criteria: boolean[] = [];
  let sent: unknown[] = [];
  await renderPage("/missions", async (host) => {
    press(host, "New mission");
    await eventually(() => buttons(host).includes("Start now"), 2_000, "the form");
    seen.push(choice(host));
    type(labelled<HTMLTextAreaElement>(host, "Checks", "textarea"), "bun test");
    await eventually(() => choice(host).may, 2_000, "the choice offered");
    tick(host);
    await eventually(() => choice(host).ticked, 2_000, "ticked");
    seen.push(choice(host));
    criteria.push(labelled<HTMLInputElement>(host, "Review criteria", "input").disabled);
    type(labelled<HTMLTextAreaElement>(host, "Checks", "textarea"), " ");
    await eventually(() => !choice(host).may, 2_000, "the choice gone");
    seen.push(choice(host));
    criteria.push(labelled<HTMLInputElement>(host, "Review criteria", "input").disabled);
    type(host.querySelector('textarea[placeholder^="Upgrade the API"]') as HTMLTextAreaElement, "Tidy the notes");
    await enabled(host, "Start now");
    const record = recordPosts({ "/missions": { status: 201, body: { mission: { ...FIRST, id: "msn_1" } } } });
    press(host, "Start now");
    await eventually(() => record.posts.length > 0, 2_000, "the mission made");
    record.restore();
    sent = record.posts.map((post) => post.body);
  });
  expect(seen).toEqual([
    { words: NEEDED, ticked: false, may: false },
    { words: OFFERED, ticked: true, may: true },
    { words: NEEDED, ticked: false, may: false },
  ]);
  // The words the reviewer goes by can be typed again once it is the reviewer who decides.
  expect(criteria).toEqual([true, false]);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ goal: "Tidy the notes" });
  expect(sent[0]).not.toHaveProperty("noReview");
});

test("a draft that skips the reviewer has it back when its last check is taken away, and that is sent", async () => {
  const shown = WIRE["/missions/msn_1"] as { mission: Record<string, unknown> };
  const draft = { ...shown.mission, status: "waiting", seen: "needs_you", waitKind: "accept", startedAt: null, checks: ["test -s RFC.md"], reviewOn: false, review: null };
  answer({ "/missions/msn_1": { status: 200, body: { ...shown, mission: draft } } });
  const seen: ReturnType<typeof choice>[] = [];
  const criteria: boolean[] = [];
  let sent: unknown[] = [];
  await renderPage("/missions/msn_1", async (host) => {
    await eventually(() => buttons(host).includes("Change the draft"), 2_000, "the draft's card");
    press(host, "Change the draft");
    await eventually(() => buttons(host).includes("Save the draft"), 2_000, "the form");
    seen.push(choice(host));
    criteria.push(labelled<HTMLInputElement>(host, "Review criteria", "input").disabled);
    type([...host.querySelectorAll("textarea")].find((area) => area.value === "test -s RFC.md")!, "");
    await eventually(() => !choice(host).may, 2_000, "the choice gone");
    seen.push(choice(host));
    criteria.push(labelled<HTMLInputElement>(host, "Review criteria", "input").disabled);
    type(labelled<HTMLInputElement>(host, "Review criteria", "input"), "It names every risk");
    await enabled(host, "Save the draft");
    const record = recordPosts({ "/missions/msn_1/edit": { status: 200, body: { mission: draft, changed: ["checks (0)", "a reviewer"] } } });
    press(host, "Save the draft");
    await eventually(() => record.posts.length > 0, 2_000, "the change");
    record.restore();
    sent = record.posts.map((post) => post.body);
  });
  expect(seen).toEqual([
    { words: OFFERED, ticked: true, may: true },
    { words: NEEDED, ticked: false, may: false },
  ]);
  expect(criteria).toEqual([true, false]);
  expect(sent).toEqual([{ checks: [], noReview: false, review: "It names every risk" }]);
});

test("an automation's mission step: no reviewer only where its runs have checks, and one saved with neither shows the reviewer it has", async () => {
  const step: AutomationStep = { id: "look", kind: "mission", goal: "Sum up the week's mail.", review: false };
  answer({ "/automations/cron_e": detail(automation({ payload: { kind: "steps", steps: [step] } })), ...TWO_AGENTS });
  const reviewer = (host: HTMLElement) => [...host.querySelectorAll("label")].find((one) => one.querySelector("span")?.textContent === "Reviewer")!.querySelector("select")!;
  const seen = (host: HTMLElement) => {
    const off = [...reviewer(host).options].find((option) => option.value === "off")!;
    return [reviewer(host).value, off.disabled, off.textContent];
  };
  const states: unknown[] = [];
  const sent: unknown[] = [];
  await renderPage("/automations/cron_e", async (host) => {
    await flowDrawn(host, 1);
    stepCard(host, "look").querySelector("button")!.click();
    await eventually(() => host.querySelector('[data-step-fields="look"]') !== null, 2_000, "the step's fields");
    states.push(seen(host));
    type(field(host, "Checks"), "test -s mail.md");
    await eventually(() => seen(host)[1] === false, 2_000, "no reviewer offered");
    reviewer(host).value = "off";
    reviewer(host).dispatchEvent(new Event("change", { bubbles: true }));
    await eventually(() => seen(host)[0] === "off", 2_000, "no reviewer picked");
    states.push(seen(host));
    const save = async () => {
      const record = recordPosts({ "/cron/cron_e": { status: 200, body: { job: automation({ payload: { kind: "steps", steps: [step] } }) } } });
      await eventually(() => barButton(host, "Save")?.disabled === false, 2_000, "Save offered");
      barButton(host, "Save")!.click();
      await eventually(() => record.posts.length > 0, 2_000, "the save");
      record.restore();
      sent.push((record.posts[0]!.body as { payload: { steps: unknown[] } }).payload);
    };
    await save();
  });
  expect(states).toEqual([
    ["goal", true, "No reviewer: only where a run has checks"],
    ["off", false, "No reviewer: the checks are the whole answer"],
  ]);
  expect(JSON.stringify(sent[0])).toContain('"checks":["test -s mail.md"],"review":false');
});
