/**
 * What waits in a collection for an admin's yes, and the answer: a document an agent kept from a chat whose people are
 * fewer than the collection's readers, or a line it wrote there about a file already kept. Everyone who may read the
 * knowledge base sees what waits; an admin decides, and the chat it came from is told. The rest of the knowledge
 * base's routes are `knowledge.ts`.
 */

import type { PendingDocument, SavedDocument } from "@nouride/wire";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { knowledgeRefusal, refusedWords, statusOf } from "./knowledge.ts";

/** Said in the chat a document waited from, once an admin approved it. */
function approvedLine(title: string, collection: string): string {
  return `An admin added "${title}" to ${collection}, so your agents can find it now.`;
}

/** Said there once an admin declined it. */
function declinedLine(title: string, collection: string): string {
  return `An admin did not add "${title}" to ${collection}, so it was not kept.`;
}

/** The same two for a line an agent wrote about a file already in the collection, which waited as a document does. */
function lineApprovedLine(title: string, collection: string): string {
  return `An admin said yes to what was written about "${title}" in ${collection}, so your agents can find it by that now.`;
}

function lineDeclinedLine(title: string, collection: string): string {
  return `An admin said no to what was written about "${title}" in ${collection}, so it was not kept. The file is as it was.`;
}

/** Why a line cannot be said yes to once its file is gone, and the way out. */
const FILE_GONE = "The file this is about is not in the collection any more. Decline it, and it is off this list.";

export function registerKnowledgeWaitingRoutes(control: ControlApp, deps: ControlDeps): void {
  const memory = () => deps.memory!;

  /** Documents saved from a chat into a collection wider than that chat, waiting for an admin's yes. */
  control.get("/knowledge/:id/pending", (c) => {
    const no = knowledgeRefusal(deps, c.get("principal"), "operator");
    if (no) return c.json({ error: no[0] }, no[1]);
    const id = c.req.param("id");
    if (!memory().knowledge.collection(id)) return c.json({ error: `no collection "${id}"` }, 404);
    return c.json({ pending: memory().knowledge.pending(id) } satisfies { pending: PendingDocument[] });
  });

  control.post("/knowledge/:id/pending/:decision", async (c) => {
    const principal = c.get("principal");
    const no = knowledgeRefusal(deps, principal, "admin");
    if (no) return c.json({ error: no[0] }, no[1]);
    const id = c.req.param("id");
    const decision = c.req.param("decision");
    if (decision !== "approve" && decision !== "decline") return c.json({ error: "approve or decline" }, 404);
    const body = await jsonBody(c);
    const path = typeof body?.path === "string" ? body.path : "";
    // Read before the answer moves or deletes it: the chat it came from is told, and its agent knows.
    const waiting = memory().knowledge.pending(id).find((document) => document.path === path);
    const collection = memory().knowledge.collection(id)?.settings.name ?? id;
    const tell = (said: string) => {
      if (!waiting?.chat || !deps.pipeline) return;
      const what = waiting.noteFor !== undefined ? `what you wrote about "${waiting.title}" in ${collection}` : `the document "${waiting.title}" you kept for ${collection}`;
      const note = `An admin answered about ${what}, which waited for a yes. The line below was posted in this chat.`;
      void deps.pipeline.sayInChat(waiting.chat, said, note);
    };
    // A line about a file already there waits as a document does, and is answered in its own words.
    const line = waiting?.noteFor !== undefined;
    if (decision === "decline") {
      if (!memory().knowledge.decline(id, path)) return c.json({ error: `nothing called "${path}" waits in "${id}"` }, 404);
      deps.audit.record({ action: "knowledge_document_declined", actor: principal.actor, details: { collection: id, document: path, ...(line ? { line: true } : {}) } });
      if (waiting) tell(line ? lineDeclinedLine(waiting.title, collection) : declinedLine(waiting.title, collection));
      return c.json({ ok: true } satisfies { ok: true });
    }
    const joined = await memory().knowledge.approve(id, path);
    if (!joined) return c.json({ error: `nothing called "${path}" waits in "${id}"` }, 404);
    if ("refused" in joined) return c.json({ error: joined.refused, plain: line && joined.why === "missing" ? FILE_GONE : refusedWords(joined.why) }, statusOf(joined.why));
    deps.audit.record({ action: "knowledge_document_approved", actor: principal.actor, details: { collection: id, document: joined.path, ...(line ? { line: true } : {}) } });
    if (waiting) tell(line ? lineApprovedLine(waiting.title, collection) : approvedLine(waiting.title, collection));
    return c.json({ saved: { path: joined.path, status: joined.document?.status ?? "indexed", ...(joined.document?.reason ? { reason: joined.document.reason } : {}) } } satisfies { saved: SavedDocument });
  });
}
