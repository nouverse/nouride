/**
 * A bot's profile on its connection's card (`gateways/bot-profile.ts`): read, and updated, each for one connection.
 *
 *   GET  /gateways/:id/profile   what its platform shows now, what each field may hold, and what was last set from here
 *   POST /gateways/:id/profile   { name?, bio?, picture?: { jpeg (base64), drawn }, keepPicture? }   what became of each
 *
 * An admin's, both, as adding a connection is: what is set is what everybody who meets the bot sees. Each update is on the
 * record with who asked for it. A platform that does not answer is a 424 and not a 502, which the dashboard takes for
 * Nouride itself not answering.
 */

import type { ProfileField } from "@nouride/shared";
import type { ConnectionProfile, ProfileUpdated } from "@nouride/wire";
import type { NoProfile, ProfileUpdateAsked } from "@/modules/gateways/bot-profile.ts";
import { atLeast } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { INCOMPLETE, NO_CONNECTION, NOT_RUNNING } from "../plain.ts";

/** A picture's most, whole: the card draws a small square of flat colours, which is a fraction of it. */
const PICTURE_MAX_BYTES = 1024 * 1024;
/** The picture in base64, a third more than its bytes, with the texts beside it and some room. */
const BODY_MAX = Math.ceil((PICTURE_MAX_BYTES * 4) / 3) + 64 * 1024;
/** What a picture was drawn from is a short word of the dashboard's own. */
const DRAWN_MAX = 100;

const ADMINS = { error: "admin only", plain: "Only an admin can change a bot's profile." };
const TOO_LARGE = { error: `the picture is larger than ${PICTURE_MAX_BYTES} bytes`, plain: "That picture is too large. Nothing was changed." };
const NOT_JPEG = { error: "the picture is not a whole JPEG", plain: "That picture is not one a chat app takes. Nothing was changed. Reload the page and try again." };

/** Why there is no profile to read or change, and the status each is. */
const NONE: Record<NoProfile, { status: 400 | 404 | 409; error: string; plain: string }> = {
  gone: { status: 404, error: "no such gateway", plain: NO_CONNECTION },
  none: { status: 400, error: "this gateway has no profile of a bot's", plain: "This chat connection has no profile to change." },
  down: { status: 409, error: "the gateway is not connected", plain: "This connection is not up right now. Its profile can be changed once it is connected again." },
};

/** A JPEG by its own bytes, its first marker and its last: what a request calls its picture proves nothing. */
const isJpeg = (bytes: Uint8Array): boolean => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9;

type Refused = { status: 400 | 413; error: string; plain: string };

/** The picture a body carries, as bytes. */
function pictureOf(raw: unknown): { picture: Uint8Array; drawn: string } | Refused {
  const { jpeg, drawn } = (raw ?? {}) as { jpeg?: unknown; drawn?: unknown };
  if (typeof jpeg !== "string" || typeof drawn !== "string" || drawn.length > DRAWN_MAX) return { status: 400, ...NOT_JPEG };
  let picture: Uint8Array;
  try {
    picture = Uint8Array.from(atob(jpeg), (char) => char.charCodeAt(0));
  } catch {
    return { status: 400, ...NOT_JPEG };
  }
  if (picture.length > PICTURE_MAX_BYTES) return { status: 413, ...TOO_LARGE };
  return isJpeg(picture) ? { picture, drawn } : { status: 400, ...NOT_JPEG };
}

/** What a body asks to change. A name is one line and a text has no space around it, as both platforms keep them. */
function askedOf(body: Record<string, unknown>): ProfileUpdateAsked | Refused {
  const picture = body.picture === undefined ? undefined : pictureOf(body.picture);
  if (picture && "status" in picture) return picture;
  const change = {
    ...(typeof body.name === "string" ? { name: body.name.trim().replace(/\s+/g, " ") } : {}),
    ...(typeof body.bio === "string" ? { bio: body.bio.trim() } : {}),
    ...(picture ? { picture: picture.picture } : {}),
  };
  if (Object.keys(change).length === 0) return { status: 400, error: "nothing to change: a name, a bio or a picture", plain: INCOMPLETE };
  return { change, ...(picture ? { drawn: picture.drawn } : {}), ...(body.keepPicture === true ? { keepPicture: true } : {}) };
}

export function registerGatewayProfileRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/gateways/:id/profile", async (c) => {
    if (!atLeast(c.get("principal"), "admin")) return c.json(ADMINS, 403);
    if (!deps.profiles) return c.json({ error: "bots' profiles are not kept in this process", plain: NOT_RUNNING }, 501);
    try {
      const profile = await deps.profiles.read(c.req.param("id"));
      if (typeof profile === "string") return c.json({ error: NONE[profile].error, plain: NONE[profile].plain }, NONE[profile].status);
      return c.json(profile satisfies ConnectionProfile);
    } catch (err) {
      return c.json({ error: `the profile could not be read: ${String(err)}`, plain: "The chat app did not answer, so what this bot shows there is not known right now. Try again in a moment." }, 424);
    }
  });

  control.post("/gateways/:id/profile", async (c) => {
    const principal = c.get("principal");
    if (!atLeast(principal, "admin")) return c.json(ADMINS, 403);
    if (!deps.profiles) return c.json({ error: "bots' profiles are not kept in this process", plain: NOT_RUNNING }, 501);
    if (Number(c.req.header("content-length") ?? 0) > BODY_MAX) return c.json(TOO_LARGE, 413);
    const asked = askedOf((await jsonBody(c)) ?? {});
    if ("status" in asked) return c.json({ error: asked.error, plain: asked.plain }, asked.status);
    const id = c.req.param("id");
    const updated = await deps.profiles.update(id, asked);
    if (typeof updated === "string") return c.json({ error: NONE[updated].error, plain: NONE[updated].plain }, NONE[updated].status);
    const { name, bio } = asked.change;
    const outcome = Object.fromEntries((Object.keys(updated.fields) as ProfileField[]).map((field) => [field, updated.fields[field]!.state]));
    deps.audit.record({ action: "gateway_profile_updated", actor: principal.actor, gatewayId: id, details: { ...outcome, set: { ...(name === undefined ? {} : { name }), ...(bio === undefined ? {} : { bio }) } } });
    return c.json(updated satisfies ProfileUpdated);
  });
}
