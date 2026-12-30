/**
 * A conversation given a name: from its row in History, where the name is changed in the row's own place, and from its
 * own menu, whose bar shows the agent and not what the conversation is called. The field opens on the name there is; it
 * is saved by Enter or its button, kept as it was by Escape, and an emptied one asks for the automatic name back.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const ok = (body: unknown) => ({ status: 200, body });
const at = Date.now() - 60_000;
const row = (id: string, title: string, ago: number) => ({ id, agentId: "nouva", chatId: `web-${id}`, gatewayId: "web:dashboard", updatedAt: at - ago, title });
const listing = (older: string) => ({ "/sessions?agent=nouva": ok({ sessions: [row("ses_1", "is the disk full?", 0), row("ses_old", older, 1_000)], total: 2 }) });

/** Every name the page sends, answered as the daemon answers it; anything else goes to the harness. */
function recordNames(reply: (title: string | null) => { status: number; body: unknown } = (title) => ok({ title: title ?? "Resep Rendang" })) {
  const names: [string, unknown][] = [];
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (init?.method !== "PUT") return (spy as typeof fetch)(input as RequestInfo, init);
    const path = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost").pathname.replace(/^\/api\/control/, "");
    const { title } = JSON.parse(String(init.body)) as { title: string | null };
    names.push([path, title]);
    const { status, body } = reply(title);
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  return { names, restore: () => void (globalThis.fetch = spy) };
}

const body = () => dom.document.body as unknown as HTMLElement;
const bodyButton = (text: string) => [...body().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === text);
const drawer = () => body().querySelector<HTMLElement>('[data-drawer="left"]')!;
const rowMenu = (title: string) => drawer().querySelector<HTMLButtonElement>(`button[aria-label="More for “${title}”"]`);
const field = () => body().querySelector<HTMLInputElement>('input[aria-label="The conversation\'s name"]');
const press = (label: string) => body().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
const key = (name: string) => field()!.dispatchEvent(new (dom.window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: name, bubbles: true }));

async function openHistory(host: HTMLElement) {
  await eventually(() => host.querySelector('button[aria-label$="\'s conversations"]') !== null, 3_000, "History");
  (host.querySelector('button[aria-label$="\'s conversations"]') as HTMLElement).click();
}
async function renameRow(title: string) {
  await eventually(() => rowMenu(title) !== null, 3_000, `the menu of “${title}”`);
  rowMenu(title)!.click();
  await eventually(() => bodyButton("Rename") !== undefined, 2_000, "the menu open");
  bodyButton("Rename")!.click();
  await eventually(() => field() !== null, 2_000, "the name's field");
}

describe("a row in History", () => {
  test("is renamed in its own place: the field opens on its name, and the row shows the new one once it is kept", async () => {
    answer(listing("resep rendang buat 12 orang"));
    const recorded = recordNames();
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await openHistory(host);
        await renameRow("resep rendang buat 12 orang");
        expect(field()!.value).toBe("resep rendang buat 12 orang");
        // The other row is as it was, and the one renamed has made way for its field.
        expect([rowMenu("is the disk full?") !== null, rowMenu("resep rendang buat 12 orang")]).toEqual([true, null]);
        type(field()!, "  Masak besar ");
        answer(listing("Masak besar"));
        press("Save the name");
        await eventually(() => rowMenu("Masak besar") !== null, 3_000, "the row under its new name");
        expect(field()).toBeNull();
        // The focus is back where it was pressed from, not lost with the field.
        await eventually(() => dom.document.activeElement === (rowMenu("Masak besar") as unknown), 2_000, "the focus back on the row's menu");
      });
    } finally {
      recorded.restore();
    }
    expect(recorded.names).toEqual([["/sessions/ses_old/title", "Masak besar"]]);
  });

  test("Escape keeps the name and leaves History open; the same name saved sends nothing", async () => {
    answer(listing("resep rendang buat 12 orang"));
    const recorded = recordNames();
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await openHistory(host);
        await renameRow("resep rendang buat 12 orang");
        type(field()!, "Masak besar");
        key("Escape");
        await eventually(() => rowMenu("resep rendang buat 12 orang") !== null, 2_000, "the row as it was");
        expect(drawer().hasAttribute("data-open")).toBe(true);
        await renameRow("resep rendang buat 12 orang");
        press("Save the name");
        await eventually(() => rowMenu("resep rendang buat 12 orang") !== null, 2_000, "the row as it was, again");
      });
    } finally {
      recorded.restore();
    }
    expect(recorded.names).toEqual([]);
  });

  test("an emptied name asks for the automatic one, which the empty field says", async () => {
    answer(listing("Masak besar"));
    const recorded = recordNames();
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await openHistory(host);
        await renameRow("Masak besar");
        type(field()!, "");
        expect(field()!.placeholder).toBe("Named automatically");
        answer(listing("Resep Rendang"));
        press("Save the name");
        await eventually(() => rowMenu("Resep Rendang") !== null, 3_000, "the automatic name");
      });
    } finally {
      recorded.restore();
    }
    expect(recorded.names).toEqual([["/sessions/ses_old/title", null]]);
  });

  test("a name the daemon refuses is said in its words, and stays in the field to be changed", async () => {
    answer(listing("resep rendang buat 12 orang"));
    const recorded = recordNames(() => ({ status: 404, body: { error: "no such conversation", plain: "That conversation is not there any more. Reload the page." } }));
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await openHistory(host);
        await renameRow("resep rendang buat 12 orang");
        type(field()!, "Masak besar");
        press("Save the name");
        await eventually(() => body().textContent?.includes("That conversation is not there any more.") === true, 2_000, "the refusal");
        expect(field()?.value).toBe("Masak besar");
      });
    } finally {
      recorded.restore();
    }
  });
});

describe("the conversation's own menu", () => {
  const more = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('button[aria-label="More for this conversation"]');

  test("renames it in a panel under the menu, opened on the name it has, and says what it is called now", async () => {
    const recorded = recordNames();
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await eventually(() => more(host) !== null, 3_000, "the bar's menu");
        more(host)!.click();
        await eventually(() => bodyButton("Rename") !== undefined, 2_000, "the menu open");
        bodyButton("Rename")!.click();
        await eventually(() => field() !== null, 2_000, "the name's field");
        expect(field()!.closest('[role="dialog"]')?.getAttribute("aria-label")).toBe("Rename this conversation");
        expect(field()!.value).toBe("is the disk full?");
        type(field()!, "Disk server");
        field()!.closest("form")!.requestSubmit();
        await eventually(() => body().textContent?.includes("This conversation is “Disk server” in History.") === true, 3_000, "the name said");
        await eventually(() => field() === null, 2_000, "the panel gone");
      });
    } finally {
      recorded.restore();
    }
    expect(recorded.names).toEqual([["/sessions/ses_1/title", "Disk server"]]);
  });

  test("on a phone it is a row of More's sheet, with the name it has, and opens a sheet of its own", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => more(host) !== null, 3_000, "More");
      more(host)!.click();
      const line = () => [...body().querySelectorAll<HTMLElement>("[data-conversation-more-rows] > button")].find((one) => one.querySelector("span.font-semibold")?.textContent === "Rename");
      await eventually(() => line() !== undefined, 2_000, "More's rows");
      expect(line()!.textContent).toBe("Renameis the disk full?");
      line()!.click();
      await eventually(() => field() !== null, 2_000, "the name's field");
      expect(field()!.value).toBe("is the disk full?");
    });
  });

  test("is not offered where there is no name to change: a conversation the daemon names none for", async () => {
    const open = WIRE["/sessions/ses_1/turns"] as { session: Record<string, unknown> } & Record<string, unknown>;
    const { title: _title, ...unnamed } = open.session;
    answer({ "/sessions/ses_1/turns": ok({ ...open, session: unnamed }) });
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => more(host) !== null, 3_000, "the bar's menu");
      more(host)!.click();
      await eventually(() => bodyButton("Delete conversation") !== undefined, 2_000, "the menu open");
      expect(bodyButton("Rename")).toBeUndefined();
    });
  });
});

describe("a rename that answers late", () => {
  test("closes its own row's field and leaves the one opened since, with what is typed in it", async () => {
    answer(listing("resep rendang buat 12 orang"));
    const recorded = recordNames();
    const through = globalThis.fetch;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
      if (init?.method === "PUT") await gate;
      return through(input as RequestInfo, init);
    }) as typeof fetch;
    let shown = "";
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await openHistory(host);
        await renameRow("resep rendang buat 12 orang");
        type(field()!, "Masak besar");
        press("Save the name");
        await eventually(() => field()?.readOnly === true, 2_000, "held while it is saved");
        // The first field gives way to the second row's while its name is still on its way.
        await renameRow("is the disk full?");
        expect(field()!.readOnly).toBe(false);
        type(field()!, "Disk server");
        answer(listing("Masak besar"));
        release();
        await eventually(() => rowMenu("Masak besar") !== null, 3_000, "the first under its new name");
        shown = field()?.value ?? "";
      });
    } finally {
      globalThis.fetch = through;
      recorded.restore();
    }
    expect(shown).toBe("Disk server");
  });
});
