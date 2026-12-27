/**
 * A person's words as a mission keeps them: a note, an answer, what they say as they let it go on. Whoever wrote them
 * and wherever, they go on the mission's record, its page and the page of every turn after, which is no place for a
 * credential: one is masked, by the rules a chat takes one out of a message by. A mission uses a credential by the name
 * of a secret kept for its agent.
 *
 * A handle (`$TMP_SECRET_…`) is refused, not masked. It stands for a credential in the conversation it was sent in, and
 * a mission is another one: handed on, the words would name something the mission cannot use.
 */

import { handlesIn, redact } from "@nouride/secrets";

export type HandleInIt = { refused: string; why: "handle" };

export function keptWords(text: string): { words: string; masked: boolean } | HandleInIt {
  const handles = handlesIn(text);
  if (handles.length > 0) {
    const these = handles.length === 1 ? `${handles[0]} stands for a credential` : `${handles.join(", ")} stand for credentials`;
    return { refused: `${these} that only the conversation it was sent in can use, and a mission is another one. Keep it under a name first (\`secret_save\`, or Secrets on the dashboard), then tell the mission that name.`, why: "handle" };
  }
  const read = redact(text.trim(), "ingress");
  return { words: read.text, masked: read.hits.length > 0 };
}

/** Said to whoever sent words that held one, after where they went. */
export const MASKED_SAID = "What looked like a credential in it was taken out: keep it as a secret, and tell the mission that secret's name.";
