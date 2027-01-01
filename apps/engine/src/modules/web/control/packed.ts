/**
 * The control API's answers, packed with gzip for whoever takes them so: a conversation of a hundred turns is 77 kB as
 * it is written and 11 kB packed, and on a slow link that is most of the wait for it.
 *
 * Every answer a route gives in its own words, a refusal too, from the length where packing gains anything. Never the
 * event stream: a proxy in front holds a packed one back until there is more of it. Nor a file, which goes out as it
 * lies there (`inItsWords`). The dashboard's own scripts are packed by its build (`dashboard-files.ts`).
 */

import type { MiddlewareHandler } from "hono";
import { gzipTextAside } from "@nouride/runtime";
import { pickEncoding } from "@/modules/web/dashboard-files.ts";
import { inItsWords } from "./marks.ts";

/** From how many characters on an answer is packed: a shorter one goes in the same one packet either way. */
const WORTH_PACKING = 1_024;

export const packed: MiddlewareHandler = async (c, next) => {
  await next();
  if (!inItsWords(c.res)) return;
  const text = await c.res.text();
  const { status, headers: said } = c.res;
  const headers = new Headers(said);
  let body: string | Uint8Array<ArrayBuffer> = text;
  if (text.length >= WORTH_PACKING) {
    // Whichever is sent: a cache in front keeps one for those who take it packed, and one for those who do not.
    headers.append("vary", "accept-encoding");
    if (pickEncoding(c.req.header("accept-encoding"), ["gzip"])) {
      body = await gzipTextAside(text);
      headers.set("content-encoding", "gzip");
      headers.delete("content-length");
    }
  }
  // Let go of first: what stands there gives its headers to the one that takes its place.
  c.res = undefined;
  c.res = new Response(body, { status, headers });
};
