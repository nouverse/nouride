// @ts-check
/** Special Delivery as the stage plays it (`shared/game.mjs`): a run, what is seen of it and what is heard. */

import { createView } from '../shared/view.mjs';
import { NIGHTFALL, TALL, WIDE } from './road.mjs';
import { FASTEST, SLOWEST, STEP, darkness, metres, newRun, press, release, scoreOf, step } from './rules.mjs';
import { createScene } from './scene.mjs';
import { createSounds } from './sounds.mjs';

/** @param {import('../shared/game.mjs').Given} given @returns {import('../shared/game.mjs').Game} */
export function createGame({ canvas, pictures, calm, speaker }) {
  const view = createView(canvas, { wide: WIDE, tall: TALL });
  const scene = createScene(view, /** @type {import('./scene.mjs').Pictures} */ (pictures), calm);
  const sounds = createSounds(speaker);
  let run = newRun(1);
  let night = 0;
  const fit = () => {
    view.fit();
    scene.fit();
  };

  return {
    long: STEP,
    keys: { Space: 'jump', ArrowUp: 'jump', KeyW: 'jump', ArrowDown: 'down', KeyS: 'down' },
    begin(dark) {
      run = newRun(Math.floor(Math.random() * 2 ** 32));
      run.mode = 'riding';
      night = dark ? NIGHTFALL : 0;
    },
    step: () => step(run),
    frame(seconds, now, owed) {
      const happened = run.happened.splice(0);
      scene.show(happened);
      sounds.hear(happened);
      if (run.mode === 'riding') sounds.hum((run.speed - SLOWEST) / (FASTEST - SLOWEST), darkness(run.distance + night));
      scene.draw(run, owed, seconds, now / 1000, night);
    },
    draw: (now) => scene.draw(run, 0, 0, now / 1000, night),
    fit,
    blur() {
      const softer = view.blur();
      if (softer) fit();
      return softer;
    },

    act(name, on) {
      if (name === 'down') run.down = on;
      else if (on) press(run);
      else release(run);
    },
    // The whole stage is the one button.
    point(what) {
      if (what === 'down') press(run);
      if (what === 'up') release(run);
    },
    letGo() {
      release(run);
      run.down = false;
    },

    state: () => (run.mode !== 'tumbled' ? 'riding' : run.speed < 1 ? 'still' : 'ending'),
    tally: () => ({ score: scoreOf(run), carried: run.carried }),
    ending: () => ({
      why: run.hit ?? '',
      line: run.delivered === 1 ? 'one' : 'result',
      numbers: { n: run.delivered, m: metres(run) },
      won: false,
    }),
  };
}
