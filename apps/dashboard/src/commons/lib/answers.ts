/**
 * The daemon's answers by where each is read: those this page holds, and those on their way with another request.
 *
 * An answer comes with a mark made from its words. Said back to the daemon as a page opens, it is how an answer that
 * did not change is not sent again (`chat-open.ts`). That one request brings many answers: a read that finds its own
 * among them waits for it in place of asking (`request` in `api.client.ts`), so nothing else on the page knows how what
 * it reads has come.
 */

/** The header an answer's mark is in (`MARK_HEADER` in the engine's `web/control/marks.ts`). */
export const MARK_HEADER = "x-nouride-mark";

export interface HeldAnswer {
  data: unknown;
  mark: string;
}

/** An answer another request brought. */
export interface Brought {
  status: number;
  data: unknown;
}

interface Coming {
  answer: Promise<Brought | null>;
  askedAt: number;
  /** When it came, once it has. */
  cameAt?: number;
}

/** How long an answer waits for its reader once it came: a page is drawn well within it, and what is read later asks for itself. */
const WAITS_MS = 5_000;

/** Whose answers are held: what an opening may ask for again. Every other answer is its reader's alone. */
const followed = new Set<string>();
const held = new Map<string, HeldAnswer>();
const coming = new Map<string, Coming>();

export function followAnswers(paths: readonly string[]): void {
  for (const path of paths) followed.add(path);
}

/** A conversation the page lets go of: nothing of it is held. */
export function leaveAnswers(paths: readonly string[]): void {
  for (const path of paths) {
    followed.delete(path);
    held.delete(path);
  }
}

export const heldAnswer = (path: string): HeldAnswer | undefined => held.get(path);

/** What was answered at a path, from the daemon or from what this device kept. One with no mark takes the last one's place too. */
export function holdAnswer(path: string, data: unknown, mark: string | null | undefined): void {
  if (!followed.has(path)) return;
  if (mark) held.set(path, { data, mark });
  else held.delete(path);
}

/** An answer on its way with a request sent at `askedAt`. Null where that brings none for this path after all. */
export function bringAnswer(path: string, answer: Promise<Brought | null>, askedAt: number): void {
  const one: Coming = { answer, askedAt };
  coming.set(path, one);
  const came = () => void (one.cameAt = Date.now());
  // One that fails is told to whoever reads it, and where nobody does, to nobody.
  answer.then(came, came);
}

function comingTo(path: string): Coming | undefined {
  const found = coming.get(path);
  return found?.cameAt !== undefined && Date.now() - found.cameAt > WAITS_MS ? undefined : found;
}

/** The answer on its way to this read, for the first that asks: one that asks again wants what is so by then. */
export function takeAnswer(path: string): Promise<Brought | null> | undefined {
  const found = comingTo(path)?.answer;
  coming.delete(path);
  return found;
}

/** When the question was sent that brings this path's answer, while nobody has taken it. */
export const askedSince = (path: string): number | undefined => comingTo(path)?.askedAt;

/** Something is changed here: what is read from now on has to have it, and what was asked before may not. */
export const changing = (): void => coming.clear();

/** Another person, or nobody: nothing of what the last one was answered stays. */
export function forgetAnswers(): void {
  held.clear();
  coming.clear();
}
