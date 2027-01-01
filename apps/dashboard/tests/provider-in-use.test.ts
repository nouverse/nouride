/**
 * A provider card says who names its profile, and Remove is off for each: an agent's own provider, and one it only
 * falls back to, which the daemon refuses to remove just the same.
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
const profile = (name: string) => ({ name, kind: "openai", baseUrl: `https://${name}.example/v1`, apiKeySecret: `${name}_key`, hasKey: true, headers: [] });

describe("who a provider card says names it", () => {
  test("an agent's fallback counts, and is said to be one", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const path = new URL(String(input), "http://localhost").pathname;
      if (path === "/api/control/providers") return json({ providers: [profile("main"), profile("spare"), profile("unused")], editable: true });
      if (path === "/api/control/status") return json({ orchestrator: "nova", agents: [{ id: "nova", displayName: "Nova", provider: "main", fallbacks: [{ provider: "spare", model: "n" }] }], gateways: [] });
      if (path === "/api/control/auth/me") return json({ id: "u1", username: "mira", role: "admin" });
      return json({ error: "not found" }, 404);
    }) as typeof fetch;
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { RouterProvider, createRootRoute, createRouter, createMemoryHistory } = await import("@tanstack/react-router");
    const { default: ModelsPage } = await import("@/modules/models/index.page");
    const { ToastProvider } = await import("@/commons/components/ui/toast");
    const Page = ModelsPage as () => ReturnType<typeof ModelsPage>;
    const route = createRootRoute({ component: () => React.createElement(ToastProvider, null, React.createElement(Page)) });
    const router = createRouter({ routeTree: route, history: createMemoryHistory({ initialEntries: ["/"] }) });
    const host = dom.document.createElement("div");
    dom.document.body.appendChild(host);
    const root = createRoot(host as unknown as Element);
    mounted.push(root);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root.render(React.createElement(QueryClientProvider, { client }, React.createElement(RouterProvider, { router: router as never })));

    const remove = () => [...host.querySelectorAll("button")].map((button) => button as unknown as HTMLButtonElement).filter((button) => /^(Used by|Delete provider)/.test(button.title));
    await eventually(() => remove().length === 3);
    expect(remove().map((button) => [button.title, button.disabled])).toEqual([["Used by: nova", true], ["Used by: nova (fallback)", true], ["Delete provider", false]]);
  });
});
