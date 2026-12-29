/**
 * Reading what a command writes — `runCommand`'s half that is about pipes rather than processes.
 */

/**
 * How long output is still read after the command itself exits.
 *
 * What it wrote before exiting is already in the pipe and arrives in well under this. Anything still
 * holding the pipe open past it is a process the command started and left running — `server &`, or
 * `cd dir && nohup server > log &`, where the `&` backgrounds the whole list and the subshell keeps
 * the pipe. Waiting for those to close it waited until the call timed out: found live, an agent
 * starting a preview server lost thirty seconds and the call reported a timeout for a server that
 * had started fine.
 */
const AFTER_EXIT_MS = 200;

/** Resolves once the command has exited and its last output has had time to arrive. */
export function settledAfter(exited: Promise<unknown>): Promise<void> {
  return exited.then(() => new Promise<void>((resolve) => setTimeout(resolve, AFTER_EXIT_MS)));
}

/**
 * What a command wrote before it exited is far less than this: the most still read of one that has settled, since a
 * program it left running may go on printing for ever. And how long that is waited for, all its reads together.
 */
const MOST_AFTER_EXIT = 4 * 1024 * 1024;
const WAIT_AFTER_EXIT_MS = 20;

/**
 * The next chunk, or nothing once the command has settled. Past that the stream is handed to `drain`
 * rather than cancelled or dropped. Under Bun neither of those shows — it buffers an unread pipe, and
 * a writer to a closed one gets an error rather than SIGPIPE — so no test here can tell them apart;
 * drained anyway, because "keeps running and may keep writing" is the guarantee, and on a runtime that
 * does neither for us a closed pipe kills the process and an unread one blocks it at 64 KB.
 *
 * Not `Promise.race` with `settled`: each race stays on the promise it did not wait for, and holds the chunk it was
 * won by. So all a command printed was in memory until it ended: five gigabytes for ten seconds of `yes`.
 */
async function* untilSettled(stream: ReadableStream<Uint8Array>, settled: Promise<void>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  let over = false;
  let readAfter = 0;
  let patience = WAIT_AFTER_EXIT_MS;
  /** Gives the read that is waited for its last moment: what came before may just have been taken in, and more be there. */
  let hurry = (): void => {};
  void settled.then(() => {
    over = true;
    hurry();
  });
  for (;;) {
    let last: { timer: ReturnType<typeof setTimeout>; from: number } | undefined;
    const next = await new Promise<Awaited<ReturnType<typeof reader.read>> | null>((resolve, reject) => {
      hurry = () => {
        last = { timer: setTimeout(resolve, Math.max(0, patience), null), from: performance.now() };
      };
      if (over) hurry();
      reader.read().then(resolve, reject);
    });
    hurry = () => {};
    if (last) {
      clearTimeout(last.timer);
      patience -= performance.now() - last.from;
    }
    if (next === null) break;
    if (next.done) return;
    yield next.value;
    if (over && (readAfter += next.value.byteLength) > MOST_AFTER_EXIT) break;
  }
  void drain(reader);
}

/** What a program left running writes is read this much at a time, with a pause after it: nobody waits for it. */
const DRAINED_AT_ONCE = 1024 * 1024;
const DRAIN_PAUSE_MS = 50;

/** Read and discard whatever a process left running still writes, until it closes the pipe. */
async function drain(reader: { read(): Promise<{ done: boolean; value?: Uint8Array }> }): Promise<void> {
  try {
    for (let since = 0; ; ) {
      const { done, value } = await reader.read();
      if (done) return;
      since += value?.byteLength ?? 0;
      if (since < DRAINED_AT_ONCE) continue;
      await new Promise((resolve) => setTimeout(resolve, DRAIN_PAUSE_MS));
      since = 0;
    }
  } catch {
    // The pipe went away with its process; there is nothing left to read.
  }
}

/** How long one command's output is worked on before everything else gets its turn. */
const TURN_MS = 20;
/** And the pause after each such turn where what is read is thrown away: a job's full log, a session nobody reads. */
export const UNREAD_REST_MS = 80;

/** Called between two pieces of work: gives everything else its turn once `TURN_MS` are over, and `rest` more to that. */
export function turnsFor(rest: () => number = () => 0): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < TURN_MS) return;
    const ms = rest();
    await new Promise((resolve) => (ms > 0 ? setTimeout(resolve, ms) : setImmediate(resolve)));
    since = performance.now();
  };
}

/** The longest piece of a command's output handed on at once. */
const PIECE = 16 * 1024;

/**
 * `take`, given a text in pieces, with a turn for everything else between them. What a command prints is searched for
 * credentials as it comes, line by line: one that printed short lines without end left the daemon no moment to answer
 * anybody.
 */
export function inTurns(take: (piece: string) => void, turn = turnsFor()): (text: string) => Promise<void> {
  return async (text) => {
    for (let at = 0; at < text.length; ) {
      const cut = at + PIECE;
      // Never between the two halves of one character: each piece is written on its own.
      const end = /[\uD800-\uDBFF]/.test(text.charAt(cut - 1)) ? cut + 1 : cut;
      take(text.slice(at, end));
      at = end;
      await turn();
    }
  };
}

/** The longest message of a program that is spoken to in lines: more than one with a large file in it. */
const LONGEST_MESSAGE = 128 * 1024 * 1024;
/** What it says beside its messages, for a log to keep: a longer line, a progress bar say, is handed on in pieces of this. */
const LONGEST_REMARK = 64 * 1024;

/**
 * Each line of what a program prints, without the blanks at its end, and no empty one. Whoever takes them is given one at
 * a time, and everything else its turn between: a program that prints lines without end left no other work a moment.
 * Where they are messages, one that goes past `LONGEST_MESSAGE` ends it all, and `endless` is told.
 */
export async function* linesOf(stream: ReadableStream<Uint8Array>, endless?: () => void): AsyncIterableIterator<string> {
  const decoder = new TextDecoder();
  const turn = turnsFor();
  /** The pieces of a line that goes on: put together once it ends, since a long one comes in a thousand of them. */
  let begun: string[] = [];
  let length = 0;
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    const text = decoder.decode(chunk, { stream: true });
    let at = 0;
    for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n", at)) {
      const line = (begun.join("") + text.slice(at, end)).trimEnd();
      [begun, length, at] = [[], 0, end + 1];
      if (line) yield line;
      await turn();
    }
    begun.push(text.slice(at));
    length += text.length - at;
    if (endless && length > LONGEST_MESSAGE) return endless();
    if (!endless && length > LONGEST_REMARK) {
      yield begun.join("");
      [begun, length] = [[], 0];
    }
    await turn();
  }
  const tail = begun.join("").trim();
  if (tail) yield tail;
}

/**
 * Read a stream, keeping at most `maxBytes` of it.
 *
 * Buffering the whole stream and slicing afterwards would let a runaway command exhaust memory
 * before the cap is ever applied — the cap has to be enforced while reading, not after.
 *
 * Past the cap the stream is still **drained**, not cancelled. Cancelling closed the pipe, and a child
 * writing to a closed pipe gets SIGPIPE: a build whose log passed the cap died partway through and
 * reported a failure it never had. Draining costs a read per chunk; the timeout still bounds how long.
 *
 * Decoded as a stream, so a cap that lands inside a multi-byte character drops that character rather
 * than turning it into U+FFFD.
 */
export async function readCapped(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  settled: Promise<void>,
): Promise<{ text: string; truncated: boolean }> {
  const decoder = new TextDecoder();
  let text = "";
  let total = 0;
  let truncated = false;

  for await (const value of untilSettled(stream, settled)) {
    if (total >= maxBytes) {
      if (value.byteLength > 0) truncated = true;
      continue;
    }
    const room = maxBytes - total;
    const kept = value.byteLength > room ? value.subarray(0, room) : value;
    if (kept !== value) truncated = true;
    total += kept.byteLength;
    text += decoder.decode(kept, { stream: true });
  }
  // Not flushed when truncated: what the decoder is still holding is the front half of a character
  // the cap cut through, and flushing it would emit exactly the replacement character this avoids.
  if (!truncated) text += decoder.decode();
  return { text, truncated };
}

/** Pass a stream on as decoded text, holding nothing. See `SandboxOptions.onOutput`. */
export async function forward(
  stream: ReadableStream<Uint8Array>,
  onText: (text: string) => void,
  settled: Promise<void>,
): Promise<{ text: string; truncated: boolean }> {
  const decoder = new TextDecoder();
  const take = inTurns(onText);
  for await (const value of untilSettled(stream, settled)) await take(decoder.decode(value, { stream: true }));
  await take(decoder.decode());
  return { text: "", truncated: false };
}
