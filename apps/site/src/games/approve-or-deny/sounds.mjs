// @ts-check
/** What the game is heard by: a stamp and a few notes for each answer, a tune to work to, and a clock that ticks when there is little time left. */

/** The tune, in semitones over its ground note, an eighth at a time and with room between them; at night the same steps, darker. */
const BY_DAY = [0, null, 7, null, 12, 11, 7, null, 5, null, 9, null, 12, 9, 7, null];
const BY_NIGHT = [0, null, 7, null, 12, 10, 7, null, 5, null, 8, null, 12, 8, 7, null];
const GROUND = 208;

/** @param {number} steps  Semitones over the ground note. */
const pitch = (steps) => GROUND * 2 ** (steps / 12);

/** @param {import('../shared/speaker.mjs').Speaker} speaker */
export function createSounds({ play, beats }) {
  /** One note after the other. @param {readonly number[]} steps @param {number} apart @param {number} long @param {number} loud @param {number} [after] */
  const line = (steps, apart, long, loud, after = 0) => {
    for (const [i, step] of steps.entries()) play({ from: pitch(step), after: after + i * apart, long, loud });
  };
  /** A stamp comes down. */
  const stamp = () => play({ from: 170, to: 60, long: 0.1, loud: 0.3, wave: 'sine' });
  /** How many were right one after the other: each is a step higher, up to an octave. */
  let row = 0;

  return {
    /** @param {readonly import('./rules.mjs').Happening[]} happened */
    hear(happened) {
      for (const what of happened) {
        if (what === 'comes') play({ from: 1500, to: 700, long: 0.05, loud: 0.035 });
        if (what === 'approved' || what === 'denied') {
          stamp();
          line(what === 'approved' ? [12, 16] : [16, 12], 0.07, 0.18, 0.16, 0.03);
          if (++row % 5 === 0) line([19, 24, 28], 0.07, 0.2, 0.14, 0.18);
        }
        if (what === 'wrong' || what === 'late') {
          row = 0;
          if (what === 'wrong') stamp();
          play({ from: 300, to: 75, after: 0.05, long: 0.45, loud: 0.24, wave: 'sawtooth' });
          play({ from: 180, to: 60, after: 0.2, long: 0.45, loud: 0.18 });
        }
        if (what === 'lost') line([12, 8, 5, 0], 0.16, 0.3, 0.18);
        if (what === 'won') line([12, 16, 19, 24, 19, 24, 28], 0.11, 0.34, 0.2);
      }
    },

    /** The tune, and the clock over it. @param {number} dark  0 to 1. @param {boolean} hurries */
    hum(dark, hurries) {
      const tune = dark > 0.5 ? BY_NIGHT : BY_DAY;
      beats(0.23 - 0.03 * dark, (beat, after) => {
        const step = tune[beat % tune.length];
        if (typeof step === 'number') play({ from: pitch(step), after, long: 0.2, loud: 0.05 });
        if (beat % 8 === 0) play({ from: pitch(/** @type {number} */ (tune[beat % 16]) - 12), after, long: 0.5, loud: 0.09, wave: 'sine' });
        if (hurries) play({ from: beat % 2 ? 1250 : 1650, long: 0.035, after, loud: 0.09, wave: 'square' });
      });
    },
  };
}
