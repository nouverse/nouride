/**
 * What a coding CLI says, masked of every credential it could have met before Nouride keeps any of it.
 *
 * A model of ours never holds a credential's value: a tool's result is masked before the model reads it
 * (`tools/secret-mask.ts`). A CLI's own shell holds the ones kept for every command, and what its own tools print is
 * its own to read: `echo $TOKEN` there put the value in its context, and from there in a step's line or in its reply,
 * which the turn's record, the event stream and the conversation kept as they came. The chat was sent them masked
 * (`commons/egress.ts`), and what was kept was not.
 *
 * Never by the first characters of a value alone, and only those worth masking in a conversation, as what leaves the
 * daemon is masked of them (`egressValues`): a CLI's words are a conversation, where the start of a stored value is too
 * often an ordinary word.
 */

import { maskSecrets, SecretMasker } from "@nouride/secrets";
import { egressValues } from "@/commons/egress.ts";
import { valuesByLine } from "@/commons/output-line.ts";

export class KeptMasked {
  /** The reply as it streams, from its first piece to its prompt's end. */
  private stream: SecretMasker | null = null;

  /** `known`: every value to mask, read at each use, so a credential kept a minute ago counts. */
  constructor(private readonly known: () => Record<string, string>) {}

  /** Text that came whole: a step's line, an opening line, the reply as the turn keeps it. */
  whole(text: string): string {
    return text ? maskSecrets(text, egressValues(this.known()), { whole: true }) : text;
  }

  /**
   * A piece of the reply as it streams. May return less than it was given: an end that is the start of a value is held
   * until the next piece says whether the rest follows, or `rest` releases it.
   */
  delta(text: string): string {
    this.stream ??= new SecretMasker(egressValues(this.known()), { whole: true });
    return this.stream.push(text);
  }

  /**
   * A masker for one running command's output as its CLI reports it, piece by piece: its values whole, and each line of
   * one over several lines, so a key printed in part, or split between two reports, is not shown in part.
   */
  printed(): (piece: string) => string {
    const masker = new SecretMasker(valuesByLine(egressValues(this.known())), { whole: true });
    return (piece) => masker.push(piece);
  }

  /** What the stream still holds, at its prompt's end. */
  rest(): string {
    const held = this.stream?.end() ?? "";
    this.stream = null;
    return held;
  }
}

/**
 * What a CLI hands a tool of Nouride's, masked the same way before the tool has it: every text in the call, at any
 * depth. A CLI that read a value in its own shell can write it into its plan, a note, a memory or another agent's
 * brief, and the tool kept it as it came, in the turn's record and in its own store.
 */
export function maskedArguments<T>(given: T, known: Record<string, string>): T {
  const values = egressValues(known);
  const masked = (value: unknown): unknown => {
    if (typeof value === "string") return value ? maskSecrets(value, values, { whole: true }) : value;
    if (Array.isArray(value)) return value.map(masked);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, masked(inner)]));
    return value;
  };
  return masked(given) as T;
}
