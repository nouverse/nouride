/**
 * The dashboard page a message was written from, as `POST /chat/send` takes it in `page`: an address and what the page
 * is called, in words, and what it is about where it says. The chat that floats over the dashboard's pages sends it.
 *
 * Anything else is no page, never a refusal: a message is not lost for a line beside it. What is said of it to the
 * model is cut and made safe where it is said (`pageNote` in `pipeline/messages.ts`).
 */

import type { OpenInPane, OpenPage } from "@nouride/shared";
import { liveEditOf } from "@/modules/live-edit/index.ts";
import type { Principal } from "@/modules/users/auth.ts";
import type { ControlDeps } from "./types.ts";
import { thingOfMission, thingsFor } from "./whose.ts";

/**
 * The page a body names, to hand on with its message, and nothing where it names none. `knows`: the kinds of thing a
 * page may hold open for an agent to change in place; what a page sends of any other kind is left behind.
 */
export function pageOf(raw: unknown, knows: (kind: string) => boolean = () => false): { page?: OpenPage } {
  const page = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (typeof page.path !== "string" || !page.path.trim() || typeof page.title !== "string") return {};
  return { page: { path: page.path, title: page.title, ...(typeof page.subject === "string" && page.subject.trim() ? { subject: page.subject } : {}), ...liveEditOf(page.liveEdit, knows) } };
}

/** The longest id taken: a page's path in an agent's folder is the long one. */
const OPEN_ID_MAX = 512;

/**
 * What a body says the panel beside the chat has open (`open`), to hand on with its message, and nothing where it
 * says none or says it in another shape: a kind the panel has, an id of one line, a second that is a whole number.
 * Whether there is such a thing is looked up where the line is written.
 */
export function openOf(raw: unknown): { open?: OpenInPane } {
  const open = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if ((open.kind !== "artifact" && open.kind !== "file" && open.kind !== "mission") || typeof open.id !== "string") return {};
  // Nothing a path or a turn's id does not hold: no line break or other control character, and not without end.
  if (!open.id || open.id.length > OPEN_ID_MAX || /[\u0000-\u001f\u007f]/.test(open.id)) return {};
  const at = typeof open.at === "number" && Number.isFinite(open.at) && open.at >= 0 ? { at: Math.floor(open.at) } : {};
  return { open: { kind: open.kind, id: open.id, ...at } };
}

/** Where a message was written, as its body says where the client knows: the dashboard page, and what the panel beside the chat had open. */
export interface WrittenFrom {
  page?: unknown;
  open?: unknown;
}

/** Both, read from a body as `pageOf` and `openOf` read each. */
export function writtenFrom(body: WrittenFrom, knows: (kind: string) => boolean): { page?: OpenPage; open?: OpenInPane } {
  return { ...pageOf(body.page, knows), ...openOf(body.open) };
}

/** The mission a dashboard page's address is of. */
const MISSION_PAGE = /\/missions\/(msn_[^/?#]+)/;

/**
 * The same, held to what this reader may see, with a mission said as what is open: the one in the panel beside the chat,
 * or the one whose own page the chat floats over. A mission that is gone, or not theirs to see, is not passed on.
 */
export function writtenThere<From extends { page?: OpenPage; open?: OpenInPane }>(deps: ControlDeps, principal: Principal, from: From): From {
  const { open, ...rest } = from;
  if (open && open.kind !== "mission") return from;
  const id = open?.id ?? MISSION_PAGE.exec(from.page?.path ?? "")?.[1];
  const mission = id ? deps.missions?.get(id) : null;
  const seen = mission && thingsFor(deps, principal).sees(thingOfMission(mission));
  return { ...rest, ...(seen ? { open: { kind: "mission", id: mission.id } } : {}) } as From;
}
