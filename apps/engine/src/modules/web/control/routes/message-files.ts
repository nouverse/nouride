/** The bytes of a file sent in a room or a group, addressed by its message and its place in it (`said-files.ts`). */

import { chatFileResponse } from "../file-response.ts";
import { keptFile } from "../said-files.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { mayOpen, readerOf } from "../whose.ts";

export function registerMessageFileRoute(control: ControlApp, deps: ControlDeps): void {
  control.get("/chats/:gatewayId/:chatId/messages/:messageId/files/:index", (c) => {
    const where = { gatewayId: c.req.param("gatewayId"), chatId: c.req.param("chatId") };
    const message = mayOpen(deps, readerOf(c.get("principal"), deps.ctx.config.people), where) ? deps.roomMessages?.find(where.gatewayId, where.chatId, c.req.param("messageId")) : null;
    const index = Number.parseInt(c.req.param("index"), 10);
    const said = message?.attachments?.[index];
    const kept = message && said ? keptFile(deps, message, index) : null;
    if (!said || !kept) return c.json({ error: "no such file" }, 404);
    return chatFileResponse(kept.path, kept.bytes, c.req.header("range"), said);
  });
}
