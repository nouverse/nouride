// @ts-check
/** Air Cat as the stage plays it (`shared/game.mjs`): a run, what is seen of it and what is heard. */

import { createView } from '../shared/view.mjs';
import { BOSS } from './boss.mjs';
import { LASTS } from './goods.mjs';
import { STEP, aimAt, bomb, darkness, newRun, reachBack, steer, step, wayTo } from './rules.mjs';
import { createScene } from './scene.mjs';
import { TALL, WIDE, placeField } from './sky.mjs';
import { createSounds } from './sounds.mjs';

/** A run that ended is still seen for so long, in seconds, before anything is said about it; and then nothing new happens. */
const SEEN = { lost: 0.8, won: 2.2 };
const SETTLED = 6;

/** @param {import('../shared/game.mjs').Given} given @returns {import('../shared/game.mjs').Game} */
export function createGame({ canvas, pictures, calm, speaker }) {
  const on = createView(canvas, { wide: WIDE, tall: TALL });
  const { view } = on;
  const scene = createScene(on, /** @type {import('./scene.mjs').Pictures} */ (pictures), calm);
  const sounds = createSounds(speaker);
  let run = newRun();
  let night = false;
  /** The fingers on the stage, each where it was last: the one there longest steers. @type {Map<number, { x: number, y: number }>} */
  const fingers = new Map();

  /** On a dark page it sets off at night, and it gets light on the way. */
  const dark = () => (night ? 1 - darkness(run) : darkness(run));
  const fit = () => {
    on.fit();
    placeField(view);
    // A canvas that is not to be seen has no size, and no edge.
    if (view.scale) reachBack(run, view.left);
    scene.fit();
  };

  return {
    long: STEP,
    keys: { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'bomb', Mouse: 'bomb' },
    begin(isDark) {
      run = newRun();
      run.mode = 'flying';
      night = isDark;
      fingers.clear();
    },
    step: () => step(run),
    frame(seconds, now, owed) {
      const happened = run.happened.splice(0);
      scene.show(happened);
      sounds.hear(happened, seconds);
      if (run.mode === 'flying') sounds.hum(Boolean(run.boss), wayTo(run));
      scene.draw(run, owed, seconds, now / 1000, dark());
    },
    draw: (now) => scene.draw(run, 0, 0, now / 1000, dark()),
    fit,
    blur() {
      const softer = on.blur();
      if (softer) fit();
      return softer;
    },

    act(name, isOn) {
      if (name === 'bomb') {
        if (isOn) bomb(run);
      } else run.held[/** @type {keyof typeof run.held} */ (name)] = isOn;
    },
    // A finger pulls the cat along from wherever it came down, so it never covers it; when it is lifted, the next one goes on from where that is. So does a mouse that is held; a free one is where the cat goes.
    point(what, { id, x, y, mouse }) {
      if (mouse) {
        const inside = x >= 0 && y >= 0 && x <= canvas.clientWidth && y <= canvas.clientHeight;
        if (what !== 'up' && inside) aimAt(run, x / view.scale + view.left, y / view.scale + view.top);
        return;
      }
      // Where it was lifted steers nothing: a finger the browser takes away for itself comes up in the page's corner, wherever it was.
      if (what === 'up') {
        fingers.delete(id);
        return;
      }
      const was = fingers.get(id);
      if (was && fingers.keys().next().value === id) steer(run, (x - was.x) / view.scale, (y - was.y) / view.scale);
      if (was || what === 'down') fingers.set(id, { x, y });
    },
    letGo() {
      fingers.clear();
      run.held = { left: false, right: false, up: false, down: false };
    },

    state() {
      if (run.mode !== 'lost' && run.mode !== 'won') return 'riding';
      return run.over < SEEN[run.mode] ? 'riding' : run.over < SETTLED ? 'ending' : 'still';
    },
    tally: () => ({ score: run.points, hearts: run.hearts, bombs: run.bombs }),
    lasting: () => (run.weapon === 'parcel' ? undefined : { name: run.weapon, left: run.left / LASTS.long, ends: run.left <= LASTS.ends }),
    ending() {
      const won = run.mode === 'won';
      const there = run.boss && run.boss.act !== 'comes';
      const far = Math.floor(100 * (there && run.boss ? 1 - run.boss.hp / BOSS.hp : wayTo(run)));
      return {
        why: won ? 'won' : (run.hit ?? ''),
        line: won ? (run.hearts > 1 ? 'won' : 'just') : there ? 'there' : 'way',
        numbers: { n: run.fixed, h: run.hearts, p: far },
        won,
        far,
      };
    },
    async picture(on, size) {
      const { drawRun, ended } = await import('./picture.mjs');
      drawRun(on, size, /** @type {import('./scene.mjs').Pictures} */ (pictures), ended(run, dark()));
      return dark();
    },
  };
}
