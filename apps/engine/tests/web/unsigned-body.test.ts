/**
 * What somebody sends who is not signed in: read as far as a sign-in goes and no further, whatever it says of itself. The
 * daemon does nothing else while it reads, and thirty million letters of empty lists there took the better part of a
 * second and nine hundred megabytes, from anybody who can open the sign-in page.
 */

import { expect, test } from "bun:test";
import { Hono } from "hono";
import { controlGuard } from "@/modules/web/control/guard.ts";
import { registerAuthRoutes, signInLimits } from "@/modules/web/control/routes/auth.ts";
import { registerDeviceRoutes } from "@/modules/web/control/routes/devices.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";

/** The control API with the sign-in's own routes, and each name and device's token that reached what checks them. */
function signIn() {
  const checked: string[] = [];
  const deps = {
    token: "control-token-for-the-test",
    ctx: { config: { dashboard: {} } },
    audit: { record: () => {} },
    users: { verify: async (name: string) => (checked.push(name), null), byId: () => null },
    devices: { use: (token: string) => (checked.push(token), null) },
  } as unknown as ControlDeps;
  const control = new Hono() as unknown as ControlApp;
  control.use("*", controlGuard(deps));
  registerAuthRoutes(control, deps, signInLimits());
  registerDeviceRoutes(control, deps, signInLimits());
  const app = new Hono().route("/api/control", control as unknown as Hono);
  return { checked, post: (path: string, body: string | ReadableStream<Uint8Array>) => app.request(`/api/control${path}`, { method: "POST", body, duplex: "half" } as RequestInit) };
}

test("a sign-in goes through whole, and one that is longer is told so with nothing of it checked", async () => {
  const { checked, post } = signIn();
  expect((await post("/auth/login", JSON.stringify({ username: "mira", password: "not hers" }))).status).toBe(401);
  expect((await post("/auth/device", JSON.stringify({ token: "a-device" }))).status).toBe(401);
  expect(checked).toEqual(["mira", "a-device"]);

  for (const [path, body] of [["/auth/login", { username: "mira", password: "x".repeat(20_000) }], ["/auth/device", { token: "x".repeat(20_000) }]] as const) {
    const refused = await post(path, JSON.stringify(body));
    expect([refused.status, await refused.json()]).toEqual([413, { error: "the request is too long", plain: "That is too long to sign in with." }]);
  }
  expect(checked).toHaveLength(2);
});

test("one that says nothing of its length is let go of where it is too long, with the rest of it never read", async () => {
  const { post } = signIn();
  let read = 0;
  const pieces = new ReadableStream<Uint8Array>({ pull: (controller) => (read++, controller.enqueue(new TextEncoder().encode("{},".repeat(1_000)))) }, { highWaterMark: 0 });
  expect((await post("/auth/login", pieces)).status).toBe(413);
  expect(read).toBeLessThan(10);
});
