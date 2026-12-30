/**
 * What a helper or an asked agent is told when a restart cut its work off and the daemon starts it again.
 *
 * It was marked interrupted and its agent woken to say so and offer to ask again: nothing went on by itself, and work
 * left running overnight waited for the morning. Now it is started again once (`pipeline/start-again.ts`), as the same
 * agent with the same task. What it did before the restart may have left its mark outside: a mail sent, a message
 * posted, a deploy made. Done twice, those are the harm, so the words that carry the rule come before the work and are
 * asserted by a test: its log up to where it stopped, and that it checks what is done before doing anything again.
 */

import { fenced } from "@/commons/text.ts";
import { duration } from "./wake-text.ts";

/** A job started again: the one the restart cut off, what its log said, and how long it had run. */
export interface StartedAgain {
  /** The job cut off — kept on the new row, so the new one is not started a third time. */
  job: string;
  /** Its log, to where it stopped. Empty when it wrote nothing. */
  log: string;
  ranMs: number;
}

/** What the work it does again must not repeat: the words that carry the rule. */
export const CHECK_BEFORE_AGAIN =
  "Before you do anything, check what is already done: look at what the log says was done, and at the place itself " +
  "(the file, the service, the sent mail, the message posted). Anything that leaves the machine or changes something " +
  "outside it, such as a mail sent, a message posted, a payment or a deploy, must not happen twice. Carry on from " +
  "where it stopped, and say in your report what you found already done.";

/** The note the work started again opens with. */
export function startedAgainNote(again: StartedAgain): string {
  return [
    `[A restart of Nouride cut this work off ${duration(again.ranMs)} after it began (${again.job}). It is started again ` +
      "now, once: cut off again, it is not started a third time.]",
    CHECK_BEFORE_AGAIN,
    again.log.trim() ? ["What was done before the restart, its log to where it stopped:", ...fenced(again.log.trim())].join("\n") : "It wrote nothing to its log before the restart.",
  ].join("\n\n");
}
