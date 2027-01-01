/**
 * A sign-in by device code through the gateway: this side only waits, asking whether it was approved. One request that
 * failed stopped the asking for good, and an approval given afterwards was never seen.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { dom, press, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const lent = borrowedGlobals();
const mounted: { unmount(): void }[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) root.unmount();
  lent.giveBack();
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("waiting for a device code's approval", () => {
  test("goes on after a request that failed", async () => {
    let asked = 0;
    lent.borrow({
      fetch: (async (input: RequestInfo | URL) => {
        const path = new URL(String(input), "http://localhost").pathname;
        if (path.endsWith("/accounts/add")) return json({ step: "device_flow", device_code: "d1", user_code: "ABCD-1234", interval: 3, expires_in: 600 });
        if (path.endsWith("/device-status")) return (asked += 1) === 1 ? json({ error: "bad gateway" }, 502) : json({ status: "success" });
        return json([{ id: "p", displayName: "P", accountCount: 0, accountLimit: null, isCustom: false, accountFlow: "device-code" }]);
      }) as unknown,
    });
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { ConnectAccounts } = await import("@/modules/setup/ConnectAccounts");
    const host = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.appendChild(host as never);
    const root = createRoot(host);
    mounted.push(root);
    root.render(React.createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, React.createElement(ConnectAccounts, { mount: "/llm-gateway" })));
    const text = () => host.textContent ?? "";
    await eventually(() => text().includes("Sign in"), 3_000, "the provider");
    press(host, "Sign in");
    await eventually(() => text().includes("ABCD-1234"), 3_000, "the code");
    await eventually(() => text().includes("trying again"), 5_000, "the failed request said");
    // Approved: the row closes by itself.
    await eventually(() => !text().includes("ABCD-1234"), 5_000, "asked again and done");
    expect(asked).toBe(2);
  }, 20_000);
});
