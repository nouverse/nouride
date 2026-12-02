/**
 * The weekly tidy of tags, as the Memory page shows it: what it did by itself, what its model proposed and did not
 * apply, and the two settings that turn it off or keep the model's groups to be seen first.
 *
 * It runs with nobody at the page. So the page has to say that it ran (with the way back), hold out what waits for a
 * person where "Tidy tags" is, and name its settings in words that say what each does. Mounted over the shared harness.
 */

import { afterEach, expect, test } from "bun:test";
import { answer, buttons, press, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const said = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const WAITING = { id: "model:kubernetes", kind: "merge", from: ["docker"], into: "kubernetes", episodes: 0, why: "model", reason: "Check first: two tags on 20+ conversations each, often two subjects. containers" };
const RAN = Date.now() - 3_600_000;

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

/** Every save of the memory settings the page sends from here on, by what it changes; the settings read after it hold it, as a daemon's do. */
function savesOfSettings(): unknown[] {
  const saves: unknown[] = [];
  const before = globalThis.fetch;
  let held = WIRE["/memory/settings"] as object;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const url = String(typeof input === "string" ? input : (input as Request).url);
    if (init?.method === "PUT" && new URL(url, "http://localhost").pathname === "/api/control/memory/settings") {
      saves.push(JSON.parse(String(init.body)));
      held = { ...held, ...(JSON.parse(String(init.body)) as object) };
      answer({ "/memory/settings": ok(held) });
      return Promise.resolve(new Response(JSON.stringify(held), { status: 200, headers: { "content-type": "application/json" } }));
    }
    return (before as typeof fetch)(input as RequestInfo, init);
  }) as typeof fetch;
  restore = () => void (globalThis.fetch = before);
  return saves;
}

test("what it did by itself is on the card, with what waits for a person; Review shows those groups, unticked, and applies the one ticked", async () => {
  answer({ "/memory/tags/tidy": ok({ changes: [], tags: 12, once: 3, last: { at: new Date(RAN).toISOString(), changes: 2, episodes: 5, byItself: true }, waiting: { at: RAN, changes: [WAITING] } }) });
  await renderPage("/memories", async (host) => {
    await eventually(() => host.querySelector("[data-tags-waiting]") !== null, 2_000, "the card");
    expect(said(host.querySelector("[data-tags-waiting]"))).toBe("1 group of tags waits for you to look · proposed by the weekly tidy, not appliedReview");
    // Not "Tidied", which is what a person's own tidy says: nobody here did this.
    expect(said(host.querySelector("[data-tags-last]"))).toStartWith("The weekly tidy made 2 change(s) on 5 conversation(s) · ");
    expect(buttons(host.querySelector("[data-tags-last]") as HTMLElement)).toEqual(["Undo"]);

    press(host.querySelector("[data-tags-waiting]") as HTMLElement, "Review");
    await eventually(() => document.body.querySelector("[data-tags-suggested]") !== null, 2_000, "the dialog with what waits");
    const dialog = document.body.querySelector('[role="dialog"][aria-label="Tidy tags"]') as HTMLElement;
    expect(said(dialog.querySelector("[data-tags-suggested]"))).toBe(`Proposed by the weekly tidy on ${new Date(RAN).toLocaleDateString()}, not applied: read before ticking`);
    const box = dialog.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(said(box.closest("label"))).toBe("docker → kubernetessuggested by the model: Check first: two tags on 20+ conversations each, often two subjects. containers");
    // Not ticked for anybody: nothing to apply until a person says so.
    expect(box.checked).toBe(false);
    expect(buttons(dialog)).toContain("Apply 0 change(s)");
    // The model may be asked again, for what it says today: what waits is a week old at the most.
    expect((([...dialog.querySelectorAll("button")].find((button) => said(button) === "Also ask the model")) as HTMLButtonElement).disabled).toBe(false);

    box.click();
    await eventually(() => buttons(dialog).includes("Apply 1 change(s)"), 2_000, "the one ticked");
    const record = recordPosts({ "/memory/tags/tidy": ok({ at: new Date().toISOString(), changes: 1, episodes: 41 }) });
    try {
      press(dialog, "Apply 1 change(s)");
      await eventually(() => buttons(document.body).includes("Apply"), 2_000, "the question before it is applied");
      press(document.body, "Apply");
      await eventually(() => record.posts.length > 0, 2_000, "the tidy sent");
      expect(record.posts[0]).toEqual({ path: "/memory/tags/tidy", body: { ids: [], model: [WAITING] } });
    } finally {
      record.restore();
    }
  });
});

test("closed without ticking anything, what waited was looked at: the daemon is told, and it waits no longer", async () => {
  answer({ "/memory/tags/tidy": ok({ changes: [], tags: 12, once: 3, last: null, waiting: { at: RAN, changes: [WAITING] } }) });
  await renderPage("/memories", async (host) => {
    await eventually(() => host.querySelector("[data-tags-waiting]") !== null, 2_000, "the card");
    press(host.querySelector("[data-tags-waiting]") as HTMLElement, "Review");
    await eventually(() => document.body.querySelector("[data-tags-suggested]") !== null, 2_000, "the dialog with what waits");
    const record = recordPosts({ "/memory/tags/tidy/seen": ok({ ok: true }) });
    try {
      // What the daemon answers once told: nothing waits.
      answer({ "/memory/tags/tidy": ok({ changes: [], tags: 12, once: 3, last: null }) });
      (document.body.querySelector('[role="dialog"][aria-label="Tidy tags"] button[aria-label="Close"]') as HTMLElement).click();
      await eventually(() => record.posts.length > 0, 2_000, "the daemon told");
      expect(record.posts).toEqual([{ path: "/memory/tags/tidy/seen", body: {} }]);
      await eventually(() => host.querySelector("[data-tags-waiting]") === null, 2_000, "the card's line gone");
    } finally {
      record.restore();
    }
  });
});

test("a tidy vault with nothing waiting shows no card, as before", async () => {
  answer({ "/memory/tags/tidy": ok({ changes: [], tags: 12, once: 3, last: null }) });
  await renderPage("/memories", async (host) => {
    await eventually(() => [...host.querySelectorAll("button")].some((button) => said(button) === "Tidy tags" && !button.disabled), 2_000, "the page");
    expect(host.querySelector("[data-tags-waiting]")).toBeNull();
    expect(host.querySelector("[data-tags-last]")).toBeNull();
  });
});

test("Settings: on, with what the model proposes applied at once; seeing it first, and off, are each one change saved", async () => {
  const saves = savesOfSettings();
  await renderPage("/memories?tab=settings", async (host) => {
    const card = () => [...host.querySelectorAll("h3, h2")].find((heading) => said(heading) === "Tags")?.closest("section, div.card, div") as HTMLElement | undefined;
    await eventually(() => host.textContent?.includes("Tidy tags every week") === true, 2_000, "the Tags card");
    const toggle = () => [...host.querySelectorAll('input[type="checkbox"]')].find((input) => said(input.closest("label") ?? input.parentElement?.parentElement).includes("Tidy tags every week")) as HTMLInputElement;
    const choice = () => [...host.querySelectorAll("select")].find((select) => [...select.options].some((option) => option.value === "review")) as HTMLSelectElement | undefined;
    expect(card()).toBeDefined();
    expect(toggle().checked).toBe(true);
    expect([...choice()!.options].map((option) => [option.value, option.textContent])).toEqual([["apply", "Apply it at once"], ["review", "Let me see it first"]]);
    expect(choice()!.value).toBe("apply");
    // What each does, said where it is set: when it runs, that the whole of a run is undone, and where what is seen first waits.
    expect(host.textContent).toContain("Once a week, after a night's pass, tags that are plainly the same are folded together");
    expect(host.textContent).toContain("Undo puts it back.");
    expect(host.textContent).toContain("Applied at once, they are folded in the same tidy, and Undo puts the whole of it back.");
    expect(host.textContent).toContain("Seen first, nothing of the model's is applied: what it proposed waits under Tidy tags.");

    const select = choice()!;
    select.value = "review";
    select.dispatchEvent(new (select.ownerDocument.defaultView as unknown as typeof globalThis).Event("change", { bubbles: true }));
    await eventually(() => [...host.querySelectorAll("button")].some((button) => said(button) === "Save" && !button.disabled), 2_000, "Save enabled");
    press(host, "Save");
    await eventually(() => saves.length === 1, 2_000, "the first save");
    expect(saves[0]).toEqual({ tidyTagsProposals: "review" });

    await eventually(() => [...host.querySelectorAll("button")].some((button) => said(button) === "Save" && button.disabled), 2_000, "saved");
    toggle().click();
    // Off, there is nothing of the model's to choose.
    await eventually(() => choice() === undefined, 2_000, "the choice put away");
    press(host, "Save");
    await eventually(() => saves.length === 2, 2_000, "the second save");
    expect(saves[1]).toEqual({ tidyTags: false });
  });
});

test("a daemon from before the weekly tidy answers without the setting, and the card is not drawn", async () => {
  const { tidyTags: _on, tidyTagsProposals: _what, ...before } = WIRE["/memory/settings"] as Record<string, unknown>;
  answer({ "/memory/settings": ok(before) });
  await renderPage("/memories?tab=settings", async (host) => {
    await eventually(() => host.textContent?.includes("Run the nightly pass") === true, 2_000, "the settings");
    expect(host.textContent).not.toContain("Tidy tags every week");
  });
});

test("Recent changes: the weekly tidy's line is the tags', by the weekly tidy, and nobody's fact", async () => {
  answer({ "/memory/changes": ok({ changes: [{ at: RAN, subject: "tags", change: "merged", text: "Tags folded: reminders into reminder. 1 conversation changed.", cause: "tidy" }] }) });
  await renderPage("/memories?tab=people", async (host) => {
    await eventually(() => host.textContent?.includes("Recent changes") === true, 2_000, "the card");
    const row = [...host.querySelectorAll("li")].find((item) => item.textContent?.includes("Tags folded")) as HTMLElement;
    expect(said(row.querySelector("p"))).toStartWith("MergedTags");
    expect(said(row.querySelector("p"))).toEndWith("· weekly tidy");
    expect(said(row)).toContain("Tags folded: reminders into reminder. 1 conversation changed.");
  });
});
