/**
 * `/drafts` — deciding on a proposed skill from the chat it came out of.
 *
 * **Why not `/approve`.** The RFC asked for `/approve <id>` and `/deny <id>`, and that name is taken
 * by the tool-approval gate, where it means something with a five-minute fuse attached to a turn that
 * is blocked right now. Overloading it would make the most consequential command in this daemon
 * ambiguous at exactly the moment somebody is typing it quickly on a phone — and the failure would be
 * silent, because both readings are plausible for a bare id. One verb, one lifecycle.
 *
 * Every subcommand is deliberately survivable from a phone: a draft can be named by its skill name,
 * not only by `dft_` and twenty characters of base32.
 */

import { plural, approvedSentence, draftVerb, NOT_LOADED_AFTER_APPROVAL } from "@nouride/shared";
import { draftButtons, draftInFull, listButtons } from "@/modules/reflection/draft-cards.ts";
import type { SkillDraft } from "@/modules/reflection/types.ts";
import type { Hook, HookContext, HookResult } from "../types.ts";
import { agentNamed, titled, uses } from "../format.ts";

export const draftHooks: Hook[] = [
  {
    command: "/drafts",
    description: "The skills I drafted and want your word on",
    handler: async (ctx) => {
      const drafts = ctx.deps.drafts;
      if (!drafts) {
        return { handled: true, reply: "Self-improvement is not wired in this build." };
      }

      const [verb, ...rest] = ctx.args;
      const reference = rest.join(" ").trim();

      if (!verb || /^(list|ls)$/i.test(verb)) return listed(ctx, drafts.pending());

      if (/^(show|read|view)$/i.test(verb)) {
        // One that waits, else the newest decided under that name: a skill kept without asking is told to its chat
        // with this command, and by name it found pending drafts only ("No draft called … is waiting").
        const draft = drafts.resolve(reference) ?? (reference && drafts.pendingAllByName(reference).length === 0 ? drafts.decidedByName(reference) : null);
        if (!draft) return { handled: true, reply: notFound(reference, drafts) };
        return shown(ctx, draft);
      }

      if (/^(approve|ok|yes|simpan|save)$/i.test(verb)) {
        /**
         * `/drafts approve` with nothing after it approves everything waiting.
         *
         * Asked for, and only for approve. Denying is destructive and irreversible — the row and its
         * transcript are deleted — so a bare `/drafts deny` would be one keystroke between a queue
         * and nothing, which is not a thing to make convenient. Approving in bulk is undoable one
         * skill at a time with `nouride skills off`.
         *
         * Sequential rather than parallel: each approval writes a file and reloads every agent's
         * pack, and two of those at once is two writers on one directory. Nothing here is waiting on
         * the clock.
         */
        if (!reference) {
          const waiting = drafts.pending();
          if (waiting.length === 0) return { handled: true, reply: "Nothing is waiting." };

          const done: string[] = [];
          const failed: string[] = [];
          let notLoaded = false;
          for (const one of waiting) {
            const outcome = await drafts.approve(one.id, ctx.senderId);
            if (outcome.ok) done.push(one.name);
            else failed.push(`${one.name}: ${outcome.error}`);
            if (outcome.ok && outcome.notLoaded) notLoaded = true;
          }
          return {
            handled: true,
            reply: [
              done.length > 0
                ? `✅ Approved ${done.length} ${plural(done.length, "draft")}: ${done.join(", ")}.`
                : "Nothing was approved.",
              // Named individually, because a count would leave the operator to work out which of
              // the ones they just approved is not actually in the pool.
              ...(failed.length > 0 ? ["", `Could not approve:`, ...failed.map((f) => `· ${f}`)] : []),
              ...(notLoaded ? ["", `⚠️ ${NOT_LOADED_AFTER_APPROVAL}`] : []),
            ].join("\n"),
          };
        }

        const draft = drafts.resolve(reference);
        if (!draft) return { handled: true, reply: notFound(reference, drafts) };

        // The sender id, not a display name. The audit log has to answer "who said yes" against
        // something that identifies a person, and a platform display name is a string they chose.
        const result = await drafts.approve(draft.id, ctx.senderId);
        return {
          handled: true,
          reply: result.ok
            ? [
                `✅ **${draft.name}** ${approvedSentence(draft)}.`,
                ...(result.path ? [`\`${result.path}\``] : []),
                ...(result.notLoaded ? ["", `⚠️ ${NOT_LOADED_AFTER_APPROVAL}`] : []),
              ].join("\n")
            : `Could not approve it: ${result.error}`,
        };
      }

      if (/^(deny|no|discard|buang|tolak)$/i.test(verb)) {
        const draft = drafts.resolve(reference);
        if (!draft) return { handled: true, reply: notFound(reference, drafts) };

        const gone = drafts.deny(draft.id, ctx.senderId);
        return {
          handled: true,
          reply: gone
            ? `🗑️ Discarded **${draft.name}**. The draft and its transcript are gone.`
            : `**${draft.name}** was already decided.`,
        };
      }

      return {
        handled: true,
        reply: uses([
          ["/drafts", "what is waiting"],
          ["/drafts show <name>", "read one"],
          ["/drafts approve <name>", "add it to the skills"],
          ["/drafts approve", "add all of them"],
          ["/drafts deny <name>", "drop it"],
        ]),
      };
    },
  },
];

/**
 * Why a reference did not resolve — and "no such draft" is not always the answer.
 *
 * Two sessions can propose an improvement to the same skill, and both wait. `resolve` refuses an
 * ambiguous name rather than picking one, so without this the person is told their draft does not
 * exist while two of them sit in the queue — and goes looking for a bug that is not there.
 */
function notFound(reference: string, drafts: { pendingAllByName(name: string): SkillDraft[] }): string {
  if (!reference) return "Name a draft: `/drafts approve <id>`. `/drafts` lists what is waiting.";

  const sharing = drafts.pendingAllByName(reference);
  if (sharing.length > 1) {
    return [
      `${sharing.length} drafts are waiting under \`${reference}\`, so the name is not enough. By id:`,
      ...sharing.map((draft) => `  \`${draft.id}\`: ${draft.triggerReason}`),
    ].join("\n");
  }
  return `No draft called \`${reference}\` is waiting. \`/drafts\` lists what is.`;
}

/**
 * The queue.
 *
 * Says out loud that nothing expires, because that is the property people do not expect from a
 * pending list and the one that decides whether they feel they have to act tonight.
 *
 * Where the connection carries buttons, they are how it is answered: one draft waiting has its own three under the
 * list, and several are numbered, with a number to press for each, which shows that draft with Approve and Deny under
 * it. The commands are said where no button goes, and the one a button does not do (`/drafts approve`, all of them).
 */
function listed(ctx: HookContext, pending: SkillDraft[]): HookResult {
  if (pending.length === 0) {
    return { handled: true, reply: "No skill drafts are waiting. I raise one when a turn takes real working out." };
  }
  const buttons = ctx.buttons ? listButtons(pending) : [];
  // Numbered where the numbers are pressed. A draft past the buttons a message carries is reached by its name.
  const numbered = buttons.length > 0 && pending.length > 1;
  const rows = pending.map((draft, index) => {
    const age = describeAge(Date.now() - draft.createdAt);
    // What approving moves, first: `/drafts approve` takes the whole queue, and an archive must not read as a new skill.
    const verb = draftVerb(draft);
    return `${numbered && index < buttons.length ? `${index + 1}.` : "•"} ${verb ? `${verb} ` : ""}**${draft.name}**\n${draft.description}\n_${agentNamed(ctx)(draft.agentId)}, ${age}_`;
  });
  // `approve` on its own is offered here and not on a single-draft view: it only means anything
  // when there is a queue, and this is the only screen that shows one.
  const all = pending.length > 1 ? [["/drafts approve", `add all ${pending.length}`] as const] : [];
  const how =
    buttons.length === 0
      ? [uses([["/drafts show <name>", "read one"], ["/drafts approve <name>", "add it to the skills"], ["/drafts deny <name>", "drop it"], ...all])]
      : numbered
        ? ["Press a number to read that draft, with Approve and Deny under it.", uses([...(pending.length > buttons.length ? [["/drafts show <name>", "read one past the numbers"] as const] : []), ...all])]
        : [];

  const reply = [
    titled(`Skill ${plural(pending.length, "draft")} waiting on you`, pending.length),
    "",
    ...rows.flatMap((row, index) => (index === 0 ? [row] : ["", row])),
    "",
    ...how.flatMap((line) => [line, ""]),
    "Nothing expires. They wait until you decide.",
  ].join("\n");
  // One draft's buttons are that draft's to settle; a list's numbers are not, they show and decide nothing.
  const only = pending.length === 1 ? pending[0]! : null;
  return { handled: true, reply, ...(buttons.length > 0 ? { buttons } : {}), ...(only && buttons.length > 0 ? { sent: postedFor(ctx, only) } : {}) };
}

/** One draft in full: with Approve and Deny under it while it waits, and the commands where no button goes. */
function shown(ctx: HookContext, draft: SkillDraft): HookResult {
  const whole = draftInFull(draft, agentNamed(ctx));
  if (draft.status !== "pending") return { handled: true, reply: [whole, "", "---", "", `Already ${draft.status}.`].join("\n") };
  if (ctx.buttons) return { handled: true, reply: whole, buttons: draftButtons(draft, false), sent: postedFor(ctx, draft) };
  return {
    handled: true,
    reply: [whole, "", "---", "", uses([[`/drafts approve ${draft.name}`, "add it to the skills"], [`/drafts deny ${draft.name}`, "drop it"]])].join("\n"),
  };
}

/** The reply left with a draft's buttons: kept, so it is rewritten with the draft's other messages once decided. */
function postedFor(ctx: HookContext, draft: SkillDraft): NonNullable<HookResult["sent"]> {
  return (gatewayId, chatId, ids) => {
    const messageId = ids.at(-1);
    if (messageId) ctx.deps.drafts?.posted(draft.id, { gatewayId, chatId, messageId });
  };
}

function describeAge(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
