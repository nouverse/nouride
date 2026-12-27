/**
 * A Discord bot's own profile: its username and avatar, which are one request and taken or refused together, and its
 * bio, which is its application's description and a request of its own.
 */

import { DiscordAPIError, RateLimitError, Routes, type APIApplication, type APIUser, type Client, type RateLimitData } from "discord.js";
import type { BotProfile, ProfileChange, ProfileLimits, ProfileOutcome, ProfileWritten } from "@nouride/shared";
import { outcomeOf, outsideLimits, PROFILE_READ_MS, PROFILE_WRITE_MS } from "../../commons/profile.ts";

type Rest = Client["rest"];

/** Discord's own limits: a username's rules, and what the description of an application holds. */
const DISCORD_PROFILE: ProfileLimits = {
  name: { min: 2, max: 32, without: ["@", "#", ":", "```", "discord"], not: ["everyone", "here"] },
  bio: { max: 400 },
  nameWithPicture: true,
};

const ACCOUNT = Routes.user();
const APPLICATION = Routes.currentApplication();

/**
 * The limits discord.js throws rather than waits out in silence (`rejectOnRateLimit`): those of a profile's two routes,
 * so a card says when to try again. The route whole, never its beginning: `/users/@me/channels` opens the direct message
 * a reply goes to, and a reply does wait.
 */
export function saysItsLimit(limit: Pick<RateLimitData, "route">): boolean {
  return limit.route === ACCOUNT || limit.route === APPLICATION;
}

export async function readDiscordProfile(rest: Rest): Promise<BotProfile> {
  const signal = AbortSignal.timeout(PROFILE_READ_MS);
  const [account, application] = await Promise.all([rest.get(ACCOUNT, { signal }) as Promise<APIUser>, rest.get(APPLICATION, { signal }) as Promise<APIApplication>]);
  return { name: account.username, bio: application.description, ...(account.avatar ? { pictureId: account.avatar } : {}), limits: DISCORD_PROFILE };
}

/**
 * What a failed request says of its fields. A limit comes as discord.js's own error, with the time Discord named or its
 * bucket's; one on how often a name or a picture may change comes as a refused form, and names no time.
 */
function failed(err: unknown): ProfileOutcome {
  if (err instanceof RateLimitError) return { state: "wait", seconds: Math.max(1, Math.round((err.retryAfter > 0 ? err.retryAfter : err.timeToReset) / 1_000)) };
  if (!(err instanceof DiscordAPIError)) return { state: "unanswered", reason: String(err) };
  return /\[\w*RATE_LIMIT\w*\]/.test(err.message) ? { state: "wait" } : { state: "refused", reason: err.message };
}

export async function writeDiscordProfile(rest: Rest, change: ProfileChange): Promise<ProfileWritten> {
  const signal = AbortSignal.timeout(PROFILE_WRITE_MS);
  const fields = outsideLimits(change, DISCORD_PROFILE);
  const { name, bio, picture } = change;
  let avatar: string | null = null;
  if ((name !== undefined || picture) && !fields.name) {
    const body = { ...(name === undefined ? {} : { username: name }), ...(picture ? { avatar: `data:image/jpeg;base64,${Buffer.from(picture).toString("base64")}` } : {}) };
    const both = await outcomeOf(async () => ({ avatar } = (await rest.patch(ACCOUNT, { body, signal })) as APIUser), failed);
    if (name !== undefined) fields.name = both;
    if (picture) fields.picture = both;
  }
  if (bio !== undefined) fields.bio ??= await outcomeOf(() => rest.patch(APPLICATION, { body: { description: bio }, signal }), failed);
  return { fields, ...(picture && avatar ? { pictureId: avatar } : {}) };
}
