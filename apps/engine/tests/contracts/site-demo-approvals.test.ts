/**
 * The Approvals page's demo: what it shows an agent ask, and when, is what an agent asks.
 *
 * The page is static, so the demo has the product's words and its rules once more. A reader who learns from it that a
 * force push asks at `balanced`, where it does not, was told wrong about the one thing the page is for. So the policy
 * decides each command here at each level, and the engine writes each question, its buttons and its settled line.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { skipsApproval } from "@nouride/policy";
import { adminOnly, type ApprovalLevel, type ApprovalRequest, type HardlineClass, type ToolContext } from "@nouride/shared";
import { approvalPrompt, approvalSettledLine } from "@/commons/notify.ts";
import { approvalButtons, approvalPressed } from "@/modules/tools/approval-prompts.ts";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { leavePage, type Locale, openPage, ROOT, site, wordsOf } from "./site-demo/page.ts";

type Task = "tests" | "nginx" | "push" | "disk";
type Answer = "once" | "always" | "deny" | "late";
type Asked = { tool: "exec" | "nouride"; command: string; asksAt: ApprovalLevel[]; grantable: boolean; admin?: boolean; reason: string };
type State = { task: Task; level: ApprovalLevel; answer: Answer | null; granted: boolean };
type Words = { tasks: Record<Task, Record<"ask" | "ran" | "not", string>>; levels: Record<ApprovalLevel, string>; why: Record<string, string>; you: string };
const demo = await site<{
  AGENT: string;
  PERSON: string;
  REQUEST: string;
  START: State;
  TASKS: Record<Task, Asked>;
  buttonsFor: (asked: Asked) => { press: string; label: string; tone?: string }[];
  chatMarkup: (state: State, words: Words) => string;
  openApprovals: (root: unknown) => void;
  promptText: (asked: Asked) => string;
  settledText: (asked: Asked, answer: Answer) => string;
  whyOf: (state: State) => string;
  whySaid: (state: State, words: Words) => string;
}>("demos/approvals.mjs");
const { AGENT, PERSON, REQUEST, START, TASKS } = demo;
const LEVELS: ApprovalLevel[] = ["careful", "balanced", "trusted"];
const TASK_NAMES = Object.keys(TASKS) as Task[];

/** The two tools an agent runs a command with, as the engine makes them. */
const exec = createExecTool({ timeoutMs: 1000, maxOutputBytes: 1000, blocked: [], policy: { blocked: [] } });
const TOOLS = { exec, nouride: createNourideCliTool({ exec, installDir: ROOT, command: "nouride" }) };
const CTX = { agentId: AGENT, workspaceDir: ROOT, workspaceRoots: [ROOT], signal: new AbortController().signal } as ToolContext;
/** The call an agent makes for it, and what the tool's own gate says of a command nobody has granted. */
function called({ tool, command }: Pick<Asked, "tool" | "command">) {
  const argv = command.split(" ");
  const params: Record<string, unknown> = tool === "exec" ? { command: argv } : { args: argv.slice(1) };
  const outcome = TOOLS[tool].gate!(params, CTX) as { action: string; grantable?: boolean; reason?: string; hardlineClass?: HardlineClass };
  const preview = TOOLS[tool].preview?.(params, CTX);
  const request = { id: REQUEST, agentId: AGENT, tool, params, ...(preview ? { preview } : {}), ...(outcome.hardlineClass ? { hardlineClass: outcome.hardlineClass } : {}) } as ApprovalRequest;
  return { outcome, request };
}

describe("what it shows is the product's", () => {
  test("each command asks at the levels it asks at, and says why in the policy's words", () => {
    for (const task of TASK_NAMES) {
      const { tool, command, asksAt, grantable, reason } = TASKS[task];
      const { outcome } = called(TASKS[task]);
      const asks = outcome.action === "ask" ? LEVELS.filter((level) => !skipsApproval(level, outcome.hardlineClass)) : [];
      expect([task, outcome.action === "refuse", asks]).toEqual([task, false, asksAt]);
      if (outcome.action === "ask") expect({ task, grantable: outcome.grantable, reason: outcome.reason }).toEqual({ task, grantable, reason });
      // Nouride's own command line is its tool's: `exec` sends an agent there (`viaNourideTool` in `tools/registry.ts`).
      expect([task, tool]).toEqual([task, command.startsWith("nouride ") ? "nouride" : "exec"]);
    }
    // Between them they show each thing there is to see: all three buttons, two, a level that lets it by, and no question.
    expect(TASK_NAMES.map((task) => [TASKS[task].asksAt.length, TASKS[task].grantable])).toEqual([
      [1, true],
      [2, false],
      [1, false],
      [0, false],
    ]);
  });

  test("the question, its buttons and the line that takes its place are the engine's, to the letter", () => {
    for (const asked of TASK_NAMES.map((task) => TASKS[task]).filter(({ asksAt }) => asksAt.length)) {
      const { request } = called(asked);
      const { grantable, reason } = asked;
      expect(demo.promptText(asked)).toBe(approvalPrompt({ request, grantable, reason, ...(adminOnly(request) ? { adminOnly: true } : {}) }, { buttons: true }));
      const buttons = approvalButtons({ grantable, request });
      const tones = { positive: "yes", negative: "no" } as const;
      expect(demo.buttonsFor(asked)).toEqual(buttons.map(({ label, data, style }) => ({ press: data.split(":")[1]!, label, ...(style ? { tone: tones[style as keyof typeof tones] } : {}) })));
      for (const [answer, status, decision] of [["once", "approved", "allow-once"], ["always", "approved", "allow-always"], ["deny", "denied", "deny"]] as const) {
        if (answer === "always" && !grantable) continue;
        expect(approvalPressed(`approval:${answer}:${REQUEST}`)?.decision).toBe(decision);
        expect(demo.settledText(asked, answer)).toBe(approvalSettledLine({ ...request, status, decision, grantable, resolvedBy: "x", reason }, PERSON));
      }
      expect(demo.settledText(asked, "late")).toBe(approvalSettledLine({ ...request, status: "expired", grantable, resolvedBy: "timeout", reason }));
    }
  });

  test("a new agent starts at the level that says so, in both languages", async () => {
    expect(readFileSync(join(ROOT, "apps/engine/src/modules/setup/service.ts"), "utf8")).toContain(`'approvals = "balanced"',`);
    for (const [locale, said] of [["en", "A new agent starts here."], ["id", "Agent baru mulai dari sini."]] as const) {
      const { levels } = await wordsOf<Words>("approvals", locale);
      expect(LEVELS.filter((level) => levels[level].includes(said))).toEqual(["balanced"]);
      // And at the one that asks almost nothing, where it is not set.
      expect(LEVELS.filter((level) => levels[level].includes("`/approvals trusted`"))).toEqual(["trusted"]);
    }
    expect(readFileSync(join(ROOT, "apps/engine/src/modules/hooks/builtins/approvals.ts"), "utf8")).toContain('"`trusted` cannot be set from a chat message."');
  });

  test("what it says still asks at that level does", () => {
    // System packages, the settings of Nouride itself, who gets in, a secret.
    const named: HardlineClass[] = ["system-packages", "config", "setting", "admin-setting", "access", "people", "secret", "credential-out"];
    expect(named.filter((one) => skipsApproval("balanced", one))).toEqual([]);
    // Not "whatever changes the machine": a folder deleted for good or a cluster taken down does not ask there.
    expect((["delete", "teardown"] as HardlineClass[]).map((one) => skipsApproval("balanced", one))).toEqual([true, true]);
  });
});

describe("what comes of an answer", () => {
  const at = (state: Partial<State>) => demo.whyOf({ ...START, ...state });

  test("it opens on a question with every answer there is", () => {
    expect([at({}), demo.buttonsFor(TASKS[START.task]).length]).toEqual(["asks", 3]);
  });

  test("Always is for one exact command, and only at a level that asks", () => {
    expect([at({ granted: true }), at({ granted: true, level: "balanced" })]).toEqual(["granted", "level"]);
    expect([at({ granted: true, task: "nginx" }), at({ granted: true, task: "push" })]).toEqual(["asks", "asks"]);
  });

  test("a command that only looks never asks", () => {
    expect(LEVELS.map((level) => at({ task: "disk", level }))).toEqual(["looks", "looks", "looks"]);
  });

  test("both languages have words for each of them, and nothing is left unfilled", async () => {
    for (const locale of ["en", "id"] as Locale[]) {
      const words = await wordsOf<Words>("approvals", locale);
      for (const task of TASK_NAMES) {
        for (const level of LEVELS) {
          for (const answer of [null, "once", "always", "deny", "late"] as const) {
            for (const granted of [false, true]) {
              const state = { task, level, answer, granted };
              const said = demo.whySaid(state, words) + demo.chatMarkup(state, words);
              expect([locale, state, /undefined|\{\w+\}/.test(said)]).toEqual([locale, state, false]);
            }
          }
        }
      }
    }
  });
});

describe("the demo on its page", () => {
  afterEach(leavePage);
  const radios = (name: string, values: string[], checked: string) => values.map((value) => `<input type="radio" name="demo-${name}" value="${value}"${value === checked ? " checked" : ""}>`).join("");
  async function page(locale: Locale = "en") {
    const words = await wordsOf<Words>("approvals", locale);
    const body = `${radios("task", TASK_NAMES, START.task)}${radios("level", LEVELS, START.level)}<p data-level-says></p><ol data-chat tabindex="-1">${demo.chatMarkup(START, words)}</ol><p data-why></p>
      <button data-late>late</button><button data-again hidden>again</button><button data-revoke hidden>revoke</button>`;
    const at = await openPage("approvals", body, { words });
    demo.openApprovals(at.root);
    return {
      ...at,
      words,
      pick: (value: string) => at.set(at.find(`[value="${value}"]`), { checked: true }),
      press: (label: string) => at.all("button").find((button) => button.textContent === label && !button.hidden)!.click(),
      chat: () => at.all("[data-chat] .demo-said").map((said) => said.textContent),
      why: () => at.find("[data-why]").textContent,
      shown: () => at.all("button").filter((button) => !button.hidden).map((button) => button.textContent),
      focused: () => at.window.document.activeElement?.textContent,
    };
  }

  test("a yes for good is kept, and can be taken back", async () => {
    const at = await page();
    expect(at.shown()).toEqual(["Approve", "Always", "Deny", "late"]);
    at.press("Always");
    expect(at.chat().slice(1)).toEqual(["✅ Approved for good by Mira: Nouva may run exec, and is not asked again for itnpm test", at.words.tasks.tests.ran]);
    expect([at.shown(), at.focused(), at.cheers()]).toEqual([["again"], "again", 1]);
    at.press("again");
    // No question this time: the answer comes at once.
    expect([at.chat(), at.shown(), at.focused()]).toEqual([[at.words.tasks.tests.ask, at.words.tasks.tests.ran], ["revoke"], "revoke"]);
    at.press("revoke");
    expect([at.shown(), at.focused()]).toEqual([["Approve", "Always", "Deny", "late"], "Approve"]);
    expect(at.cheers()).toBe(1);
  });

  test("a no, and nothing said, both leave it undone, and a yes for once asks again", async () => {
    const at = await page("id");
    for (const [press, answer] of [["Deny", "deny"], ["late", "late"]] as const) {
      at.press(press);
      expect(at.chat().at(-1)).toBe(at.words.tasks.tests.not);
      expect(at.why()).toBe(at.words.why[answer]!.replace("{command}", "npm test").replaceAll("`", ""));
      at.press("again");
    }
    at.press("Approve");
    expect(at.chat().at(-1)).toBe(at.words.tasks.tests.ran);
    at.press("again");
    expect(at.shown()).toEqual(["Approve", "Always", "Deny", "late"]);
  });

  test("another task or level is another question, and what is said to a screen reader has no marks in it", async () => {
    const at = await page();
    at.press("Approve");
    at.pick("nginx");
    expect([at.shown(), at.chat().length]).toEqual([["Approve", "Deny", "late"], 2]);
    at.pick("trusted");
    expect([at.shown(), at.chat().at(-1)]).toEqual([[], at.words.tasks.nginx.ran]);
    expect(at.find("[data-level-says]").textContent).toBe(at.words.levels.trusted.replaceAll("`", ""));
    expect(at.find("[data-live]").textContent).toBe("nouride pkg install nginx ran at once: at trusted, this does not ask.");
  });

  test("what the page has before a script runs is what the script draws first", async () => {
    const at = await page();
    const before = at.find("[data-live]");
    before.innerHTML = demo.chatMarkup(START, at.words);
    expect(at.find("[data-chat]").innerHTML).toBe(before.innerHTML);
  });
});
