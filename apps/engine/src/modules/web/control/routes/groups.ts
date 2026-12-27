/**
 * The rooms the agents talk in — the Groups page (0.7.24), beside People.
 *
 * A flat list: a WhatsApp group, a Telegram group, a Discord channel or thread, a dashboard room — each with its name,
 * the agents with a conversation there and who spoke there lately (`pipeline/known-rooms.ts`). A rename is an admin's,
 * as an edit on People is: it is what `send` takes a group's name as.
 *
 * And who answers a message there that tags nobody: the room's own setting, the one `/mention` writes from the room
 * (`pipeline/room-mention.store.ts`), read and set here, so what either says the other shows. An admin's, as in the
 * chat. A room made in the dashboard takes it too, for one of its members: the router answers there by its member
 * list, and an agent named that is not on it is no agent to it (`pipeline/inbound.ts`).
 */

import type { GroupRecord, UntaggedAnswer } from "@nouride/wire";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { untaggedAnswer } from "../untagged.ts";
import { mayOpen, readerOf, Spoke } from "../whose.ts";

/** The platforms whose adapter says who comes to a group and goes from it. */
const SAYS_WHO_COMES = new Set(["whatsapp"]);

/**
 * Who answers a message there that tags nobody, and, where its platform says who comes and goes, whether its agent is
 * told.
 */
function answerOf(deps: ControlDeps, group: Pick<GroupRecord, "platform" | "gatewayId" | "chatId">): UntaggedAnswer & Pick<GroupRecord, "tellsPeople"> {
  const tells = SAYS_WHO_COMES.has(group.platform) ? deps.pipeline.roomPeopleTold(group.platform, group.chatId) : null;
  return { ...untaggedAnswer(deps, group), ...(tells === null ? {} : { tellsPeople: tells }) };
}

export function registerGroupRoutes(control: ControlApp, deps: ControlDeps): void {
  /** Every group for an admin; for anyone else the ones their person spoke in, and the rooms they may open (`whose.ts`). */
  control.get("/groups", (c) => {
    const reader = readerOf(c.get("principal"), deps.ctx.config.people);
    const spoke = new Spoke(deps, reader);
    const groups = deps.pipeline
      .knownRooms()
      .filter((group) => reader.everyone || (group.dashboard ? mayOpen(deps, reader, group, spoke) : spoke.in(group.gatewayId, group.chatId)))
      .map((group) => ({ ...group, ...answerOf(deps, group) }));
    return c.json({ groups } satisfies { groups: GroupRecord[] });
  });

  /**
   * Who answers a message that tags nobody in one room: `{ gatewayId, chatId, mention }`, `mention` one of `required`
   * (a tag is needed), `default` (the room's own setting gone) or `agent` with the `agent` that answers.
   */
  control.post("/groups/mention", async (c) => {
    if (!atLeast(c.get("principal"), "admin")) return c.json({ error: "admin only" }, 403);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const gatewayId = typeof body.gatewayId === "string" ? body.gatewayId.trim() : "";
    const chatId = typeof body.chatId === "string" ? body.chatId.trim() : "";
    if (!gatewayId || !chatId) return c.json({ error: "gatewayId and chatId are required" }, 400);
    const group = deps.pipeline.knownRooms().find((one) => one.gatewayId === gatewayId && one.chatId === chatId);
    if (!group) return c.json({ error: "no such room", plain: "That room is not there any more. Reload the page." }, 404);
    const agent = typeof body.agent === "string" ? body.agent.trim() : "";
    if (body.mention !== "required" && body.mention !== "default" && body.mention !== "agent") {
      return c.json({ error: "mention is one of `required`, `default`, `agent`" }, 400);
    }
    if (body.mention === "agent" && !deps.registry.enabled().some((one) => one.config.id === agent)) {
      return c.json({ error: `no agent \`${agent}\``, plain: "That agent is not there any more. Reload the page." }, 400);
    }
    // A room with a member list is answered by it. Naming an agent that is not on it would be kept and never used: the
    // page would say that agent answers, and the router would go on as if nobody had been named.
    if (group.dashboard && body.mention === "agent" && !(deps.rooms?.membersOf(gatewayId, chatId) ?? []).includes(agent)) {
      return c.json({ error: `\`${agent}\` is not in this room`, plain: "That agent is not in this room. Add it to the room first." }, 400);
    }
    const choice = body.mention === "default" ? null : body.mention === "required" ? ({ requireMention: true } as const) : ({ requireMention: false, answerer: agent } as const);
    if (!deps.pipeline.setRoomMention(group.platform, chatId, choice, c.get("principal").actor)) {
      return c.json({ error: "no room settings on this daemon", plain: "This cannot be changed on this server." }, 400);
    }
    deps.audit.record({ action: "room_mention_set", actor: c.get("principal").actor, details: { gatewayId, chatId, mention: body.mention, ...(body.mention === "agent" ? { agent } : {}) } });
    return c.json({ ok: true, ...answerOf(deps, group) } satisfies { ok: boolean } & UntaggedAnswer);
  });

  /**
   * Whether a group's agent is told when a person joins or leaves it: `{ gatewayId, chatId, on }`. Each such line
   * starts a turn, so it is an admin's to switch on, a group at a time.
   */
  control.post("/groups/people", async (c) => {
    if (!atLeast(c.get("principal"), "admin")) return c.json({ error: "admin only" }, 403);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const gatewayId = typeof body.gatewayId === "string" ? body.gatewayId.trim() : "";
    const chatId = typeof body.chatId === "string" ? body.chatId.trim() : "";
    if (!gatewayId || !chatId) return c.json({ error: "gatewayId and chatId are required" }, 400);
    if (typeof body.on !== "boolean") return c.json({ error: "on is true or false" }, 400);
    const group = deps.pipeline.knownRooms().find((one) => one.gatewayId === gatewayId && one.chatId === chatId);
    if (!group) return c.json({ error: "no such room", plain: "That room is not there any more. Reload the page." }, 404);
    if (!SAYS_WHO_COMES.has(group.platform) || !deps.pipeline.setRoomPeopleTold(group.platform, chatId, body.on)) {
      return c.json({ error: "this room's platform does not say who joins or leaves", plain: "This can be switched on for a WhatsApp group only." }, 400);
    }
    deps.audit.record({ action: "room_people_told_set", actor: c.get("principal").actor, details: { gatewayId, chatId, on: body.on } });
    return c.json({ ok: true, tellsPeople: body.on } satisfies { ok: boolean; tellsPeople: boolean });
  });

  /** Rename one: `{ gatewayId, chatId, title }`. An empty title clears the rename, and the platform's name is back. */
  control.post("/groups", async (c) => {
    if (!atLeast(c.get("principal"), "admin")) return c.json({ error: "admin only" }, 403);
    const body = ((await jsonBody(c)) ?? {}) as Record<string, unknown>;
    const gatewayId = typeof body.gatewayId === "string" ? body.gatewayId.trim() : "";
    const chatId = typeof body.chatId === "string" ? body.chatId.trim() : "";
    if (!gatewayId || !chatId) return c.json({ error: "gatewayId and chatId are required" }, 400);
    if (typeof body.title !== "string") return c.json({ error: "title is required (empty clears the name)" }, 400);
    const renamed = deps.pipeline.renameRoom(gatewayId, chatId, body.title);
    if (!renamed.ok) {
      const plain =
        renamed.why === "long"
          ? "That name is too long. Try a shorter one."
          : renamed.why === "connection"
            ? "That room's chat connection is not there any more. Reload the page."
            : "Room names cannot be changed on this server.";
      return c.json({ error: renamed.reason, plain }, 400);
    }
    deps.audit.record({ action: "room_renamed", actor: c.get("principal").actor, details: { gatewayId, chatId, title: body.title.trim() || null } });
    return c.json({ ok: true, ...(renamed.name ? { name: renamed.name } : {}) } satisfies { ok: boolean; name?: string });
  });
}
