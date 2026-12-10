/**
 * The conversation's active artifact under its header (`modules/chat/components/ActiveArtifact.tsx`): its name with
 * Open, which opens the artifact's page; switched to another of the agent's pages and cleared from its menu, each a PUT
 * whose answer is drawn; nothing where the conversation points at none.
 */

import { expect, test } from "bun:test";
import type { ActiveArtifact, ChatChoices } from "@nouride/wire";
import { answer, dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const OWN: ChatChoices = { model: { own: "gemini-3.8-flash" }, effort: { own: "low" }, efforts: ["low", "medium", "high"] };
const CHOICES = [{ path: "artifacts/deck/slides.html", name: "deck" }, { path: "artifacts/menu/index.html", name: "menu" }];
const MENU: ActiveArtifact = { path: "artifacts/menu/index.html", name: "menu", page: "/dashboard/artifacts/nouva/artifacts/menu/index.html", choices: CHOICES };
const DECK: ActiveArtifact = { path: "artifacts/deck/slides.html", name: "deck", page: "/dashboard/artifacts/nouva/artifacts/deck/slides.html", choices: CHOICES };
const NONE: ActiveArtifact = { path: null, name: null, page: null, choices: CHOICES };
const chip = () => dom.document.querySelector("[data-active-chip]") as HTMLElement | null;

/** Every PUT the page sends, answered in turn from `answers`. */
function recordPuts(answers: ActiveArtifact[]) {
  const puts: { path: string; body: unknown }[] = [];
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (init?.method !== "PUT") return (spy as typeof fetch)(input as RequestInfo, init);
    puts.push({ path: new URL(String(input), "http://localhost").pathname.replace(/^\/api\/control/, ""), body: JSON.parse(String(init.body)) });
    return Promise.resolve(new Response(JSON.stringify(answers.shift()), { status: 200, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  return { puts, restore: () => void (globalThis.fetch = spy) };
}

function pick(value: string) {
  const select = chip()!.querySelector("[data-active-switch]") as HTMLSelectElement;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select), "value")!.set!.call(select, value);
  select.dispatchEvent(new (dom as unknown as { Event: typeof Event }).Event("change", { bubbles: true }));
}

test("its name and Open under the header; switched and cleared from its menu, each answer drawn", async () => {
  answer({ "/chat/choices?session=ses_1": ok(OWN), "/chat/models": ok({ models: [] }), "/sessions/ses_1/artifact": ok(MENU) });
  const record = recordPuts([DECK, NONE]);
  const seen: string[] = [];
  try {
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => chip() !== null, 4_000, "the chip");
      seen.push(chip()!.textContent!.replace(/\s+/g, " "));
      seen.push(chip()!.querySelector("[data-active-open]")!.getAttribute("href")!);
      (chip()!.querySelector("[data-active-name]") as HTMLButtonElement).click();
      await eventually(() => chip()!.querySelector("[data-active-name]")!.textContent!.includes("artifacts/menu/index.html"), 2_000, "the whole path on press");
      pick("artifacts/deck/slides.html");
      await eventually(() => chip()?.getAttribute("data-active-artifact") === "artifacts/deck/slides.html", 2_000, "switched");
      seen.push(chip()!.textContent!.replace(/\s+/g, " "));
      pick("\u0000clear");
      await eventually(() => chip() === null, 2_000, "cleared");
    });
  } finally {
    record.restore();
  }
  expect(seen[0]).toContain("Active artifact: menu");
  expect(seen[1]).toEndWith("/artifacts/nouva/artifacts/menu/index.html");
  expect(seen[2]).toContain("Active artifact: artifacts/deck/slides.html");
  expect(record.puts).toEqual([
    { path: "/sessions/ses_1/artifact", body: { path: "artifacts/deck/slides.html" } },
    { path: "/sessions/ses_1/artifact", body: { path: null } },
  ]);
});

test("nothing where the conversation points at none", async () => {
  answer({ "/chat/choices?session=ses_1": ok(OWN), "/chat/models": ok({ models: [] }), "/sessions/ses_1/artifact": ok(NONE) });
  let header = false;
  await renderPage("/chat/ses_1", async (host) => {
    await eventually(() => host.querySelector("header") !== null, 4_000, "the header");
    header = true;
  });
  expect(header).toBe(true);
  expect(chip()).toBeNull();
});
