/**
 * A bot's profile on its connection's card (`routes/gateway-profile.ts`): what its platform shows now, what was last set
 * from here, and an update's answer for each field.
 */

import type { ProfileField, ProfileLimits, ProfileOutcome } from "@nouride/shared";

export type { ProfileField, ProfileLimits, ProfileOutcome } from "@nouride/shared";

/** `GET /gateways/:id/profile`. */
export interface ConnectionProfile {
  /** The bot's own id on its platform: what a page holds of one bot is not another's, whose key the connection has since. */
  bot: string;
  /** What people see there now. */
  now: { name: string; bio: string };
  limits: ProfileLimits;
  /** What was last set from here. Absent before the first time, and for a key that is another bot's since. */
  last?: {
    /** When, in milliseconds. */
    at: number;
    /** Absent for a field that was never set from here. */
    name?: string;
    bio?: string;
    /**
     * The agent's cat was the picture chosen, rather than the bot's own. `drawn` says what that cat was drawn from, only
     * while it is the picture there: absent where the platform did not take it, once somebody changed it there, and where
     * the platform cannot tell.
     */
    cat?: { drawn?: string };
  };
}

/** `POST /gateways/:id/profile`: the fields to change, and only those. */
export interface ProfileUpdate {
  name?: string;
  bio?: string;
  /** A JPEG in base64, and what it was drawn from. */
  picture?: { jpeg: string; drawn: string };
  /** The bot's own picture is kept, and the card opens that way the next time. */
  keepPicture?: boolean;
}

/** Its answer: what became of each field sent, and the profile after it, null where the platform did not say. */
export interface ProfileUpdated {
  fields: Partial<Record<ProfileField, ProfileOutcome>>;
  profile: ConnectionProfile | null;
}
