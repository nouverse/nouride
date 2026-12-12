/**
 * A saved secret given to an agent's commands from its row on the Secrets page, and taken back (`GivenTo`).
 *
 * The menu an orchestrator once asked its person to press, when it did not exist: a key already saved here reached an
 * agent's commands only where that agent had kept it itself, or somebody edited the agent's settings file by hand.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { eventually } from "./wait.ts";
import { useBorrowedGlobals } from "./borrowed-globals.ts";

const GLOBALS = ["window", "document", "navigator", "localStorage", "HTMLElement", "Element", "Node", "HTMLInputElement", "Event", "InputEvent"] as const;
let dom: Window;
const borrow = useBorrowedGlobals();
const mounted: (() => void)[] = [];

beforeAll(() => {
  dom = new Window({ url: "http://localhost/dashboard/secrets" });
  borrow(dom, GLOBALS);
});

afterEach(() => {
  for (const unmount of mounted.splice(0)) unmount();
});

/** Words a person who is not technical would trip on: the file, the table, the command line. */
const TECHNICAL = /daemon|config|exec_secrets|toml|environment|nouride secret|\*/i;

const base = { name: "nougate_nix", origin: "store", shadowed: false, fields: {} };

async function row(entry: object, admin = true, refusal: string | null = null) {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { SecretRow } = await import("@/modules/secrets/components/SecretRow");
  const given: { agent: string; commands: string[] }[] = [];
  const taken: string[] = [];
  const host = dom.document.createElement("div") as unknown as HTMLElement;
  dom.document.body.appendChild(host as never);
  const root = createRoot(host);
  root.render(
    React.createElement(SecretRow, {
      entry: entry as never,
      admin,
      busy: false,
      onReplace: () => {},
      onDelete: () => {},
      onSaveFields: async () => true,
      agents: ["nouva", "nix", "nexa"],
      onGive: async (agent: string, commands: string[]) => (given.push({ agent, commands }), refusal),
      onTake: (agent: string) => void taken.push(agent),
    }),
  );
  mounted.push(() => root.unmount());
  await eventually(() => (host.textContent ?? "").includes("nougate_nix"));
  return { host, given, taken };
}

const button = (host: HTMLElement, text: string) => [...host.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === text) as HTMLButtonElement | undefined;

function type(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
  setter?.call(input, text);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }) as never);
}

describe("which commands, in words", () => {
  test("every command or the programs named; a typed list split on commas and spaces, each once", async () => {
    const { commandsFrom, commandsWords, usesBesideAgents } = await import("@/modules/secrets/components/GivenTo");
    expect(commandsWords(["*"])).toBe("every command");
    expect(commandsWords(["curl", "gh"])).toBe("only curl, gh");
    expect(commandsFrom(" curl, bun  curl,,gh ")).toEqual(["curl", "bun", "gh"]);
    expect(usesBesideAgents({ usedBy: ["provider nougate", "agent nix's commands", "agent nouva's commands"], givenTo: [{ agent: "nix", commands: ["*"] }] })).toEqual([
      "provider nougate",
      "agent nouva's commands",
    ]);
  });
});

describe("a secret's agents, in its row", () => {
  test("each agent it is given to, with which commands, said once: not again under Needed by", async () => {
    const { host } = await row({ ...base, usedBy: ["provider nougate", "agent nix's commands", "agent nouva's commands"], givenTo: [{ agent: "nix", commands: ["*"] }, { agent: "nouva", commands: ["curl", "gh"] }] });
    expect(host.querySelector('[data-given-agent="nix"]')?.textContent).toContain("nix· every command");
    expect(host.querySelector('[data-given-agent="nouva"]')?.textContent).toContain("nouva· only curl, gh");
    const needed = [...host.querySelectorAll("p")].find((p) => (p.textContent ?? "").startsWith("Needed by"))?.textContent;
    expect(needed).toBe("Needed by AI provider nougate");
    expect(host.querySelector("[data-given]")?.textContent ?? "").not.toMatch(TECHNICAL);
  });

  test("given to some programs: the agent and its programs are what is handed on; the form closes", async () => {
    const { host, given } = await row({ ...base, usedBy: [] });
    expect(host.textContent).toContain("Nothing in your settings uses this name.");
    button(host, "Give to an agent")!.click();
    await eventually(() => host.querySelector("[data-give-form]") !== null);
    const form = host.querySelector("[data-give-form]")!;
    expect(form.textContent ?? "").not.toMatch(TECHNICAL);
    const select = form.querySelector("select") as unknown as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toEqual(["nouva", "nix", "nexa"]);
    select.value = "nix";
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }) as never);
    const [, some] = [...form.querySelectorAll('input[type="radio"]')] as unknown as HTMLInputElement[];
    some!.click();
    await eventually(() => form.querySelector("input.input") !== null);
    // Nothing typed yet: nothing to give.
    expect(button(host, "Give")!.disabled).toBe(true);
    type(form.querySelector("input.input") as unknown as HTMLInputElement, "curl, gh");
    await eventually(() => !button(host, "Give")!.disabled);
    button(host, "Give")!.click();
    await eventually(() => given.length === 1);
    expect(given).toEqual([{ agent: "nix", commands: ["curl", "gh"] }]);
    await eventually(() => host.querySelector("[data-give-form]") === null);
  });

  test("every command is no programs named; an agent that has it is offered a change, saying what it has now", async () => {
    const { host, given } = await row({ ...base, usedBy: ["agent nouva's commands"], givenTo: [{ agent: "nouva", commands: ["curl"] }] });
    button(host, "Give to an agent")!.click();
    await eventually(() => host.querySelector("[data-give-form]") !== null);
    const form = host.querySelector("[data-give-form]")!;
    // The first agent it is not given to yet is the one picked.
    expect((form.querySelector("select") as unknown as HTMLSelectElement).value).toBe("nix");
    const select = form.querySelector("select") as unknown as HTMLSelectElement;
    select.value = "nouva";
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }) as never);
    await eventually(() => button(host, "Change") !== undefined);
    expect(form.textContent).toContain("nouva has it now for only curl; this replaces that.");
    // Programs typed, then every command chosen after all: what was typed is not what is given.
    const [every, some] = [...form.querySelectorAll('input[type="radio"]')] as unknown as HTMLInputElement[];
    some!.click();
    await eventually(() => form.querySelector("input.input") !== null);
    type(form.querySelector("input.input") as unknown as HTMLInputElement, "curl, gh");
    every!.click();
    await eventually(() => form.querySelector("input.input") === null);
    button(host, "Change")!.click();
    await eventually(() => given.length === 1);
    expect(given).toEqual([{ agent: "nouva", commands: [] }]);
  });

  test("a refused Give is said in the form, beside its button, and the form stays; typing again clears it", async () => {
    const why = "That program runs whatever it is given, so it is the same as every command. Choose every command, or name the program that needs it.";
    const { host, given } = await row({ ...base, usedBy: [] }, true, why);
    button(host, "Give to an agent")!.click();
    await eventually(() => host.querySelector("[data-give-form]") !== null);
    const form = host.querySelector("[data-give-form]")!;
    (form.querySelectorAll('input[type="radio"]')[1] as unknown as HTMLInputElement).click();
    await eventually(() => form.querySelector("input.input") !== null);
    type(form.querySelector("input.input") as unknown as HTMLInputElement, "bash");
    await eventually(() => !button(host, "Give")!.disabled);
    button(host, "Give")!.click();
    await eventually(() => form.querySelector("[data-give-refused]") !== null);
    expect(given).toEqual([{ agent: "nouva", commands: ["bash"] }]);
    expect(form.querySelector("[data-give-refused]")?.textContent).toBe(why);
    expect(host.querySelector("[data-give-form]")).not.toBeNull();
    type(form.querySelector("input.input") as unknown as HTMLInputElement, "gh");
    await eventually(() => form.querySelector("[data-give-refused]") === null);
  });

  test("taken back from its chip; a secret that is not set offers no giving, and somebody who is no admin changes nothing", async () => {
    const admin = await row({ ...base, usedBy: ["agent nouva's commands"], givenTo: [{ agent: "nouva", commands: ["*"] }] });
    (admin.host.querySelector('[aria-label="Take nougate_nix from nouva"]') as HTMLButtonElement).click();
    expect(admin.taken).toEqual(["nouva"]);
    const missing = await row({ ...base, origin: "missing", usedBy: ["provider nougate"] });
    expect(button(missing.host, "Give to an agent")).toBeUndefined();
    expect(missing.host.querySelector("[data-given]")).toBeNull();
    const viewer = await row({ ...base, usedBy: ["agent nouva's commands"], givenTo: [{ agent: "nouva", commands: ["*"] }] }, false);
    expect(viewer.host.querySelector('[data-given-agent="nouva"]')).not.toBeNull();
    expect(viewer.host.querySelector('[aria-label="Take nougate_nix from nouva"]')).toBeNull();
    expect(button(viewer.host, "Give to an agent")).toBeUndefined();
  });
});
