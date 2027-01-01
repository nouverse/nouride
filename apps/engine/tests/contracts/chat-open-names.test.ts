/**
 * The page and the daemon name the parts of an opening the same (`GET /chat/open`): what the dashboard would read at a
 * path by itself (`commons/lib/chat-parts.ts`) is what the daemon's route answers under that name. One renamed or moved
 * on one side alone would be left out of the answer without a word, and each page would go back to a request for it.
 */

import { expect, test } from "bun:test";
import { Hono } from "hono";
import type { ChatOpenPayload } from "@nouride/wire";
import { AROUND, askedOf, WHO, type AskedPart } from "../../../dashboard/src/commons/lib/chat-parts.ts";
import { registerChatOpenRoute } from "@/modules/web/control/routes/chat-open.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";

/** Every route answers with where it was asked. */
const control = new Hono() as unknown as ControlApp;
registerChatOpenRoute(control, { ctx: { config: {}, gateways: new Map(), startedAt: 0 } } as unknown as ControlDeps);
control.get("*", (c) => c.json({ asked: c.req.url.replace(/^https?:\/\/[^/]+/, "") }));

test.each([
  ["a conversation with an agent", "session=ses%2F1", askedOf({ sessionId: "ses/1" })],
  ["a room", "room=room%201", askedOf({ roomChatId: "room 1" })],
])("%s", async (_, query, place) => {
  const parts: readonly AskedPart[] = [...WHO, ...AROUND, ...place].filter(({ name }) => name !== "health");
  const { parts: answered } = (await (await control.request(`/chat/open?${query}&since=${parts.map(({ name }) => name).join(",")}`)).json()) as ChatOpenPayload;
  const where = Object.fromEntries(Object.entries(answered).map(([name, part]) => [name, (part.data as { asked: string }).asked]));
  // The first look at what goes on there is all of it, which the page asks for as "after 0", and the daemon as the brief one.
  const first = (path: string) => path.replace("?after=0", "?brief=1");
  expect(where).toEqual(Object.fromEntries(parts.map(({ name, path }) => [name, first(path.replace("/api/control", ""))])));
});
