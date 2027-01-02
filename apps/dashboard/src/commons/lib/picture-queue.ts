/**
 * The pictures of a page, two on their way at a time, those nearest to what is looked at first.
 *
 * Over HTTP/1.1 a browser opens six connections to one host. A conversation with a dozen pictures held all of them until
 * the last had come, and whatever else the page asked for stood behind them: over a slow link a message just sent waited
 * for photographs nobody had scrolled to.
 */

/** The connections left are for everything else the page asks for. */
const AT_ONCE = 2;
/**
 * One that takes longer gives its turn to the next, and comes all the same. On a link that died without a word it never
 * does, and the others would wait for it for good. One at a time does so, or a slow link had every connection taken again.
 */
const LONG_MS = 20_000;

/** One that waits: where it stands, and what asks for it. */
interface Queued {
  at: Element;
  begin: () => void;
}

const queue = new Set<Queued>();
let underWay = 0;
/** The one that gave its turn away and has not come yet. */
let late: Queued | null = null;

/** How far from the middle of the window it stands. */
function distance({ at }: Queued): number {
  const { top, bottom } = at.getBoundingClientRect();
  return Math.abs((top + bottom - window.innerHeight) / 2);
}

function beginNext(): void {
  while (underWay < AT_ONCE && queue.size > 0) {
    const nearest = [...queue].reduce((one, other) => (distance(other) < distance(one) ? other : one));
    queue.delete(nearest);
    underWay += 1;
    nearest.begin();
  }
}

/** Waits at `at`, and begins at its turn. Answers what ends that: it is there, it cannot be had, or nobody looks for it now. */
export function inQueue(at: Element, begin: () => void): () => void {
  let long: ReturnType<typeof setInterval> | undefined;
  const mine: Queued = {
    at,
    begin: () => {
      long = setInterval(() => {
        if (late) return;
        late = mine;
        clearInterval(long);
        underWay -= 1;
        beginNext();
      }, LONG_MS);
      begin();
    },
  };
  queue.add(mine);
  // Once the pictures drawn with it wait too: the first of them to say so is not the nearest.
  setTimeout(beginNext, 0);
  let isOver = false;
  return () => {
    if (isOver) return;
    isOver = true;
    clearInterval(long);
    if (late === mine) late = null;
    else if (!queue.delete(mine)) underWay -= 1;
    beginNext();
  };
}
