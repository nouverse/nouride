/**
 * A tab for a page whose address comes later (`commons/lib/open-in-tab.ts`): opened in the press itself, sent on once
 * the daemon has answered, and closed where it answers no. A connector's sign-in is the first to use it; the License
 * page's own is `mount-license.test.ts`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { openTabAhead } from "@/commons/lib/open-in-tab";
import { answer, dom, press, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

interface Tab {
  opener: unknown;
  closed: boolean;
  location: { href: string };
  close(): void;
}

let undo: (() => void)[] = [];
afterEach(() => {
  for (const one of undo.reverse()) one();
  undo = [];
});

/** What the browser does when a page asks for a tab: opens one, or `null` where it refuses. */
function opening(open: () => Tab | null): void {
  const source = dom as unknown as { open: unknown };
  const real = source.open;
  source.open = open;
  undo.push(() => void (source.open = real));
}
const blank = (): Tab => {
  const tab: Tab = { opener: "the page", closed: false, location: { href: "about:blank" }, close: () => void (tab.closed = true) };
  return tab;
};

describe("a tab opened ahead of its address", () => {
  test("is sent there once it is known, and cannot reach back into this page", () => {
    const tab = blank();
    opening(() => tab);
    expect(openTabAhead().go("https://app.nouverse.tech/connect?code=Y0FT-J72N")).toBe(true);
    expect(tab).toMatchObject({ opener: null, location: { href: "https://app.nouverse.tech/connect?code=Y0FT-J72N" } });
  });

  test("closed by the person meanwhile, or refused by the browser, it is none, and the page offers the link instead", () => {
    const tab = blank();
    opening(() => tab);
    const ahead = openTabAhead();
    tab.closed = true;
    expect(ahead.go("https://app.nouverse.tech/connect")).toBe(false);
    expect(tab.location.href).toBe("about:blank");

    opening(() => null);
    const refused = openTabAhead();
    expect(refused.go("https://app.nouverse.tech/connect")).toBe(false);
    expect(() => refused.close()).not.toThrow();
  });

  test("none is asked for in Nouride Home, whose window has no tabs", () => {
    const before = Object.getOwnPropertyDescriptor(navigator, "userAgent");
    Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (Linux; Android 15; wv) Chrome/131.0 Mobile Safari/537.36 NourideHome/2", configurable: true });
    undo.push(() => {
      if (before) Object.defineProperty(navigator, "userAgent", before);
      else delete (navigator as unknown as { userAgent?: string }).userAgent;
    });
    let asked = 0;
    opening(() => {
      asked += 1;
      return blank();
    });
    expect(openTabAhead().go("https://app.nouverse.tech/connect")).toBe(false);
    expect(asked).toBe(0);
  });
});

describe("a connector's sign-in", () => {
  const LIBRARY = WIRE["/mcp/library"] as { servers: Record<string, unknown>[] };
  const waiting = { servers: LIBRARY.servers.map((server) => (server.name === "notion" ? { ...server, needsLogin: true } : server)) };
  const START = "/mcp/library/notion/oauth/start";

  /** Connect pressed, and the page once the daemon has answered. */
  async function connected(answered: { status: number; body: unknown }, words: string): Promise<Tab[]> {
    const tabs: Tab[] = [];
    opening(() => {
      const tab = blank();
      tabs.push(tab);
      return tab;
    });
    const { restore } = recordPosts({ [START]: answered });
    undo.push(restore);
    answer({ "/mcp/library": { status: 200, body: waiting } });
    await renderPage("/mcp", async (host) => {
      await eventually(() => host.textContent!.includes("Needs a login before its tools work."), 3_000, "the server that waits for a login");
      press(host, "Connect");
      // In the press, before the daemon said where: a browser lets no tab be opened later.
      expect(tabs).toHaveLength(1);
      await eventually(() => host.textContent!.includes(words), 3_000, words);
    });
    return tabs;
  }

  test("opens the service's own page in it", async () => {
    const [tab] = await connected({ status: 200, body: { url: "https://mcp.notion.com/authorize?state=1" } }, "Log in on the page that opened");
    expect(tab).toMatchObject({ opener: null, closed: false, location: { href: "https://mcp.notion.com/authorize?state=1" } });
  });

  test("leaves no empty tab where the service says no", async () => {
    const [tab] = await connected({ status: 502, body: { error: "unreachable", plain: "Notion could not be reached just now." } }, "Notion could not be reached just now.");
    expect(tab).toMatchObject({ closed: true, location: { href: "about:blank" } });
  });
});
