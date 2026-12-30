/**
 * The editor of a profile or of the shared knowledge, mounted: the file changes underneath while somebody types (the
 * nightly pass, an agent filing a fact), and what they typed stays.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { answer, dom, renderPage, type MountedApp, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
// Dialogs are drawn at the body: cleared, so each test reads only its own page.
beforeEach(() => void (dom.document.body.innerHTML = ""));

const OPENED = "## Notes\n- one\n";
const FILED = "## Notes\n- one\n- filed by the pass\n";
const TYPED = "## Notes\n- one\n- typed by hand\n";
const holds = (content: string, versions = ["2026-01-01T00-00-00-000Z"]) => ({ "/memory/documents/shared": { status: 200, body: { path: "shared.md", content, exists: true, versions } } });

const body = () => dom.document.body as unknown as HTMLElement;
const button = (label: string) => [...body().querySelectorAll("button")].find((one) => one.textContent?.trim() === label) as HTMLButtonElement | undefined;
const click = async (label: string) => {
  await eventually(() => button(label) !== undefined && !button(label)!.disabled, 2_000, `the ${label} button`);
  button(label)!.click();
};
const box = () => body().querySelector<HTMLTextAreaElement>('textarea[aria-label="Document text"]');

/** The editor open on Edit, with the text as it was read. */
async function openedToEdit(text = OPENED): Promise<void> {
  await click("Edit");
  await eventually(() => body().querySelectorAll('[role="dialog"] [role="tab"]').length === 2, 2_000, "the dialog");
  ([...body().querySelectorAll('[role="dialog"] [role="tab"]')][1] as HTMLElement).click();
  await eventually(() => box()?.value === text, 2_000, "the text");
}

/** `method` requests answered by `reply` while `work` runs, every other as before. */
async function answering(method: string, reply: () => Promise<Response>, work: () => Promise<void>): Promise<void> {
  const before = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => (init?.method === method ? reply() : (before as typeof fetch)(input as RequestInfo, init))) as typeof fetch;
  try {
    await work();
  } finally {
    globalThis.fetch = before;
  }
}

/** The editor open on Edit with `TYPED` in it, and the file since read anew as `FILED`. */
async function typedOverAChange(app: MountedApp): Promise<void> {
  await openedToEdit();
  type(box()!, TYPED);
  answer(holds(FILED, ["2026-01-02T00-00-00-000Z", "2026-01-01T00-00-00-000Z"]));
  await app.queryClient.invalidateQueries({ queryKey: ["memory-document", "shared"] });
  // The history's second entry says the new read has been drawn.
  await eventually(() => body().querySelectorAll("aside li").length === 2, 2_000, "drawn again");
}

describe("a memory document with unsaved typing", () => {
  test("stays when the file changes underneath, and is saved against the text it was typed over", async () => {
    answer(holds(OPENED));
    const sent: unknown[] = [];
    await renderPage("/memories?tab=shared", async (_host, app) => {
      await typedOverAChange(app);
      const before = globalThis.fetch;
      globalThis.fetch = ((input: unknown, init?: RequestInit) => {
        if (init?.method !== "PUT") return (before as typeof fetch)(input as RequestInfo, init);
        sent.push(JSON.parse(String(init.body)));
        return Promise.resolve(Response.json({ error: "it changed meanwhile" }, { status: 409 }));
      }) as typeof fetch;
      try {
        await click("Save");
        await eventually(() => body().textContent!.includes("it changed meanwhile"), 2_000, "the refusal");
        expect(box()!.value).toBe(TYPED);
        await click("Reload the current text (drops what you typed)");
        await eventually(() => box()?.value === FILED, 2_000, "the current text");
      } finally {
        globalThis.fetch = before;
      }
    });
    expect(sent).toEqual([{ content: TYPED, expected: OPENED }]);
  });

  test("is not stepped over by Undo last change without asking", async () => {
    answer(holds(OPENED));
    await renderPage("/memories?tab=shared", async (_host, app) => {
      await typedOverAChange(app);
      await click("Undo last change");
      await eventually(() => body().textContent!.includes("Discard your changes?"), 2_000, "the question");
      expect(box()!.value).toBe(TYPED);
    });
  });
});

describe("the text of a memory document", () => {
  test("is what was saved, also where the read after the save fails", async () => {
    answer(holds(OPENED));
    await renderPage("/memories?tab=shared", async () => {
      await openedToEdit();
      type(box()!, TYPED);
      const saved = () => (answer({ "/memory/documents/shared": { status: 500, body: { error: "the daemon is restarting" } } }), Promise.resolve(Response.json({ status: "written" })));
      await answering("PUT", saved, async () => {
        await click("Save");
        await eventually(() => body().textContent!.includes("the daemon is restarting") && button("Discard") === undefined, 2_000, "the failed read");
      });
      expect(box()!.value).toBe(TYPED);
    });
  });

  test("takes no typing while a step back is on its way, which would be dropped as it lands", async () => {
    answer(holds(FILED));
    let land = () => {};
    const back = new Promise<Response>((resolve) => (land = () => (answer(holds(OPENED)), resolve(Response.json({ restored: "2026-01-01T00-00-00-000Z" })))));
    await renderPage("/memories?tab=shared", async () => {
      await openedToEdit(FILED);
      await answering("POST", () => back, async () => {
        await click("Undo last change");
        await eventually(() => box()!.readOnly, 2_000, "held");
        land();
        await eventually(() => box()!.value === OPENED && !box()!.readOnly, 2_000, "the version before");
      });
    });
  });
});
