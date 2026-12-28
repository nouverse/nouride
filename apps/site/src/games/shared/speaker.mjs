// @ts-check
/**
 * What the games are heard through. No file is fetched: a note is made as it is played, and what each game plays is its
 * own (`sounds.mjs`). Off until the player turns it on, and that choice is kept, for every game.
 *
 * @typedef {{ from: number, to?: number, after?: number, long: number, loud: number, wave?: OscillatorType }} Note  From one pitch to another, in seconds from now, and how loud, 0 to 1.
 * @typedef {ReturnType<typeof createSpeaker>} Speaker
 */

const KEY = 'nouride-play-sound';
/** How loud all of it is together: under what a person is listening to. */
const LOUD = 0.5;
/** How far ahead of the frames a tune is laid, in seconds. */
const AHEAD = 0.25;

/** @returns {boolean} */
function wasOn() {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function createSpeaker() {
  let on = wasOn();
  /** @type {AudioContext | null} */
  let context = null;
  /** @type {GainNode | null} */
  let out = null;
  const tune = { beat: 0, next: 0 };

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

    /** @param {Note} note */
    play({ from, to = from, after = 0, long, loud, wave = 'triangle' }) {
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
    },

    /** The beats of a tune that are due, each with its number and how soon it is: laid a moment ahead of the frames, so that a slow one does not trip it. @param {number} long  One beat, in seconds. @param {(beat: number, after: number) => void} each */
    beats(long, each) {
      if (!on || !context || context.state !== 'running') return;
      if (tune.next < context.currentTime) tune.next = context.currentTime + 0.05;
      while (tune.next < context.currentTime + AHEAD) {
        each(tune.beat++, tune.next - context.currentTime);
        tune.next += long;
      }
    },
  };
}
