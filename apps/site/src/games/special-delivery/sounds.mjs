// @ts-check
/** What the game is heard by: a few notes for what happens, and a small tune under the ride. */

/** The tune, in semitones over its ground note, an eighth at a time; by night the same steps a little darker. */
const BY_DAY = [0, 7, 12, 16, 12, 7, 4, 7, 5, 9, 12, 17, 12, 9, 7, 11];
const BY_NIGHT = [0, 7, 12, 15, 12, 7, 3, 7, 5, 8, 12, 17, 12, 8, 7, 10];
const GROUND = 220;

/** @param {number} steps  Semitones over the ground note. */
const pitch = (steps) => GROUND * 2 ** (steps / 12);

/** @param {import('../shared/speaker.mjs').Speaker} speaker */
export function createSounds({ play, beats }) {
  return {
    /** @param {readonly import('./rules.mjs').Happening[]} happened */
    hear(happened) {
      for (const { what, count } of happened) {
        if (what === 'jump') play({ from: 330, to: 620, long: 0.13, loud: 0.16 });
        // Each message a step higher than the one before, until they are delivered.
        if (what === 'message') play({ from: pitch(12 + Math.min(14, count * 2)), long: 0.16, loud: 0.2 });
        if (what === 'delivery') for (const [i, step] of [12, 16, 19, 24].entries()) play({ from: pitch(step), after: i * 0.07, long: 0.24, loud: 0.2 });
        if (what === 'tumble') {
          play({ from: 300, to: 70, long: 0.5, loud: 0.26, wave: 'sawtooth' });
          play({ from: 180, to: 60, after: 0.16, long: 0.5, loud: 0.2 });
        }
      }
    },

    /** The tune under the ride. @param {number} pace  0 to 1. @param {number} dark  0 to 1. */
    hum(pace, dark) {
      const tune = dark > 0.5 ? BY_NIGHT : BY_DAY;
      beats(0.21 - 0.05 * pace, (beat, after) => {
        play({ from: pitch(/** @type {number} */ (tune[beat % tune.length])), after, long: 0.2, loud: 0.055 });
        if (beat % 4 === 0) play({ from: pitch(/** @type {number} */ (tune[(beat % 16) & 8]) - 12), after, long: 0.4, loud: 0.1, wave: 'sine' });
      });
    },
  };
}
