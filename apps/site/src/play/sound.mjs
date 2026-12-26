// @ts-check
/**
 * The game's sound, made as it plays: a few notes for what happens and a small tune under the ride. No file is
 * fetched. Off until the player turns it on, and that choice is kept.
 */

const KEY = 'nouride-play-sound';

/** The tune, in semitones over its ground note, an eighth at a time; by night the same steps a little darker. */
const BY_DAY = [0, 7, 12, 16, 12, 7, 4, 7, 5, 9, 12, 17, 12, 9, 7, 11];
const BY_NIGHT = [0, 7, 12, 15, 12, 7, 3, 7, 5, 8, 12, 17, 12, 8, 7, 10];
const GROUND = 220;
/** How loud all of it is together: under what a person is listening to. */
const LOUD = 0.5;

/** @param {number} steps  Semitones over the ground note. */
const pitch = (steps) => GROUND * 2 ** (steps / 12);

/** @returns {boolean} */
function wasOn() {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function createSound() {
  let on = wasOn();
  /** @type {AudioContext | null} */
  let context = null;
  /** @type {GainNode | null} */
  let out = null;
  let beat = 0;
  let next = 0;

  /** Only from a press: a browser gives no sound to a page nobody touched. */
  const wake = () => {
    if (!on) return;
    if (!context) {
      context = new AudioContext();
      out = context.createGain();
      out.gain.value = LOUD;
      out.connect(context.destination);
    }
    if (context.state !== 'running') void context.resume();
  };

  /** @param {{ from: number, to?: number, after?: number, long: number, loud: number, wave?: OscillatorType }} note */
  const play = ({ from, to = from, after = 0, long, loud, wave = 'triangle' }) => {
    if (!on || !context || !out || context.state !== 'running') return;
    const start = context.currentTime + after;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.type = wave;
    tone.frequency.setValueAtTime(from, start);
    if (to !== from) tone.frequency.exponentialRampToValueAtTime(to, start + long);
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(loud, start + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + long);
    tone.connect(volume).connect(out);
    tone.start(start);
    tone.stop(start + long + 0.03);
  };

  return {
    isOn: () => on,
    wake,

    /** @param {boolean} wanted */
    set(wanted) {
      on = wanted;
      try {
        if (on) localStorage.setItem(KEY, 'on');
        else localStorage.removeItem(KEY);
      } catch {
        // Kept for this page only.
      }
      if (on) wake();
      else if (context) void context.suspend();
    },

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

    /** The tune, kept a moment ahead of the frames so that a slow one does not trip it. @param {number} pace  0 to 1. @param {number} dark  0 to 1. */
    hum(pace, dark) {
      if (!on || !context || context.state !== 'running') return;
      if (next < context.currentTime) next = context.currentTime + 0.05;
      const eighth = 0.21 - 0.05 * pace;
      while (next < context.currentTime + 0.25) {
        const tune = dark > 0.5 ? BY_NIGHT : BY_DAY;
        const after = next - context.currentTime;
        play({ from: pitch(/** @type {number} */ (tune[beat % tune.length])), after, long: 0.2, loud: 0.055 });
        if (beat % 4 === 0) play({ from: pitch(/** @type {number} */ (tune[(beat % 16) & 8]) - 12), after, long: 0.4, loud: 0.1, wave: 'sine' });
        beat++;
        next += eighth;
      }
    },
  };
}
