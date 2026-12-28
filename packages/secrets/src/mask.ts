/**
 * Mask the credentials an agent's commands were given, wherever they come back.
 *
 * `exec_secrets` puts a value in a child's environment and keeps it out of the model's context — until
 * the command prints it. `echo $TOKEN`, `curl -v`, `env`, a script that logs its config: the value is
 * then in the tool result, and from there in the transcript, the spill file, the provider's request and
 * every later turn. The harness tells the agent not to; this is what holds when it does anyway.
 *
 * Exact values, not patterns. `redact` (`redact.ts`) guesses at credential *shapes*, which is right for
 * text of unknown origin; here the daemon knows precisely which strings are secret, so a guess would only
 * add misses and false hits. The encoded forms are included because they are how a value usually
 * reappears — an `Authorization: Basic` header, a URL query string.
 */

import { formsOf } from "./mask-forms.ts";
import { BACK, FormIndex } from "./mask-index.ts";

/** Shorter than this and a "secret" is as likely to be a word in ordinary output as a credential. */
const MIN_MASKED_LENGTH = 6;

/** Entries of a child environment that are paths or plumbing, not credentials. */
const NOT_SECRET = new Set(["NOURIDE_CREDENTIALS_DIR"]);

export interface MaskOptions {
  /**
   * The start of a value is not enough to be taken for it: for text that is a conversation rather than a command's
   * output, where it is too often an ordinary word.
   */
  whole?: boolean;
  /** What every value is called in its marker, for a reader its own name would tell too much. */
  as?: string;
}

export function maskSecrets(text: string, env: Record<string, string>, options: MaskOptions = {}): string {
  if (text.length < MIN_MASKED_LENGTH) return text;
  const masker = new SecretMasker(env, options);
  return masker.push(text) + masker.end();
}

/** One set of credentials, ready to be looked for. `index` is null where nothing of it is. */
interface Ready {
  known: [string, string][];
  options: MaskOptions;
  index: FormIndex | null;
}

/**
 * The last few sets: a request to a model is hundreds of texts, each masked of the same credentials. Held weakly, so one
 * that was let go is not kept by this.
 */
const ready: WeakRef<Ready>[] = [];
const MOST_READY = 8;

function readyFor(env: Record<string, string>, options: MaskOptions): FormIndex | null {
  const known = Object.entries(env);
  const at = ready.findIndex((kept) => {
    const one = kept.deref();
    const alike = one && one.options.whole === options.whole && one.options.as === options.as && one.known.length === known.length;
    return alike && one.known.every(([name, value], n) => name === known[n]![0] && value === known[n]![1]);
  });
  const kept = at === -1 ? undefined : ready.splice(at, 1)[0]!.deref();
  const one = kept ?? { known, options, index: made(known, options) };
  ready.unshift(new WeakRef(one));
  ready.length = Math.min(ready.length, MOST_READY);
  return one.index;
}

function made(known: [string, string][], { whole = false, as }: MaskOptions): FormIndex | null {
  const forms = known.flatMap(([name, given]) => {
    const value = given.trim();
    if (NOT_SECRET.has(name) || value.length < MIN_MASKED_LENGTH) return [];
    const label = `[REDACTED:${as ?? name}]`;
    // A marker stays as it is: text is masked more than once on its way, and a value that stands in its own secret's
    // name was masked again inside the marker, which then read `[REDACTED:[REDACTED:…]_key]`.
    return [...formsOf(name, value, label, whole), { text: label, label, head: 0, piece: 0, most: 0, own: 0, waits: 1 }];
  });
  return forms.length > 0 ? new FormIndex(forms) : null;
}

/**
 * The same masking, for text that arrives in pieces.
 *
 * `exec` writes a large output to disk as it streams, and that file is readable by the agent — so it
 * has to be masked *before* it is written, not when a `read` of it comes back. Masking only the read
 * would leave the value on disk and one `grep` away: a pattern the agent guesses one character at a
 * time answers "found" or "not found" either way.
 *
 * The problem streaming adds is a value split across two chunks. So the tail of a chunk that *is* the
 * start of a value is held back until the next chunk says whether the rest follows; `end` releases
 * what is left. Only a real partial match is held, not a fixed window: holding the last N characters
 * of every chunk delayed a short stderr line until the stream ended, and it landed in the spooled log
 * after output that had been printed long after it. Nothing is held for a piece out of a value's middle, which any letter
 * may begin: a few characters of it at a chunk's end are out before it is one, and it is masked from there on.
 *
 * One scanner for both paths, so the streamed file and the in-memory result cannot disagree about
 * what a secret is.
 */
export class SecretMasker {
  private readonly index: FormIndex | null;
  /** The last characters that were decided, for what goes on from them, and then those held. */
  private kept = "";
  /** Where in `kept` the held ones begin. */
  private from = 0;
  /** What was decided last was masked: a marker stands right before what comes. */
  private marked = false;

  constructor(env: Record<string, string>, options: MaskOptions = {}) {
    this.index = readyFor(env, options);
  }

  /** Mask what is safe to release so far. May return less than it was given; see `end`. */
  push(text: string): string {
    return this.index ? this.scan(this.index, text, false) : text;
  }

  /** Release whatever was held back. */
  end(): string {
    return this.index ? this.scan(this.index, "", true) : "";
  }

  private scan(index: FormIndex, text: string, final: boolean): string {
    const buffer = this.kept + text;
    // A value starting before `limit` lies wholly inside `buffer`, so it can be decided now; one
    // starting at or after it might continue into the next chunk.
    const limit = final ? buffer.length : Math.max(this.from, buffer.length - index.startAtEnd(buffer));
    let at = this.from;
    let out = "";
    // Earliest first; at the same place, the longest — a value containing another is replaced whole.
    for (const { start, end, label } of index.find(buffer, at)) {
      if (start >= limit) break;
      if (end <= at) continue;
      if (start > at) out += buffer.slice(at, start);
      // What goes on from what was masked up to here needs no second marker.
      if (start >= at || !this.marked) out += label;
      this.marked = true;
      at = end;
    }
    if (at < limit) {
      out += buffer.slice(at, limit);
      this.marked = false;
      at = limit;
    }
    const keep = Math.max(0, at - BACK);
    this.kept = buffer.slice(keep);
    this.from = at - keep;
    return out;
  }
}

/**
 * Whether text holds one of these credentials, whole or in part — for what cannot be masked on its way
 * out, such as a file `send` puts on a chat platform byte for byte.
 */
export function containsSecret(text: string, env: Record<string, string>): boolean {
  return maskSecrets(text, env) !== text;
}
