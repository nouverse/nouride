/**
 * What the adapters that write a bot's profile share (`Gateway.writeProfile`): a field held to its platform's limits
 * before anything is sent, and an answer for each field whatever became of the others.
 */

import type { ProfileChange, ProfileField, ProfileLimits, ProfileOutcome } from "@nouride/shared";

/**
 * How long a platform has to answer a whole read, and a whole write. Somebody is looking at the card meanwhile, so it is
 * the sum of the calls that is held to it: a connection that is down says so once, not once a field. A read is over
 * before the dashboard gives up on its own request (15 s), or the card would say that Nouride itself does not answer.
 */
export const PROFILE_READ_MS = 10_000;
export const PROFILE_WRITE_MS = 30_000;

type Outcomes = Partial<Record<ProfileField, ProfileOutcome>>;

/** Why this platform would not take the name, in its limit's own words, or null where it may. */
function nameFault(name: string, limits: ProfileLimits["name"]): string | null {
  const length = [...name].length;
  if (length < limits.min || length > limits.max) return `a name here is ${limits.min} to ${limits.max} characters, and this one is ${length}`;
  const lower = name.toLowerCase();
  const held = limits.without.find((word) => lower.includes(word));
  if (held !== undefined) return `a name here may not hold "${held}"`;
  return limits.not.includes(lower) ? `a name here may not be "${lower}"` : null;
}

/**
 * The fields outside their limits, refused without a call. Where the name and the picture are one change, a name the
 * platform would not take refuses the picture with it, as the platform would.
 */
export function outsideLimits(change: ProfileChange, limits: ProfileLimits): Outcomes {
  const refused: Outcomes = {};
  const name = change.name === undefined ? null : nameFault(change.name, limits.name);
  if (name !== null) {
    refused.name = { state: "refused", reason: name };
    if (limits.nameWithPicture && change.picture) refused.picture = refused.name;
  }
  const length = [...(change.bio ?? "")].length;
  if (length > limits.bio.max) refused.bio = { state: "refused", reason: `a bio here is at most ${limits.bio.max} characters, and this one is ${length}` };
  return refused;
}

/** One call, as what became of the fields in it: taken when it answers, and what its failure means (`failed`) when it does not. */
export async function outcomeOf(call: () => Promise<unknown>, failed: (err: unknown) => ProfileOutcome): Promise<ProfileOutcome> {
  try {
    await call();
    return { state: "taken" };
  } catch (err) {
    return failed(err);
  }
}
