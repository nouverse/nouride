/**
 * A turn record's JSON columns, read back. One that does not read costs its own part and nothing else: losing the note
 * that a file was sent is bad, and a transcript that cannot be opened at all is worse.
 */

import type { TurnCause } from "@nouride/wire";
import type { TurnAttachment, TurnQuestion } from "./turns.store.ts";

/** What a record says was asked where files came with no words. */
export const FILES_ALONE = "(attachment)";

function read(raw: string | null | undefined): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** The question with choices it asked. */
export function parseQuestion(raw: string | null | undefined): { question: TurnQuestion } | Record<string, never> {
  const value = read(raw) as Partial<TurnQuestion> | null | undefined;
  return value && typeof value.text === "string" && Array.isArray(value.choices) ? { question: { text: value.text, choices: value.choices.map(String) } } : {};
}

/** Why the daemon started it. */
export function parseCause(raw: string | null | undefined): { cause: TurnCause } | undefined {
  const value = read(raw) as Partial<TurnCause> | null | undefined;
  return value && typeof value.via === "string" ? { cause: value as TurnCause } : undefined;
}

/** The files on it. */
export function parseAttachments(raw: string | null | undefined): { attachments: TurnAttachment[] } | undefined {
  const value = read(raw);
  return Array.isArray(value) && value.length > 0 ? { attachments: value as TurnAttachment[] } : undefined;
}
