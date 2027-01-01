/**
 * The mark an answer of the control API carries beside its words, made from them: the same mark again is the same
 * answer. A page that kept an answer says which one it has, and is sent only what is another by now
 * (`routes/chat-open.ts`).
 */

import type { MiddlewareHandler } from "hono";
import { sha256Text } from "@nouride/runtime";
import { pathOf } from "./guard.ts";

export const MARK_HEADER = "x-nouride-mark";

/** What an answer counts by itself from one second to the next, and nobody is told anything new by: not in its mark. */
const COUNTS: Record<string, readonly string[]> = {
  "/status": ["uptime", "durable"],
  "/health": ["uptime", "memory"],
};

/** The mark of what a route answered. */
export function markOf(path: string, text: string): string {
  const counts = COUNTS[path];
  if (!counts) return sha256Text(text).slice(0, 12);
  const said = JSON.parse(text) as Record<string, unknown>;
  for (const name of counts) delete said[name];
  return sha256Text(JSON.stringify(said)).slice(0, 12);
}

/**
 * Whether this is a route's own answer as JSON, which is in memory whole and small: not a file somebody keeps that is
 * JSON too, which goes out as it lies there, in parts where it is asked for so.
 */
export function inItsWords(answer: Response): boolean {
  const { headers } = answer;
  return Boolean(headers.get("content-type")?.startsWith("application/json")) && !["accept-ranges", "content-disposition", "content-encoding"].some((name) => headers.has(name));
}

/** Marks the answer to every read, on its way out. */
export const marked: MiddlewareHandler = async (c, next) => {
  await next();
  if (c.req.method !== "GET" || c.res.status !== 200 || !inItsWords(c.res)) return;
  const text = await c.res.text();
  const headers = new Headers(c.res.headers);
  headers.set(MARK_HEADER, markOf(pathOf(c), text));
  c.res = new Response(text, { headers });
};
