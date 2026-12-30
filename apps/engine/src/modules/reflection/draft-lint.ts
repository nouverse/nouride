/**
 * What a drafted skill may not be, checked in code — the prompts ask for the same, and asking was not enough.
 *
 * Measured on the x64 box by 2026-10-22: 31 drafts, every one approved under `[rsi] mode = "always_allow"`. `home-pc-ops` had grown
 * to 306 lines of incidents, a skill named one audit workbook, descriptions read "Update deployment-docker to target
 * LXC 105…", and machines' addresses sat in procedures every agent was handed. Each of those is something the prompts
 * already said not to do.
 *
 * Pure. A refusal is the reason, said where the pass logs it; nothing is half-kept.
 */

/** A new skill's body. Past it, the detail goes to `references/`. */
export const NEW_BODY_CHARS = 8_000;
/** A revised body's. One already past it may be revised only into one no longer than it was. */
export const BODY_CHARS = 12_000;

/** Addresses that name no machine of anybody's: loopback, any, and the documentation ranges (RFC 5737). */
const NOT_A_MACHINE = /^(?:127\.|0\.0\.0\.0$|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|255\.255\.255\.)/;
const IPV4 = /\b(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}\b/g;
const MAC = /\b[0-9A-F]{2}(?::[0-9A-F]{2}){5}\b/gi;
const EMAIL = /\b[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}\b/g;
/**
 * What has an address's shape and is nobody's: a version pin (`typescript@5.6.2`), whose last part is not letters alone,
 * the `git@` of a clone URL, and a systemd unit (`user@1000.service`). Each was refused as an account.
 */
const NOT_AN_ACCOUNT = /^git@|\.(?:service|timer|socket|mount|path|target|slice)$/i;
const DOMAIN_END = /\.[a-z]{2,}$/i;
/** `example.com` and its kind are placeholders (RFC 2606), not anybody's account. */
const PLACEHOLDER_DOMAIN = /@(?:[\w-]+\.)*example\.(?:com|org|net)$/i;
/**
 * A description written as the change that was made — "Update deployment-docker to target…", "Document that…" — rather
 * than when to use the skill. It is matched against every future task, so a note about an edit matches none of them.
 */
const EDIT_NOTE = /^(?:update[sd]?|add(?:s|ed)?|document(?:s|ed)?|capture[sd]?|clarif(?:y|ies|ied)|record(?:s|ed)?|note[sd]?)\b/i;
/** A session told rather than a procedure written: "in this session", "the user said". */
const STORY = /\b(?:this|that|the previous|the last) (?:session|conversation)\b|\bthe user (?:said|asked|wanted|corrected|pushed back|confirmed|insisted)\b/gi;

/**
 * What in a body is not procedure — an address, an account, a session told — said as a reason, or null.
 *
 * `kept` is the body a revision started from: what stood there already is not what this draft added, and is passed
 * over. Without it a skill that held one account's address could never be revised again: on a live box one was
 * refused nineteen times in a week for an address its own body had carried since before this check, every one a
 * whole revision paid for and thrown away.
 */
export function notAProcedure(body: string, kept = ""): string | null {
  const added = (pattern: RegExp): string[] => [...body.matchAll(pattern)].map((match) => match[0]).filter((found) => !kept.includes(found));
  const address = added(IPV4).find((ip) => !NOT_A_MACHINE.test(ip));
  if (address) return `it names a machine's address (${address}). Facts about this environment belong in memory`;
  if (added(MAC).length > 0) return "it names a hardware address. Facts about this environment belong in memory";
  const email = added(EMAIL).find((found) => DOMAIN_END.test(found) && !NOT_AN_ACCOUNT.test(found) && !PLACEHOLDER_DOMAIN.test(found));
  if (email) return `it names an account (${email}). Facts about this environment belong in memory`;
  const story = added(STORY)[0];
  if (story) return `it tells a session ("${story}") rather than writing the procedure`;
  return null;
}

/**
 * Why this draft may not be written, or null. `previousBody` is the skill's body before a revision; absent for a new
 * one. A revision answers for what it adds, unless `whole`: then every fact in it is its own.
 */
export function draftRefusal(draft: { description: string; body: string; previousBody?: string; descriptionChanged: boolean; whole?: boolean }): string | null {
  if (draft.descriptionChanged && EDIT_NOTE.test(draft.description.trim())) {
    return `its description says what was changed, not when to use it: "${draft.description.slice(0, 80)}"`;
  }
  const fact = notAProcedure(draft.body, draft.whole ? "" : draft.previousBody);
  if (fact) return fact;

  // A body already past the limit may be revised only into one no longer than it was: tightened, never extended.
  const limit = draft.previousBody === undefined ? NEW_BODY_CHARS : Math.max(BODY_CHARS, draft.previousBody.length);
  if (draft.body.length > limit) {
    const chars = (n: number) => n.toLocaleString("en-US");
    return draft.previousBody !== undefined && limit > BODY_CHARS
      ? `it grows a body already past ${chars(BODY_CHARS)} characters (${chars(draft.previousBody.length)} → ${chars(draft.body.length)}). A revision past the limit must tighten it`
      : `its body is ${chars(draft.body.length)} characters, past ${chars(limit)}. The detail belongs in references/`;
  }
  return null;
}
