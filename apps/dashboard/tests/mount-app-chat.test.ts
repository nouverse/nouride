/**
 * A conversation a connected app began, on the dashboard: listed in its agent's History under the app's name, opened
 * read-only with the app named in the bar and in the box's place, its messages the app's and not the reader's own, and
 * set apart by person in an admin's Everyone.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SessionSummary, Transcript } from "@nouride/wire";
import { NothingWritten } from "@/commons/components/chat/ReadOnlyNote";
import { connectionSaid, heldOnName, onDashboard, placeSaid, platformName, platformTint } from "@/commons/lib/platform";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1440, height: 900 }));

const ok = (body: unknown) => ({ status: 200, body });
const at = Date.now() - 60_000;
const row = (id: string, title: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, agentId: "nouva", chatId: `web-${id}`, gatewayId: "web:dashboard", updatedAt: at, title, kind: "private", ...more });
const BY_APP = { gatewayId: "web:app", app: "Zed", person: { key: "gading", name: "Gading" } };
const ROWS = [row("ses_app", "tests for the invoice parser", BY_APP), row("ses_2", "resep rendang"), row("ses_tg", "arisan", { gatewayId: "telegram:nouva" })];

const HERE = WIRE["/sessions/ses_1/turns"] as unknown as Transcript;
/** The conversation as the daemon gives it: read here, its message the app's by name. */
const OPENED = {
  ...HERE,
  session: { ...HERE.session!, id: "ses_app", chatId: "app-1", gatewayId: "web:app", app: "Zed", writable: false, title: "tests for the invoice parser" },
  turns: HERE.turns.map((turn) => ({ ...turn, sessionId: "ses_app", chatId: "app-1", prompt: "write the tests", senderName: "Zed" })),
};
const ANSWERS = {
  "/sessions?agent=nouva": ok({ sessions: ROWS, total: ROWS.length }),
  "/sessions/ses_app/turns": ok(OPENED),
  "/sessions/ses_app/live": ok({ turn: null, jobs: [] }),
  "/sessions/ses_app/notes": ok(WIRE["/sessions/ses_1/notes"]),
};

const bar = (host: HTMLElement) => host.querySelector('a[data-agent-link="name"]')?.closest("header") as HTMLElement | null;
const note = (host: HTMLElement) => host.querySelector("[data-nothing-written]");
const drawer = () => dom.document.querySelector('[data-drawer="left"]') as unknown as HTMLElement | null;
/** What each row of History says: its name, its tag and its second line. */
const rowOf = (title: string) => [...(drawer()?.querySelectorAll("section a") ?? [])].find((one) => one.textContent?.includes(title))?.textContent ?? "";

async function opened(act: (host: HTMLElement) => Promise<void> | void, width = 1440) {
  dom.happyDOM.setViewport({ width, height: 844 });
  answer(ANSWERS);
  await renderPage("/chat/ses_app", async (host) => {
    await eventually(() => bar(host) !== null && note(host) !== null, 4_000, "the conversation");
    await act(host);
  });
}

describe("a connected app's conversation, opened", () => {
  test("says in its bar whose chat it is and that it is read here", async () => {
    let tags = "";
    let said = "";
    await opened((host) => {
      tags = bar(host)!.querySelector("[data-header-tags]")?.textContent ?? "";
      said = bar(host)!.querySelector("[data-header-said]")?.textContent ?? "";
    });
    expect(tags).toBe("Zed chatRead-only");
    expect(said).toBe("Read-only · Zed");
  });

  test("has a note where the box would be, which says where to go on", async () => {
    let words = "";
    let boxes = 1;
    await opened((host) => {
      words = note(host)!.textContent ?? "";
      boxes = host.querySelectorAll("textarea").length;
    });
    expect(words).toBe("Read-only here. Zed, a connected app, started this chat: go on with it there.");
    expect(boxes).toBe(0);
  });

  test("draws what was asked as the app's message, on the left under its name, and not as the reader's own", async () => {
    let names: (string | null)[] = [];
    let words = "";
    await opened(async (host) => {
      await eventually(() => host.querySelector("[data-person]") !== null, 3_000, "the message");
      names = [...host.querySelectorAll("[data-person]")].map((one) => one.getAttribute("data-person"));
      words = host.querySelector("[data-person]")!.textContent ?? "";
    });
    expect(names).toEqual(["Zed"]);
    expect(words).toContain("write the tests");
  });
});

describe("a connected app's conversation in a list", () => {
  test("History names the app on its row, beside the dashboard's own and a chat app's", async () => {
    const said = { app: "", own: "", telegram: "" };
    await opened(async (host) => {
      host.querySelector<HTMLElement>('button[aria-label$="\'s conversations"]')!.click();
      await eventually(() => rowOf("resep rendang") !== "", 3_000, "its rows");
      Object.assign(said, { app: rowOf("tests for the invoice parser"), own: rowOf("resep rendang"), telegram: rowOf("arisan") });
    });
    expect(said.app).toContain("Zed");
    expect(said.app).toContain("Started by a connected app");
    expect(said.own).toContain("On the dashboard");
    expect(said.telegram).toContain("A private chat on Telegram");
  });

  test("a name as long as an app may give itself is cut short on the row, where it would take the title's room", async () => {
    let tag: string[] = [];
    await opened(async (host) => {
      host.querySelector<HTMLElement>('button[aria-label$="\'s conversations"]')!.click();
      await eventually(() => rowOf("tests for the invoice parser") !== "", 3_000, "its rows");
      const row = [...drawer()!.querySelectorAll("section a")].find((one) => one.textContent?.includes("tests for the invoice parser"))!;
      tag = [...row.querySelectorAll("span")].find((one) => one.textContent === "Zed" && one.children.length === 0)!.className.split(" ");
    });
    expect(tag).toContain("truncate");
    expect(tag.some((one) => one.startsWith("max-w-"))).toBe(true);
    // A flex box cuts its words off with nothing to say so: only a block writes the dots.
    expect(tag).toContain("block");
    expect(tag).not.toContain("inline-flex");
  });

  test("Everyone sets it apart under the person the app is connected for, with the app's name on the row", async () => {
    const me = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
    localStorage.setItem("nouride-chat-whose", JSON.stringify("everyone"));
    answer({ "/auth/me": ok({ ...me, role: "admin", user: { ...me.user, role: "admin" } }), "/sessions": ok({ sessions: ROWS, total: ROWS.length }) });
    let section = "";
    try {
      await renderPage("/chat", async (host) => {
        const theirs = () => host.querySelector('aside[aria-label="Chats"] section[aria-label="Gading"]');
        await eventually(() => theirs() !== null, 3_000, "everyone's");
        section = theirs()!.textContent ?? "";
      });
    } finally {
      localStorage.removeItem("nouride-chat-whose");
    }
    expect(section).toContain("tests for the invoice parser");
    expect(section).toContain("Zed");
    expect(section).not.toContain("resep rendang");
  });
});

describe("the apps' own connection, in words", () => {
  test("is no place on the dashboard, and an app is called by its name where there is one", () => {
    expect([onDashboard("web:dashboard"), onDashboard("web:app"), onDashboard("telegram:nouva")]).toEqual([true, false, false]);
    expect([heldOnName({ platform: "web:app", app: "Zed" }), heldOnName({ platform: "telegram:nouva" }), platformName("web:app")]).toEqual(["Zed", "Telegram", "Connected app"]);
    expect([placeSaid("web:dashboard"), placeSaid("web:app"), placeSaid("discord:nouva")]).toEqual(["the dashboard", "a connected app", "Discord"]);
    expect(connectionSaid("telegram:nora")).toBe("Telegram (nora)");
    // No colour of a chat app's: its tag is the neutral one.
    expect(platformTint("web:app")).toBeUndefined();
  });

  test("a deleted agent's comes first in the note, then the app, then the chat app, then the account", () => {
    const words = (props: Parameters<typeof NothingWritten>[0]) => renderToStaticMarkup(createElement(NothingWritten, props)).replace(/<[^>]+>/g, "");
    expect(words({ gone: "nouva", elsewhere: { platform: "web:app", app: "Zed" } })).not.toContain("a connected app");
    expect(words({ gone: undefined, elsewhere: { platform: "web:app", app: "Zed" } })).toBe("Read-only here. Zed, a connected app, started this chat: go on with it there.");
    expect(words({ gone: undefined, elsewhere: { platform: "telegram:nouva" } })).toContain("This chat lives on Telegram");
    expect(words({ gone: undefined, elsewhere: undefined })).toContain("Your account can look at chats");
  });
});
