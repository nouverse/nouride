// @ts-check
/**
 * The loop every game runs on: steps of one size, as many as the time that went by holds, and one picture a frame. So a
 * run is the same at sixty frames a second and at twice that, and a frame that comes late makes nobody lose.
 */

/** Two seconds in a row of frames slower than this, in seconds each, and the game is asked to draw less sharply. */
const SLOW_FRAME = 1 / 42;
/** No frame counts for more than this, in seconds: a tab that was away does not come back to a run played without it. */
const MOST = 0.1;

/**
 * @param {object} game
 * @param {() => number} game.long  One step, in seconds.
 * @param {(seconds: number) => void} game.before  First in every frame, also while it stands.
 * @param {() => void} game.step
 * @param {(seconds: number, now: number, owed: number) => void} game.frame
 * @param {() => void} game.slow    This device does not keep up.
 */
export function createLoop({ long, before, step, frame, slow }) {
  const at = { frame: 0, last: 0, owed: 0, breath: 0 };
  let pace = { frames: 0, seconds: 0, slow: 0 };

  /** @param {number} seconds */
  const keepUp = (seconds) => {
    pace.frames++;
    pace.seconds += seconds;
    if (pace.seconds < 1) return;
    const late = pace.seconds / pace.frames > SLOW_FRAME ? pace.slow + 1 : 0;
    pace = { frames: 0, seconds: 0, slow: late % 2 };
    if (late === 2) slow();
  };

  /** @param {number} now */
  const tick = (now) => {
    at.frame = requestAnimationFrame(tick);
    const seconds = Math.min(MOST, Math.max(0, (now - at.last) / 1000));
    at.last = now;
    keepUp(seconds);
    before(seconds);
    if (at.breath > 0) at.breath -= seconds;
    else at.owed += seconds;
    for (const one = long(); at.owed >= one; at.owed -= one) step();
    frame(seconds, now, at.owed);
  };

  const stop = () => cancelAnimationFrame(at.frame);
  return {
    stop,
    /** Sets off, or goes on: after a moment in which everything stands, to look where one was. @param {number} [breath]  In seconds. */
    go(breath = 0) {
      stop();
      Object.assign(at, { last: performance.now(), owed: 0, breath });
      pace = { frames: 0, seconds: 0, slow: 0 };
      at.frame = requestAnimationFrame(tick);
    },
  };
}
