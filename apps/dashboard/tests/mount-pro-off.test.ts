/**
 * Pro switched off by itself, its license being somewhere else, as the dashboard shows it: to the one admin who still
 * comes in, on every page and on Users; and to everybody else where they sign in, whichever way they came to that page.
 *
 * Who is let in is the engine's (`tests/web/pro-off.test.ts`, whose answers these are), and what the License page says
 * is `mount-license.test.ts`'s.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { LicenseStatus, Principal, ProOff } from "@nouride/wire";
import { answer, dom, press, recordPosts, renderPage, RESPONSES, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setURL("http://localhost/dashboard/"));

const ME = WIRE["/auth/me"] as Principal;
const LICENSE = WIRE["/license"] as LicenseStatus;
const ok = (body: unknown) => ({ status: 200, body });
const PRO_BUILD = ok({ ...(RESPONSES["/update"] as object), install: { ...(RESPONSES["/update"] as { install: object }).install, edition: "pro" } });
/** What the daemon answers the admin while Pro is off, on a build that is Pro. */
const off = (why: ProOff) => ({ "/auth/me": ok({ ...ME, proOff: why }), "/update": PRO_BUILD, "/health": ok({ ...(WIRE["/health"] as object), edition: "pro" }) });
/** What it answers somebody it keeps out, once it knows who they are: the plain words and its own beside them. */
const KEPT_OUT = { error: "Pro is off on this Nouride, so its dashboard takes one admin account", plain: "Pro is off on this Nouride, so only its admin can sign in. Ask them about it." };
const text = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
/** The line above the page: outside what scrolls, so no scroll and no page takes it away. */
const bar = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[role="status"]')].find((one) => !one.closest("main") && text(one).includes("Pro is off here"));
/** Its sentence, and where its one button goes. */
const said = (host: HTMLElement) => [text(bar(host)?.querySelector("span")), text(bar(host)?.querySelector("a")), bar(host)?.querySelector("a")?.getAttribute("href")];

describe("the admin who still comes in", () => {
  test("reads it above every page, with the way to the License page, which says it itself", async () => {
    answer(off("moved"));
    for (const path of ["/", "/agents", "/chat", "/logs", "/users"]) {
      await renderPage(path, async (host) => {
        await eventually(() => bar(host) !== undefined, 3_000, `the line above ${path}`);
        expect([path, ...said(host)]).toEqual([path, "This license is on another machine now, so Pro is off here.", "Open License", "/dashboard/license"]);
        // It stays until a license is here: there is nothing on it that puts it away.
        expect(bar(host)!.querySelectorAll("button")).toHaveLength(0);
      });
    }
    await renderPage("/license", async (host) => {
      await eventually(() => host.querySelector("main section") !== null, 3_000, "the License page");
      expect(bar(host)).toBeUndefined();
    });
  });

  test("reads that it was refunded, where it was", async () => {
    answer(off("refunded"));
    await renderPage("/agents", async (host) => {
      await eventually(() => bar(host) !== undefined, 3_000, "the line");
      expect(said(host)[0]).toBe("This license was refunded, so Pro is off here.");
    });
  });

  test("reads Community beside the version, wherever a page says what they have, and Pro again once it is on", async () => {
    const shown = async (path: string, words: string) =>
      renderPage(path, async (host) => {
        await eventually(() => text(host).includes(words), 3_000, `${words} on ${path}`);
        expect(text(host)).not.toMatch(words.includes("Community") ? /v?0\.\d+\.\d+ Pro/ : /v?0\.\d+\.\d+ Community/);
      });
    answer(off("moved"));
    await shown("/", "v0.7.10 Community");
    await shown("/agents", "v0.7.9 Community");
    await shown("/system", "0.8.36 Community");
    answer({ ...off("moved"), "/auth/me": ok(ME) });
    await shown("/", "v0.7.10 Pro");
    await shown("/agents", "v0.7.9 Pro");
    await shown("/system", "0.8.36 Pro");
  });

  test("on Users, reads who can sign in and that the others are kept, and has nothing to add or to change there", async () => {
    const users = [ME.user, { ...ME.user, id: "usr_2", username: "ana", displayName: "Ana", role: "operator" }];
    answer({ ...off("moved"), "/users": ok({ users, multiUser: false, proOff: "moved" }) });
    await renderPage("/users", async (host) => {
      await eventually(() => text(host.querySelector("main")).includes("Ana"), 3_000, "the accounts");
      const page = text(host.querySelector("main"));
      expect(page).toContain("Only your admin account can sign in. The other accounts and their chats are kept, and come back with a license.");
      expect(page).not.toContain("comes with Pro");
      expect(page).not.toContain("Add User");
      expect(host.querySelectorAll("main table select")).toHaveLength(0);
      // One way to the License page here, and it is the line's.
      expect([...host.querySelectorAll('a[href="/dashboard/license"]')].filter((link) => link.closest("main"))).toHaveLength(0);
    });
    // Community as it always was: what more accounts take, and where that is.
    answer({ "/users": ok({ users: [ME.user], multiUser: false }) });
    await renderPage("/users", async (host) => {
      await eventually(() => text(host.querySelector("main")).includes("comes with Pro"), 3_000, "what more accounts take");
      expect(bar(host)).toBeUndefined();
      expect(text(host.querySelector("main"))).not.toContain("Only your admin account");
    });
  });

  test("on Users, nothing is said about more accounts while the accounts are on their way", async () => {
    answer({ "/users": { status: 200, body: {}, hold: true } });
    await renderPage("/users", async (host) => {
      await eventually(() => text(host.querySelector("main")).includes("Accounts"), 3_000, "the page");
      expect(text(host.querySelector("main"))).not.toContain("comes with Pro");
    });
  });

  test("a license that comes takes the line away at once, with nothing loaded again", async () => {
    answer({ ...off("moved"), "/license": ok({ ...LICENSE, edition: "pro", proOff: "moved" }) });
    await renderPage("/license", async (host, app) => {
      await eventually(() => host.querySelector("main section") !== null, 3_000, "the License page");
      expect((app.queryClient.getQueryData(["me"]) as Principal).proOff).toBe("moved");
      answer({ ...off("moved"), "/auth/me": ok(ME), "/license": ok({ ...LICENSE, edition: "pro", proOff: null }) });
      await app.queryClient.refetchQueries({ queryKey: ["license"] });
      await eventually(() => (app.queryClient.getQueryData(["me"]) as Principal).proOff === undefined, 3_000, "who is signed in, asked again");
    });
  });
});

describe("everybody else, where they sign in", () => {
  const signIn = (host: HTMLElement) => host.querySelector("form")!;
  const says = (host: HTMLElement) => text(host.querySelector('[role="alert"]'));

  test("after a right password: that Pro is off and whom to ask, and nothing of a wrong password", async () => {
    answer({ "/auth/me": { status: 401, body: { error: "unauthorized" } } });
    const asked = recordPosts({ "/auth/login": { status: 403, body: KEPT_OUT } });
    try {
      await renderPage("/login", async (host) => {
        await eventually(() => host.querySelector("form") !== null, 3_000, "the form");
        expect(says(host)).toBe("");
        const [name, password] = [...signIn(host).querySelectorAll("input")] as [HTMLInputElement, HTMLInputElement];
        type(name, "ana");
        type(password, "her own password");
        press(host, "Sign In");
        await eventually(() => says(host) !== "", 3_000, "the answer");
        expect(says(host)).toBe(KEPT_OUT.plain);
        expect(text(host)).not.toMatch(/wrong|incorrect|did not match/i);
      });
    } finally {
      asked.restore();
    }
  });

  test("a page they had open comes to the sign-in, which says why; a session that merely ended says nothing", async () => {
    answer({ "/auth/me": { status: 401, body: KEPT_OUT } });
    await renderPage("/agents", async (host, app) => {
      await eventually(() => app.location() === "/login" && host.querySelector("form") !== null, 3_000, "the sign-in page");
      expect(says(host)).toBe(KEPT_OUT.plain);
    });
    answer({ "/auth/me": { status: 401, body: { error: "unauthorized" } } });
    await renderPage("/agents", async (host, app) => {
      await eventually(() => app.location() === "/login" && host.querySelector("form") !== null, 3_000, "the sign-in page");
      expect(says(host)).toBe("");
    });
  });

  test("back from a provider's sign-in: the same words, and what the provider last came back with is said before them", async () => {
    const back = async (code: string, body: object) => {
      dom.happyDOM.setURL(`http://localhost/dashboard/login?error=${code}`);
      answer({ "/auth/me": { status: 401, body } });
      let said = "";
      await renderPage("/login", async (host) => {
        await eventually(() => says(host) !== "", 3_000, "what came of it");
        said = says(host);
      });
      return said;
    };
    expect(await back("pro_off", { error: "unauthorized" })).toBe(KEPT_OUT.plain);
    // Somebody kept out who then tries another account of theirs: that one's answer, not the first one's again.
    expect(await back("no_account", KEPT_OUT)).toContain("has no access here");
    // Theirs to put right, and where: trying again as it is brings the same answer.
    expect(await back("email_unverified", { error: "unauthorized" })).toMatch(/is not verified.+Verify it with /);
  });
});
