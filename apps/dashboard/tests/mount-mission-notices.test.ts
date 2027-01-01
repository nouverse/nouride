/**
 * A notice when a mission ends or needs the reader (`use-mission-notices.ts`), on any page but that mission's own: a
 * toast with its name, its agent, Open and Dismiss; none for what was already so when the page came, none again
 * after a reload, none for a mission held up; and the browser's own notification only once it was allowed and while
 * the tab is behind another. The browser is asked only from Work's button, never on load.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { MissionView } from "@nouride/wire";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const status = WIRE["/status"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
const STATUS = ok({ ...status, agents: [{ ...status.agents[0], id: "nix", displayName: "Nix" }] });
const listed = (WIRE["/missions"] as { missions: MissionView[] }).missions[0]!;
const AT_WORK: MissionView = { ...listed, id: "msn_n", agentId: "nix", title: "Nouride Home 0.2.3", status: "running", seen: "working", waitKind: null, answers: [], changeable: true, checks: ["true"], reviewed: false };
const DONE: MissionView = { ...AT_WORK, status: "done", seen: "done", reviewed: true, endedAt: Date.now() };
const HELD: MissionView = { ...AT_WORK, status: "waiting", seen: "needs_you", waitKind: "retry" };

const notices = () => [...dom.document.querySelectorAll("[data-notice]")].map((one) => one.closest('[role="status"]') as unknown as HTMLElement);
const said = (one: HTMLElement) => (one.textContent ?? "").replace(/\s+/g, " ").trim();
const press = (one: HTMLElement, label: string) => [...one.querySelectorAll("button")].find((button) => button.textContent?.trim() === label)!.click();
const missions = (list: MissionView[]) => answer({ "/status": STATUS, "/missions": ok({ missions: list }) });

/** The browser's notifications, as a page would make them. */
const made: { title: string; body: string }[] = [];
let asked = 0;
/** `fromPages` false is Chrome on Android, which refuses to make one from a page. */
function browserNotices(permission: NotificationPermission, answerWith: NotificationPermission = "granted", fromPages = true) {
  class Shown {
    static permission = permission;
    static requestPermission = async () => ((asked += 1), (Shown.permission = answerWith));
    onclick: (() => void) | null = null;
    constructor(title: string, options: { body: string }) {
      if (!fromPages) throw new TypeError("Failed to construct 'Notification': Illegal constructor. Use ServiceWorkerRegistration.showNotification() instead.");
      made.push({ title, body: options.body });
    }
    close() {}
  }
  (globalThis as { Notification?: unknown }).Notification = Shown;
}
const behind = (hidden: boolean) => Object.defineProperty(dom.document, "visibilityState", { value: hidden ? "hidden" : "visible", configurable: true });

/** The browser's service worker: what it was asked to show, and what it tells the page. */
function browserWorker() {
  const shown: unknown[] = [];
  const listening = new Set<(event: { data: object }) => void>();
  const worker = {
    getRegistration: async () => ({ showNotification: async (title: string, options: object) => void shown.push({ title, ...options }) }),
    addEventListener: (_type: "message", listen: (event: { data: object }) => void) => void listening.add(listen),
    removeEventListener: (_type: "message", listen: (event: { data: object }) => void) => void listening.delete(listen),
  };
  Object.defineProperty(navigator, "serviceWorker", { value: worker, configurable: true });
  return { shown, tells: (data: object) => listening.forEach((listen) => listen({ data })) };
}

afterEach(() => {
  delete (globalThis as { Notification?: unknown }).Notification;
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  behind(false);
  made.length = 0;
  asked = 0;
});

describe("a mission's notice, on any page", () => {
  test("on a phone, one stands at a time, the newest, saying how many more: four filled the screen over a page's chat", async () => {
    const three = ["msn_a", "msn_b", "msn_c"].map((id, at) => ({ ...AT_WORK, id, title: `Mission ${at + 1}` }));
    missions(three);
    const seen = { shown: 0, behind: 0, more: "" };
    await renderPage("/agents", async (_host, app) => {
      await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
      missions(three.map((one) => ({ ...one, status: "done", seen: "done", reviewed: true, endedAt: Date.now() })));
      await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
      await eventually(() => notices().length === 3, 3_000, "the notices");
      seen.behind = notices().filter((one) => one.hasAttribute("data-notice-behind") && one.className.includes("max-sm:hidden")).length;
      seen.shown = notices().length - seen.behind;
      seen.more = dom.document.querySelector("[data-notices-more]")?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    });
    expect(seen).toEqual({ shown: 1, behind: 2, more: "and 2 more" });
  });

  test("one that ends while the page is open: a toast with its name, its agent, Open and Dismiss; Open opens it", async () => {
    missions([AT_WORK]);
    const seen = { before: -1, words: "", buttons: [] as string[], at: "" };
    await renderPage("/agents", async (host, app) => {
      await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
      seen.before = notices().length;
      missions([DONE]);
      await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
      await eventually(() => notices().length === 1, 3_000, "the notice");
      seen.words = said(notices()[0]!);
      seen.buttons = [...notices()[0]!.querySelectorAll("button")].map((button) => button.textContent?.trim() ?? "");
      press(notices()[0]!, "Open");
      await eventually(() => app.location() === "/missions/msn_n", 3_000, "the mission's page");
      seen.at = app.location();
      void host;
    });
    // Nothing for what was so when the page came.
    expect(seen.before).toBe(0);
    expect(seen.words).toBe("Mission doneNouride Home 0.2.3Nix · checks passed, reviewedOpenDismiss");
    expect(seen.buttons).toEqual(["Open", "Dismiss"]);
    expect(seen.at).toBe("/missions/msn_n");
  });

  test("none over its own page, alone or beside a chat: how it stands is there; another mission's is said there", async () => {
    const other: MissionView = { ...AT_WORK, id: "msn_o", title: "The other one" };
    const page = WIRE["/missions/msn_1"] as { mission: MissionView };
    const names = [AT_WORK.title!, other.title!];
    const seen: Record<string, string[]> = {};
    for (const path of ["/missions/msn_1", "/chat/ses_1?pane=mission:msn_1", "/missions/msn_o", "/chat/ses_1?pane=file:msn_1"]) {
      const list = (ended: Partial<MissionView>) => {
        const both = [{ ...AT_WORK, id: "msn_1", ...ended }, { ...other, ...ended }];
        const pages = both.map((one) => [`/missions/${one.id}`, ok({ ...page, mission: { ...page.mission, ...one } })] as const);
        answer({ "/status": STATUS, "/missions": ok({ missions: both }), ...Object.fromEntries(pages) });
      };
      list({});
      browserNotices("granted");
      await renderPage(path, async (_host, app) => {
        await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
        behind(true);
        list({ status: "done", seen: "done", reviewed: true, endedAt: Date.now() });
        await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
        // Behind another tab the browser says each, whichever page is open; the toasts are drawn by then, or soon after.
        await eventually(() => made.length === 2, 3_000, "the browser's own notices");
        await eventually(() => notices().length > 0, 3_000, "a toast");
        seen[path] = notices().map((one) => names.find((name) => said(one).includes(name)) ?? said(one));
      });
      made.length = 0;
      behind(false);
      dom.localStorage.clear();
    }
    expect(seen).toEqual({
      "/missions/msn_1": ["The other one"],
      "/chat/ses_1?pane=mission:msn_1": ["The other one"],
      "/missions/msn_o": ["Nouride Home 0.2.3"],
      // Something else beside the chat, whatever its name is.
      "/chat/ses_1?pane=file:msn_1": ["Nouride Home 0.2.3", "The other one"],
    });
  });

  test("said once: read again and after a reload, nothing; held up, nothing", async () => {
    missions([AT_WORK]);
    let count = { first: -1, again: -1, reload: -1, held: -1 };
    await renderPage("/agents", async (_host, app) => {
      await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
      missions([DONE]);
      await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
      await eventually(() => notices().length === 1, 3_000, "the notice");
      count.first = notices().length;
      press(notices()[0]!, "Dismiss");
      await eventually(() => notices().length === 0, 3_000, "dismissed");
      await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
      await eventually(() => app.queryClient.isFetching() === 0, 3_000, "read again");
      count.again = notices().length;
    });
    // A reload: the same browser, what it kept.
    await renderPage("/agents", async (_host, app) => {
      await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
      count.reload = notices().length;
    });
    missions([{ ...AT_WORK, id: "msn_h" }]);
    await renderPage("/agents", async (_host, app) => {
      await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
      missions([{ ...HELD, id: "msn_h" }]);
      await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
      await eventually(() => app.queryClient.isFetching() === 0, 3_000, "read again");
      count.held = notices().length;
    });
    expect(count).toEqual({ first: 1, again: 0, reload: 0, held: 0 });
  });

  test("the browser's own notification: only once allowed, and only while the tab is behind another", async () => {
    const end = async (allowed: NotificationPermission, hidden: boolean) => {
      browserNotices(allowed);
      behind(hidden);
      missions([AT_WORK]);
      await renderPage("/agents", async (_host, app) => {
        await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
        missions([DONE]);
        await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
        await eventually(() => notices().length === 1, 3_000, "the toast");
      });
      dom.localStorage.clear();
    };
    await end("default", true);
    await end("granted", false);
    expect(made).toEqual([]);
    await end("granted", true);
    expect(made).toEqual([{ title: "Mission done: Nouride Home 0.2.3", body: "Nix · checks passed, reviewed" }]);
    // Never asked of the browser by any of it.
    expect(asked).toBe(0);
  });

  test("Chrome on Android makes none from a page: its worker shows it, a tap opens the mission, and the page stands", async () => {
    const seen: { stands: boolean; at: string }[] = [];
    let shown: unknown[] = [];
    for (const worker of [browserWorker(), null]) {
      if (!worker) delete (navigator as { serviceWorker?: unknown }).serviceWorker;
      browserNotices("granted", "granted", false);
      behind(true);
      missions([AT_WORK]);
      await renderPage("/agents", async (host, app) => {
        await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
        missions([DONE]);
        await app.queryClient.invalidateQueries({ queryKey: ["missions"] });
        await eventually(() => notices().length === 1, 3_000, "the toast");
        const stands = !(host.textContent ?? "").includes("ran into an error");
        if (worker) {
          await eventually(() => worker.shown.length === 1, 3_000, "the worker's notification");
          shown = worker.shown;
          worker.tells({ type: "nouride-open", page: "/missions/msn_n" });
          await eventually(() => app.location() === "/missions/msn_n", 3_000, "the mission's page");
        }
        seen.push({ stands, at: app.location() });
      });
      dom.localStorage.clear();
    }
    expect(shown).toEqual([{ title: "Mission done: Nouride Home 0.2.3", body: "Nix · checks passed, reviewed", tag: "msn_n:done", data: { page: "/missions/msn_n" } }]);
    expect(seen).toEqual([{ stands: true, at: "/missions/msn_n" }, { stands: true, at: "/agents" }]);
  });

  test("the list is read on its timer with the tab behind another, which is when the browser's notification is for", async () => {
    // A timer of 15 s is the hook's; what a test can see in time is that its reader asks to run while the tab is hidden.
    // Without it the query read nothing behind another tab, and the notification came only once the tab was in front.
    behind(true);
    missions([AT_WORK]);
    let background: boolean[] = [];
    await renderPage("/agents", async (_host, app) => {
      await eventually(() => app.queryClient.getQueryState(["missions", "home"])?.status === "success", 3_000, "the missions read");
      background = app.queryClient.getQueryCache().find({ queryKey: ["missions", "home"] })!.observers.map((one) => one.options.refetchIntervalInBackground === true);
    });
    expect(background).toContain(true);
  });
});

describe("Work's button", () => {
  test("asks the browser only when pressed, and then says notices are on", async () => {
    browserNotices("default");
    answer({ "/status": STATUS, "/missions": ok({ missions: [AT_WORK] }) });
    const seen = { onLoad: -1, before: "", after: "" };
    await renderPage("/work", async (host) => {
      const button = () => host.querySelector<HTMLElement>("[data-notify]");
      await eventually(() => button() !== null, 3_000, "the button");
      seen.onLoad = asked;
      seen.before = `${button()!.dataset.notify}: ${said(button()!)}`;
      button()!.click();
      await eventually(() => button()?.dataset.notify === "on", 2_000, "allowed");
      seen.after = said(button()!);
    });
    expect(seen).toEqual({ onLoad: 0, before: "ask: Notify me when one ends", after: "Notices on" });
    expect(asked).toBe(1);
  });

  test("refused, or with none in this browser, it says so rather than going", async () => {
    browserNotices("denied");
    answer({ "/status": STATUS, "/missions": ok({ missions: [AT_WORK] }) });
    let words = "";
    await renderPage("/work", async (host) => {
      await eventually(() => host.querySelector("[data-notify]") !== null, 3_000, "the button");
      words = said(host.querySelector<HTMLElement>("[data-notify]")!);
    });
    expect(words).toBe("Notices blocked");
    delete (globalThis as { Notification?: unknown }).Notification;
    answer({ "/status": STATUS, "/missions": ok({ missions: [AT_WORK] }) });
    await renderPage("/work", async (host) => {
      await eventually(() => host.querySelector("[data-notify]") !== null, 3_000, "the button");
      words = said(host.querySelector<HTMLElement>("[data-notify]")!);
    });
    expect(words).toBe("No notices in this browser");
  });
});
