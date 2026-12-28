/**
 * Conversations pinned in an agent's History (`HistoryPanel`, `HistoryRowMenu`): first under Pinned and not again under
 * their day, pinned and taken off from the row's menu, and a refusal said in the daemon's words.
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const at = Date.now() - 60_000;
const row = (id: string, title: string, ago = 0) => ({ id, agentId: "nouva", chatId: `web-${id}`, gatewayId: "web:dashboard", updatedAt: at - ago, title });
const [NOW, DISK, OLD] = [row("ses_1", "is the disk full?"), row("ses_2", "resep rendang", 1_000), row("ses_old", "jadwal dokter", 90 * 24 * 60 * 60_000)];
const listing = (pinned: unknown[]) => ({ "/sessions?agent=nouva": ok({ sessions: [NOW, DISK], total: 3, ...(pinned.length > 0 ? { pinned } : {}) }) });

const body = () => dom.document.body as unknown as HTMLElement;
const drawer = () => body().querySelector<HTMLElement>('[data-drawer="left"]')!;
/** What History lists, by its headings. */
const lists = () => Object.fromEntries([...drawer().querySelectorAll("section")].map((section) => [section.getAttribute("aria-label"), [...section.querySelectorAll('button[aria-label^="More for"]')].map((one) => /“(.*)”/.exec(one.getAttribute("aria-label")!)![1])]));
const item = (text: string) => [...body().querySelectorAll<HTMLButtonElement>("li button")].find((button) => button.textContent?.trim() === text);

/** Every pin and unpin the page sends, answered as given. */
function recordPins(reply: () => { status: number; body: unknown } = () => ok({ pinned: true })) {
  const sent: string[] = [];
  const spy = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const path = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost").pathname.replace(/^\/api\/control/, "");
    if (!path.endsWith("/pin")) return (spy as typeof fetch)(input as RequestInfo, init);
    sent.push(`${init?.method} ${path}`);
    const { status, body: said } = reply();
    return Promise.resolve(new Response(JSON.stringify(said), { status, headers: { "content-type": "application/json" } }));
  }) as typeof fetch;
  return { sent, restore: () => void (globalThis.fetch = spy) };
}

async function history(host: HTMLElement) {
  await eventually(() => host.querySelector('button[aria-label$="\'s conversations"]') !== null, 3_000, "History");
  host.querySelector<HTMLElement>('button[aria-label$="\'s conversations"]')!.click();
  await eventually(() => drawer()?.textContent?.includes(NOW.title) === true, 3_000, "its rows");
}
async function choose(title: string, what: string) {
  drawer().querySelector<HTMLButtonElement>(`button[aria-label="More for “${title}”"]`)!.click();
  await eventually(() => item(what) !== undefined, 2_000, what);
  item(what)!.click();
}

test("History's search says what it searches in two words, which fit beside the pick of whose chats these are", async () => {
  answer(listing([]));
  await renderPage("/chat/ses_1", async (host) => {
    await history(host);
    const field = drawer().querySelector("input")!;
    expect([field.placeholder, field.getAttribute("aria-label")]).toEqual(["Search chats", "Search Nouva's conversations"]);
  });
});

describe("a conversation pinned in History", () => {
  test("is first under Pinned, one older than the list's first page too, and not again under its day", async () => {
    answer(listing([OLD, DISK]));
    await renderPage("/chat/ses_1", async (host) => {
      await history(host);
      expect(lists()).toEqual({ Pinned: ["jadwal dokter", "resep rendang"], Today: ["is the disk full?"] });
    });
  });

  test("is pinned from its row's menu and taken off there, and the list is read again", async () => {
    answer(listing([]));
    const recorded = recordPins();
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await history(host);
        expect(Object.keys(lists())).toEqual(["Today"]);
        answer(listing([DISK]));
        await choose("resep rendang", "Pin");
        await eventually(() => lists().Pinned?.length === 1, 3_000, "the row under Pinned");
        expect(lists()).toEqual({ Pinned: ["resep rendang"], Today: ["is the disk full?"] });
        answer(listing([]));
        await choose("resep rendang", "Unpin");
        await eventually(() => lists().Pinned === undefined, 3_000, "the row back under its day");
        expect(lists()).toEqual({ Today: ["is the disk full?", "resep rendang"] });
      });
    } finally {
      recorded.restore();
    }
    expect(recorded.sent).toEqual(["PUT /sessions/ses_2/pin", "DELETE /sessions/ses_2/pin"]);
  });

  test("one too many is refused in the daemon's words", async () => {
    answer(listing([]));
    const plain = "You have 10 conversations pinned here, as many as fit. Take one off first.";
    const recorded = recordPins(() => ({ status: 409, body: { error: "an account pins 10", plain } }));
    try {
      await renderPage("/chat/ses_1", async (host) => {
        await history(host);
        await choose("resep rendang", "Pin");
        await eventually(() => body().textContent!.includes(plain), 3_000, "the refusal");
        expect(lists().Pinned).toBeUndefined();
      });
    } finally {
      recorded.restore();
    }
  });

  test("an account that only looks sees its pins and is offered no menu", async () => {
    const me = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
    answer({ ...listing([OLD]), "/auth/me": ok({ ...me, role: "viewer", user: { ...me.user, role: "viewer" } }) });
    await renderPage("/chat/ses_1", async (host) => {
      await history(host);
      expect(drawer().querySelector('section[aria-label="Pinned"]')?.textContent).toContain("jadwal dokter");
      expect(drawer().querySelector('button[aria-label^="More for"]')).toBeNull();
    });
  });
});
