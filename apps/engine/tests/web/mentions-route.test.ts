/**
 * `POST /mentions` saves both of its settings or neither.
 */

import { expect, test } from "bun:test";
import { Hono } from "hono";
import { registerMentionRoutes } from "@/modules/web/control/routes/mentions.ts";

test("a hop limit that is refused leaves the other setting unwritten", async () => {
  const written: string[] = [];
  const save = (name: string) => async () => (written.push(name), { ok: true });
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "u1" } });
    await next();
  });
  registerMentionRoutes(app as never, { settings: { setMentionsEnabled: save("enabled"), setMentionMaxHops: save("hops") }, ctx: { config: { agents: {} } } } as never);
  const send = async (body: unknown) => (await app.request("/mentions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;

  expect(await send({ mentionsEnabled: false, mentionMaxHops: 99 })).toBe(400);
  expect(await send({ mentionsEnabled: false, mentionMaxHops: "3" })).toBe(400);
  expect(written).toEqual([]);
  expect(await send({ mentionsEnabled: false, mentionMaxHops: 3 })).toBe(200);
  expect(written).toEqual(["enabled", "hops"]);
});
