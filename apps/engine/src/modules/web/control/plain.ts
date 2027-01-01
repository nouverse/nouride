import type { ChoiceRefusal } from "@/modules/missions/choice.ts";
import type { ProbeResult } from "@/modules/setup/probe.ts";
import type { TestRefusal } from "@/modules/config/settings/providers.ts";

/**
 * Everyday words several routes answer with, as a reply's `plain` (0.8.20): the dashboard shows it, the route's own
 * `error` and `note` under Details, and the CLI prints those as it always did. One sentence for one situation, said the
 * same way on every page it can happen on. `scripts/route-words.ts` reads them where a route imports them, and
 * `plain-replies.test.ts` holds them to the dashboard's wording rule like the rest.
 */

/** A part of Nouride this server does not run: a build without it, or a test's daemon. */
export const NOT_RUNNING = "This part of Nouride is not running on this server.";

/** A connection removed since the page showed it. */
export const NO_CONNECTION = "That chat connection is not there any more. Reload the page.";

/** No settings the dashboard may read or write: a daemon started without a settings file of its own. */
export const NO_SETTINGS = "The dashboard cannot read or change the settings on this server.";

/** The dashboard's own chat, off on this server: `[control] chat` is false. */
export const CHAT_OFF = "Chat on the dashboard is turned off on this server. Whoever runs the server can turn it on.";

/**
 * The root helper an update left behind (`service/helper-drift.ts`): what it refuses, an agent's files read or put
 * here, is that, never "not there" or "try again". How to bring it up to date is in the error, and `doctor`'s.
 */
export const HELPER_BEHIND = "Nouride's helper on this server is older than Nouride itself, so agents' files cannot be opened or put here. Whoever runs the server can bring it up to date.";

/** A save the server turned down, for a reason in its own words (under Details), that no one field of the form explains. */
export const NOT_SAVED = "Nothing was saved. Check what you entered, and try again.";

/**
 * A save turned down for one field of its form (0.8.23), named as the page names it: "the schedule", "the bot's key". A
 * form of several fields said only "check what you entered", and left the person to guess which one. `what` is words
 * the route writes, a field's own or one of a table it looks up by the field a refusal names; with none, `NOT_SAVED`.
 * Never left out: a call with no words would read, to the contract, as one that names a field.
 */
export function notSaved(what: string | undefined): string {
  return what ? `Nothing was saved. Check ${what}, and try again.` : NOT_SAVED;
}

/** A change that is not a form's (a removal, an action), turned down for a reason in the server's own words. */
export const NOT_CHANGED = "Nothing was changed. Reload the page, and try again.";

/** A step of another kind sent to be tried alone. */
export const ONLY_A_SCRIPT_IS_TRIED = "Only a script can be tried by itself. To try the other steps, save the automation and press Run now.";

/** Handing an automation over by somebody who may not: one that is another person's, or left with nobody by a person who is no admin. */
export const NOT_YOURS_TO_HAND = "Only the person it belongs to, or an admin, can hand this automation to somebody. Leaving it with nobody is an admin's.";

/** An automation handed to a person People holds nothing for: no account, no chat app. */
export const NOBODY_TO_HOLD_IT = "This person has no account and no chat app under their name in People yet, so nothing can be theirs. Add one for them in People first.";

/** Refused because what the page showed changed on the server meanwhile. */
export const CHANGED_MEANWHILE = "This changed since the page showed it. Reload the page, and try again.";

/** For an editor that keeps what was typed: a reload would lose it, so it names the button that shows the new text. */
export const CHANGED_WHILE_OPEN = "Not saved: it changed since you opened it. Press Revert to see the new text, which drops what you typed.";

/** A number field sent as something else. */
export const NOT_A_NUMBER = "That has to be a whole number. Nothing was saved.";

/** A request the dashboard makes whole, refused as incomplete: a page older or newer than the server. */
export const INCOMPLETE = "Nouride could not read that request. Reload the page and try again.";

/**
 * A model or an effort picked for one mission and turned down, worded from why (`missions/choice.ts`): the levels and
 * the models its coding app offers are named where that is the reason, since the page's list may be a moment old.
 */
export function choicePlain(refusal: ChoiceRefusal): string {
  switch (refusal.why) {
    case "model-not-text":
      return "That is not a model's name. Pick one from the list.";
    case "model-not-one-word":
      return "A model's name is one word, with no spaces.";
    case "model-not-offered":
      return "Its coding app does not offer that model. Pick one from the list.";
    case "effort-not-text":
    case "effort-no-level":
      return "That is not a level. Pick one of the levels shown.";
    case "effort-not-offered":
      return `${refusal.level} is not offered for the model it is on: it offers ${refusal.offered.join(", ")}.`;
    case "not-kept":
      return "This cannot be chosen on this server.";
  }
}

/**
 * A provider's address tried without saving it (the setup wizard, Models): what went wrong, worded from why it failed,
 * and the models it listed when it worked. Its `error` stays, for the CLI and under Details.
 */
export function probed({ refused, ...probe }: ProbeResult & { refused?: TestRefusal }): ProbeResult & { plain?: string } {
  if (probe.ok) return { ok: true, models: probe.models };
  return { ...probe, plain: refused ? NOT_TESTED[refused] : probePlain(probe) };
}

/** A form's test that asked nothing, for what the form holds: what to type, and why what is saved was not sent. */
const NOT_TESTED: Record<TestRefusal, string> = {
  key: "Type the API key, and try again.",
  headers: "Check the extra headers, and try again.",
  "saved-key": "The saved key is only sent to the address it was saved for. Type the key to test this address.",
  "saved-header": "A saved header's value is only sent to the address it was saved for. Type each header's value to test this address.",
};

function probePlain(probe: ProbeResult): string {
  switch (probe.why) {
    case "invalid_url":
      return "That is not a web address. Check it, and try again.";
    case "unauthorized":
      return "The service turned that key down. Check the key, and try again.";
    case "not_found":
      return "Nothing at that address lists models. Check the address: it usually ends in /v1.";
    case "status":
      return `The service answered with an error (${probe.status ?? "no code"}). Try again in a moment.`;
    case "unreadable":
      return "The answer from that address was not a list of models. Check the address: it usually ends in /v1.";
    case "timeout":
      return "The service did not answer within 15 seconds. Check the address, and try again.";
    default:
      return "Nouride could not reach that address. Check it, and that this server can reach the internet.";
  }
}

/** An automation asked to be turned on after the one time it was for. Which time is the route's own words'. */
export const TIME_PASSED = "Its time has passed: give it a new one.";
