/**
 * Everything a page of Chats reads as it opens, in one answer: the conversation, and what is drawn around it.
 *
 * An open made sixteen requests and more. Each is quick here, and each is a round trip to somebody away from home, where
 * that is a third of a second and a browser has six at a time. In place of them the page names what it wants, with the
 * mark of what it holds of each already (`marks.ts`): what still has that mark is named, and not sent. So a conversation
 * that did not change since this device read it is brought up to date by one small answer, and one it never held comes
 * in one answer too.
 *
 * Nothing is read here. A part is what its own route answers, asked of this same API as the one who asks: whose chats
 * are whose, and who may see what, is decided there and nowhere else, and what a route refuses is refused here the same
 * way. Those routes stay what every other reader uses, and what the page reads from again after it has opened.
 */

import type { ChatOpenPayload } from "@nouride/wire";
import { buildHealth } from "@/modules/web/health.ts";
import { inItsWords, MARK_HEADER, markOf } from "../marks.ts";
import type { ControlApp, ControlDeps } from "../types.ts";

/** What is around a conversation, each part by the name the dashboard has for it (`commons/lib/chat-open.ts`). */
const AROUND: Record<string, string> = {
  me: "/auth/me",
  setup: "/setup/state",
  status: "/status",
  chats: "/chat-list",
  approvals: "/approvals",
  access: "/access",
  gateways: "/gateways",
  drafts: "/skills/drafts",
  steps: "/automations/waiting",
  missions: "/missions",
  proposals: "/memory/proposals",
  knowledge: "/knowledge",
  automations: "/automations",
  commands: "/commands",
  health: "/health",
};

/** A conversation with one agent, and a room: the newest of each, as the page draws it at first. */
const ofSession = (id: string): Record<string, string> => ({
  transcript: `/sessions/${id}/turns?limit=30&steps=fold`,
  live: `/sessions/${id}/live?brief=1`,
  notes: `/sessions/${id}/notes`,
  choices: `/chat/choices?session=${id}`,
  artifact: `/sessions/${id}/artifact`,
});
const ofRoom = (id: string): Record<string, string> => ({
  transcript: `/rooms/${id}/turns?limit=30&steps=fold`,
  live: `/rooms/${id}/live`,
  room: `/rooms/${id}`,
  pins: `/rooms/${id}/pins`,
});

/**
 * How long a part may keep the others waiting. Those read from the database are answered by then whatever the machine
 * does; one that waits for something else, as a coding CLI that has to start to say what it offers, is left out.
 */
const LATE_MS = 300;

/** The most of a part around the conversation that goes with it, in characters: a list of a hundred missions would hold up the messages. */
const LARGE = 16_000;

interface Answer {
  status: number;
  mark: string | null;
  text: string;
}

export function registerChatOpenRoute(control: ControlApp, deps: ControlDeps): void {
  control.get("/chat/open", async (c) => {
    const [room, session] = [c.req.query("room"), c.req.query("session")].map((id) => id && encodeURIComponent(id));
    const routes = { ...AROUND, ...(room ? ofRoom(room) : session ? ofSession(session) : {}) };
    const asked = (c.req.query("since") ?? Object.keys(routes).join(",")).split(",").map((part) => part.split("."));
    // Each once, however often it is named: one part is one read.
    const wanted = new Map(asked.flatMap(([name = "", held]) => (Object.hasOwn(routes, name) ? [[name, held] as const] : [])));

    const as = new Headers({ accept: "application/json" });
    for (const name of ["cookie", "x-nouride-token"]) {
      const value = c.req.header(name);
      if (value) as.set(name, value);
    }
    const answerOf = async (route: string): Promise<Answer | null> => {
      if (route === AROUND.health) {
        const text = JSON.stringify(buildHealth(deps.ctx).payload);
        return { status: 200, mark: markOf(route, text), text };
      }
      const answer = await control.request(route, { headers: as }, c.env);
      return inItsWords(answer) ? { status: answer.status, mark: answer.headers.get(MARK_HEADER), text: await answer.text() } : null;
    };
    const late = new Promise<null>((resolve) => AbortSignal.timeout(LATE_MS).addEventListener("abort", () => resolve(null), { once: true }));
    const answers = await Promise.all([...wanted].map(async ([name, held]) => ({ name, held, answer: await Promise.race([answerOf(routes[name]!), late]) })));

    const open: ChatOpenPayload = { ...(deps.events ? { epoch: deps.events.epoch } : {}), same: [], parts: {} };
    for (const { name, held, answer } of answers) {
      if (!answer) continue;
      if (held && answer.mark === held) open.same.push(name);
      else if (name in AROUND && answer.text.length > LARGE) continue;
      else open.parts[name] = { status: answer.status, ...(answer.mark ? { mark: answer.mark } : {}), data: JSON.parse(answer.text) as unknown };
    }
    return c.json(open satisfies ChatOpenPayload);
  });
}
