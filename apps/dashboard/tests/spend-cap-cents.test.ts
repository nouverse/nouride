/**
 * The daily spend cap in dollars and cents. An amount such as 1.10 times a hundred is not a whole number in floating
 * point, which the card read as more than two decimals.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { eventually } from "./wait.ts";
import { useBorrowedGlobals } from "./borrowed-globals.ts";

const GLOBALS = ["window", "document", "navigator", "localStorage", "HTMLElement", "Element", "Node"] as const;
let dom: Window;
let realFetch: typeof fetch;

const borrow = useBorrowedGlobals();

beforeAll(() => {
  dom = new Window({ url: "http://localhost/dashboard/" });
  borrow(dom, GLOBALS);
  realFetch = globalThis.fetch;
});

const mounted: { unmount(): void }[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) root.unmount();
  globalThis.fetch = realFetch;
  dom.document.body.innerHTML = "";
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("the spend cap card", () => {
  test("a cap of 1.10 is an amount it takes", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://localhost").pathname;
      if (path === "/api/control/policy/spend") return json({ maxDailyCostUsd: 1.1, alertThresholdPct: 80, spentTodayUsd: 0, unpricedRequests: 0, editable: true });
      if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role: "admin" });
      return json({ error: "not found" }, 404);
    }) as typeof fetch;
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { ToastProvider } = await import("@/commons/components/ui/toast");
    const { SpendCapControl } = await import("@/modules/agents/components/SpendCapControl");
    const host = dom.document.createElement("div");
    dom.document.body.appendChild(host);
    const root = createRoot(host as unknown as Element);
    mounted.push(root);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root.render(React.createElement(QueryClientProvider, { client }, React.createElement(ToastProvider, null, React.createElement(SpendCapControl))));

    await eventually(() => host.querySelector("input") !== null);
    expect(host.querySelector("[role=alert]")).toBeNull();
  });
});
