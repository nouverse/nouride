/**
 * A page left with something typed into one of its editors and not saved: the settings file and the Skills Workshop,
 * whose typing stands nowhere but on the page.
 */

import { expect, test } from "bun:test";
import { answer, press, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const agent = { id: "nexa", displayName: "Nexa", enabled: true, decided: false, missingTools: [], offered: true };
const skill = { name: "pdf", description: "Read a PDF.", scope: "shared", path: "/srv/skills/pdf/SKILL.md", requires: [], missing: [], needsTools: [], offGlobally: false, lastUsedAt: null, reads: 0, readsSinceChange: 0, agents: [agent] };
const draft = { id: "dft_1", agentId: "nexa", name: "x-skill", description: "d", requires: "", body: "body v1", files: [], carries: [], triggerKind: "user_request", triggerReason: "asked", createdAt: 1, status: "pending" };
const pages = (pending: unknown[]) => ({
  "/config": ok({ path: "/x/config.toml", content: "a = 1\n" }),
  "/skills/catalog": ok({ skills: [skill], software: [], poolDir: "/srv/skills", editable: true }),
  "/skills/pdf/source": ok({ name: "pdf", path: skill.path, kind: "markdown", source: "v1 text" }),
  "/skills/pdf/files": ok({ name: "pdf", scope: "shared", editable: true, files: [] }),
  "/skills/drafts": ok({ enabled: true, pending, recent: [] }),
  "/skills/drafts/dft_1": ok({ ...draft, transcript: "t" }),
});

/** A box by its label, once `opener` was pressed. */
async function opened(host: HTMLElement, opener: () => Element | null | undefined, label: string): Promise<HTMLTextAreaElement> {
  await eventually(() => Boolean(opener()), 3_000, `what opens "${label}"`);
  (opener() as HTMLElement).click();
  const box = () => [...host.querySelectorAll("textarea")].find((one) => one.getAttribute("aria-label") === label);
  await eventually(() => (box()?.value ?? "") !== "", 3_000, label);
  return box()!;
}
const settingsFile = (host: HTMLElement) => opened(host, () => [...host.querySelectorAll("button")].find((one) => one.textContent?.includes("Settings file")), "Settings file");
const skillText = (host: HTMLElement) => opened(host, () => host.querySelector('[aria-label="Read pdf"]'), "pdf: the skill's text");
const draftText = (host: HTMLElement) => opened(host, () => host.querySelector('[aria-label="Review x-skill"]'), "x-skill instructions");

/** The product's name at the top of the menu, which every page has: the dashboard's first page. */
const home = (host: HTMLElement) => ([...host.querySelectorAll("a")].find((one) => /^\/dashboard\/?$/.test(one.getAttribute("href") ?? "")) as HTMLElement).click();
/** By the dialog that is open: an answered question stays drawn in its closed one. */
const asked = (host: HTMLElement) => host.ownerDocument.querySelector("dialog[open]")?.textContent?.includes("Discard your changes?") === true;

const EDITORS = [
  { what: "the settings file", at: "/agents/settings", pending: [], open: settingsFile },
  { what: "a skill's text", at: "/skills", pending: [], open: skillText },
  { what: "a skill's draft", at: "/skills", pending: [draft], open: draftText },
];

for (const { what, at, pending, open } of EDITORS) {
  test(`leaving ${what} with unsaved typing asks first, and leaves once it may go`, async () => {
    answer(pages(pending));
    await renderPage(at, async (host, app: MountedApp) => {
      const box = await open(host);
      const here = app.location();
      type(box, "typed and not saved\n");
      await eventually(() => box.value === "typed and not saved\n", 3_000, "the typing");

      home(host);
      await eventually(() => asked(host), 3_000, "the question");
      expect(app.location()).toBe(here);
      press(host.ownerDocument.body, "Cancel");
      await eventually(() => !asked(host), 3_000, "the question answered");
      expect([app.location(), box.isConnected, box.value]).toEqual([here, true, "typed and not saved\n"]);

      home(host);
      await eventually(() => asked(host), 3_000, "the question again");
      press(host.ownerDocument.body, "Discard");
      await eventually(() => app.location() !== here, 3_000, "the page left");
    });
  });

  test(`leaving ${what} with nothing typed asks nothing`, async () => {
    answer(pages(pending));
    await renderPage(at, async (host, app: MountedApp) => {
      await open(host);
      const here = app.location();
      home(host);
      await eventually(() => app.location() !== here || asked(host), 3_000, "the page left");
      expect(asked(host)).toBe(false);
    });
  });
}
