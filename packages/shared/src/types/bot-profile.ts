/**
 * A bot's own profile on its platform, as people there see it: its name, the line about it (its bio) and its picture.
 * Read and written by the adapters that have one (`Gateway.readProfile`, `Gateway.writeProfile`).
 */

export type ProfileField = "name" | "bio" | "picture";

/** What a platform takes in each field, in its own numbers. Characters are code points: an emoji is one. */
export interface ProfileLimits {
  name: {
    min: number;
    max: number;
    /** What a name may not hold anywhere, in lower case: a name is compared without its capitals. */
    without: readonly string[];
    /** What a name may not be as a whole, in lower case. */
    not: readonly string[];
  };
  bio: { max: number };
  /** The name and the picture are one change there: where it refuses one, neither changes. */
  nameWithPicture: boolean;
}

/** The profile as the platform shows it now, and what each field may hold. */
export interface BotProfile {
  name: string;
  /** Empty where the bot has none. */
  bio: string;
  /** The picture's own id there, another one once the picture is changed. Absent for no picture, or where a bot cannot read its own. */
  pictureId?: string;
  limits: ProfileLimits;
}

/** The fields to change, and only those. */
export interface ProfileChange {
  name?: string;
  bio?: string;
  /** A JPEG, whole. */
  picture?: Uint8Array;
}

/** What became of one field: only `taken` is a change on the platform. */
export type ProfileOutcome =
  | { state: "taken" }
  /** It takes no more changes for now: the seconds until it does, where the platform names them. */
  | { state: "wait"; seconds?: number }
  /** Not taken, in the platform's words or in its limit's. */
  | { state: "refused"; reason: string }
  /** No answer came, so whether it changed is not known. */
  | { state: "unanswered"; reason: string };

/** What became of each field that was given. */
export interface ProfileWritten {
  fields: Partial<Record<ProfileField, ProfileOutcome>>;
  /** The id of the picture just taken, where the platform tells it. */
  pictureId?: string;
}
