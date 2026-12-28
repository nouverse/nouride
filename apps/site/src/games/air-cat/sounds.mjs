// @ts-check
/** What the game is heard by: a few notes for what happens, a tune under the flight, and a darker one in the storm. */

/** The tune, in semitones over its ground note, an eighth at a time. In the storm it stays low and turns in on itself. */
const FLIGHT = [0, 12, 7, 12, 4, 12, 7, 16, 5, 12, 9, 17, 7, 14, 11, 19];
const STORM = [0, 0, 12, 0, 3, 0, 12, 1, 0, 0, 12, 0, 6, 5, 3, 1];
const GROUND = 196;

/** @param {number} steps  Semitones over the ground note. */
const pitch = (steps) => GROUND * 2 ** (steps / 12);
/** How high what is thrown sounds. */
const THROWS = /** @type {Record<string, [number, number]>} */ ({ parcel: [520, 380], letter: [700, 560], pigeon: [860, 1080], stamp: [240, 120] });

/** @param {import('../shared/speaker.mjs').Speaker} speaker */
export function createSounds({ play, beats }) {
  /** Each one put right soon after another is a step higher. */
  const run = { steps: 0, now: 0, last: 0 };
  return {
    /** @param {readonly import('./rules.mjs').Happening[]} happened @param {number} seconds */
    hear(happened, seconds) {
      run.now += seconds;
      for (const { what, count, of } of happened) {
        if (what === 'throw') {
          const [from, to] = THROWS[of ?? ''] ?? [500, 400];
          play({ from, to, long: 0.06, loud: of === 'stamp' ? 0.12 : 0.028 });
        }
        if (what === 'fixed') {
          run.steps = run.now - run.last < 0.9 ? Math.min(12, run.steps + 2) : 0;
          run.last = run.now;
          play({ from: pitch(19 + run.steps), long: 0.12, loud: 0.13 });
          if (count >= 80) play({ from: pitch(12), to: pitch(24), long: 0.3, loud: 0.16 });
        }
        if (what === 'line') for (const [i, step] of [24, 28, 31].entries()) play({ from: pitch(step), after: i * 0.06, long: 0.16, loud: 0.13 });
        if (what === 'crate') for (const [i, step] of [12, 16, 19, 24].entries()) play({ from: pitch(step), after: i * 0.05, long: 0.2, loud: 0.17 });
        if (what === 'spent') for (const [i, step] of [16, 12].entries()) play({ from: pitch(step), after: i * 0.09, long: 0.16, loud: 0.13 });
        if (what === 'dart') play({ from: 420, to: 240, long: 0.12, loud: 0.07, wave: 'square' });
        if (what === 'lash') play({ from: 900, to: 90, long: 0.26, loud: 0.16, wave: 'sawtooth' });
        if (what === 'hit') play({ from: 320, to: 90, long: 0.36, loud: 0.24, wave: 'sawtooth' });
        if (what === 'bomb') {
          play({ from: 90, to: 420, long: 0.4, loud: 0.26, wave: 'sine' });
          play({ from: pitch(12), to: pitch(31), long: 0.45, loud: 0.14 });
        }
        if (what === 'storm') for (const i of [0, 1, 2]) play({ from: pitch(1), to: pitch(-4), after: i * 0.55, long: 0.5, loud: 0.2, wave: 'sawtooth' });
        if (what === 'lost') for (const [i, step] of [12, 8, 5, 0].entries()) play({ from: pitch(step), after: 0.2 + i * 0.16, long: 0.3, loud: 0.18 });
        if (what === 'won') for (const [i, step] of [12, 16, 19, 24, 19, 24, 28].entries()) play({ from: pitch(step), after: i * 0.11, long: 0.34, loud: 0.2 });
      }
    },

    /** The tune under the flight. @param {boolean} stormy @param {number} pace  0 to 1, as it gets on. */
    hum(stormy, pace) {
      const tune = stormy ? STORM : FLIGHT;
      beats(stormy ? 0.15 : 0.19 - 0.03 * pace, (beat, after) => {
        const step = /** @type {number} */ (tune[beat % tune.length]);
        play({ from: pitch(step), after, long: 0.17, loud: 0.05 });
        if (beat % 4 === 0) play({ from: pitch((stormy ? 0 : /** @type {number} */ (tune[(beat % 16) & 8])) - 12), after, long: 0.34, loud: 0.1, wave: 'sine' });
      });
    },
  };
}
