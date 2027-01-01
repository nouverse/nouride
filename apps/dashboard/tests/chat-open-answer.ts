/**
 * The control API's answers as the daemon words them, for a mounted page: each with the mark of its words
 * (`web/control/marks.ts` in the engine), and `GET /chat/open` (`routes/chat-open.ts` there) from what a test has each
 * route answer. Each part asked for is in it with its mark, or by its name alone where the page has it with that mark; one
 * that does not answer is left out, as the daemon leaves out one that keeps the others waiting.
 */

import { createHash } from "node:crypto";
import type { ChatOpenPayload } from "@nouride/wire";

const MARK = "x-nouride-mark";

/** Which life of its database the daemon answers from (`ChatOpenPayload.epoch`): another one, once it was put back to an older state. */
let life = "one";
export const livesAs = (epoch: string): void => void (life = epoch);

export function json(body: unknown, status = 200): Response {
  const words = JSON.stringify(body);
  return new Response(words, { status, headers: { "content-type": "application/json", ...(status === 200 ? { [MARK]: createHash("sha256").update(words).digest("hex").slice(0, 12) } : {}) } });
}

export async function chatOpenAnswer(query: URLSearchParams, read: (path: string) => Promise<Response>): Promise<Response> {
  const { AROUND, askedOf, WHO } = await import("@/commons/lib/chat-parts");
  const parts = [...WHO, ...AROUND, ...askedOf({ sessionId: query.get("session") ?? undefined, roomChatId: query.get("room") ?? undefined })];
  const asked = new Map((query.get("since") ?? parts.map(({ name }) => name).join(",")).split(",").map((part) => part.split(".") as [string, string | undefined]));
  const open: ChatOpenPayload = { epoch: life, same: [], parts: {} };
  for (const { name, path } of parts) {
    if (!asked.has(name)) continue;
    const answer = await Promise.race([read(path), new Promise<null>((resolve) => setTimeout(() => resolve(null), 0))]);
    if (!answer) continue;
    const mark = answer.headers.get(MARK);
    if (mark && asked.get(name) === mark) open.same.push(name);
    else open.parts[name] = { status: answer.status, ...(mark ? { mark } : {}), data: await answer.json() };
  }
  return json(open);
}
