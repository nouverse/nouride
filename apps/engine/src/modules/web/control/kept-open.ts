/**
 * A route that works for longer than the server keeps a silent connection (a minute), before it answers.
 *
 * Bun closes a connection nothing has crossed for its idle time, at work or not, unless the request brought a body. So a
 * read or a delete that walks a large folder was cut while it worked, and its caller told that Nouride did not answer.
 */

import type { MiddlewareHandler } from "hono";
import type { ControlEnv } from "./types.ts";

export const keptOpen: MiddlewareHandler<{ Bindings: ControlEnv }> = async (c, next) => {
  c.env?.keepOpen?.(0);
  await next();
};
