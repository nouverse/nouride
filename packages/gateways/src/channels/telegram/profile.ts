/**
 * A Telegram bot's own profile: its name, its short description (the line on its profile page) and its picture. Each is
 * a call of its own, so one may be taken where another is refused.
 */

import { GrammyError, InputFile, type Api, type Bot } from "grammy";
import type { BotProfile, ProfileChange, ProfileLimits, ProfileOutcome, ProfileWritten } from "@nouride/shared";
import { outcomeOf, outsideLimits, PROFILE_READ_MS, PROFILE_WRITE_MS } from "../../commons/profile.ts";

/**
 * Telegram's own limits (`setMyName`, `setMyShortDescription`). It takes an empty name too, which takes the bot's name
 * away, so one set from here is at least a character.
 */
const TELEGRAM_PROFILE: ProfileLimits = { name: { min: 1, max: 64, without: [], not: [] }, bio: { max: 120 }, nameWithPicture: false };

/** grammY types a signal as its Node shim's; at run time it only listens for "abort", as on any signal. */
type Signal = Parameters<Api["getMe"]>[0];
export const within = (ms: number) => AbortSignal.timeout(ms) as Signal;

/** The picture's id, or nothing: for a bot with no picture, and where Telegram does not let this one read its own. */
async function pictureId({ api, botInfo }: Bot, signal: Signal): Promise<{ pictureId?: string }> {
  const newest = await api.getUserProfilePhotos(botInfo.id, { limit: 1 }, signal).catch(() => null);
  const id = newest?.photos[0]?.at(-1)?.file_unique_id;
  return id ? { pictureId: id } : {};
}

export async function readTelegramProfile(bot: Bot): Promise<BotProfile> {
  const signal = within(PROFILE_READ_MS);
  const [name, bio, picture] = await Promise.all([bot.api.getMyName(undefined, signal), bot.api.getMyShortDescription(undefined, signal), pictureId(bot, signal)]);
  return { name: name.name, bio: bio.short_description, ...picture, limits: TELEGRAM_PROFILE };
}

/** What a failed call says of its field. Telegram's own words are its `description`; the error's message names the call. */
function failed(err: unknown): ProfileOutcome {
  if (!(err instanceof GrammyError) || err.error_code >= 500) return { state: "unanswered", reason: String(err) };
  if (err.error_code !== 429) return { state: "refused", reason: err.description };
  const seconds = err.parameters.retry_after;
  return { state: "wait", ...(seconds === undefined ? {} : { seconds }) };
}

/** One field after another, each by its own call, and the next one whatever became of the last. */
export async function writeTelegramProfile(bot: Bot, change: ProfileChange): Promise<ProfileWritten> {
  const signal = within(PROFILE_WRITE_MS);
  const fields = outsideLimits(change, TELEGRAM_PROFILE);
  const { name, bio, picture } = change;
  if (name !== undefined) fields.name ??= await outcomeOf(() => bot.api.setMyName(name, undefined, signal), failed);
  if (bio !== undefined) fields.bio ??= await outcomeOf(() => bot.api.setMyShortDescription(bio, undefined, signal), failed);
  if (!picture) return { fields };
  fields.picture = await outcomeOf(() => bot.api.setMyProfilePhoto({ type: "static", photo: new InputFile(picture, "picture.jpg") }, signal), failed);
  return { fields, ...(fields.picture.state === "taken" ? await pictureId(bot, signal) : {}) };
}
