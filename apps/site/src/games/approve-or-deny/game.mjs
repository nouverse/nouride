// @ts-check
/** Approve or Deny as the stage plays it (`shared/game.mjs`): a shift, what is on its card, what is seen around that and what is heard. */

import { createView } from '../shared/view.mjs';
import { createCard } from './card.mjs';
import { DEEP, TALL, WIDE } from './office.mjs';
import { STEP, cardOf, farOf, hurries, isOver, leftOf, newRun, press, step } from './rules.mjs';
import { createScene } from './scene.mjs';
import { createSounds } from './sounds.mjs';

/** After a shift the fires burn on for so long, in seconds; and then nothing moves any more. */
const SETTLED = 6;

/** The cards, by the reader's language: that one's are fetched, and no others. Each has a call of its own, because of two in one choice the build makes a single one, and that fetches the other language's too. */
const decks = { en: () => import('./cards.en.mjs'), id: () => import('./cards.id.mjs') };
/** What is asked for, with the full stop it has none of. @param {string} ask */
const sentence = (ask) => (/[.!?]”?$/.test(ask) ? ask : `${ask}.`);
/** What the player did, by its name in the words. @param {boolean | null} answer */
const nameOf = (answer) => (answer === null ? 'late' : answer ? 'approved' : 'denied');

/** @param {import('../shared/game.mjs').Given} given @returns {Promise<import('../shared/game.mjs').Game>} */
export async function createGame({ canvas, pictures, calm, speaker, locale }) {
  const { deck, says } = await decks[locale]();
  const on = createView(canvas, { wide: WIDE, tall: TALL });
  const { view } = on;
  const scene = createScene(on, /** @type {import('./scene.mjs').Pictures} */ (pictures), calm);
  const sounds = createSounds(speaker);
  const card = createCard(calm);
  /** What was asked on this page already: it comes again when there is nothing new. @type {Set<number>} */
  const seen = new Set();
  let run = newRun(deck, new Set(), 1);
  let night = false;
  /** The hand on the stage came down on what is told there: let go, it goes on. */
  let goesOn = false;
  /** What a reader hears who does not see the card, and whether the answer before was right. */
  const told = { heard: '', right: false };

  const fit = () => {
    on.fit();
    view.left = -view.w / 2;
    view.top = DEEP - view.h;
    scene.fit();
  };
  /** On a page that is dark from the start it is night all along, and the office gets darker still. */
  const dark = () => (night ? 1 : run.dark);
  const gloom = () => (night ? run.dark * 0.45 : 0);

  /** @param {boolean} ok */
  const answer = (ok) => {
    const asks = run.mode === 'asks';
    press(run, ok);
    if (asks) card.fling();
  };
  /** What comes of a mistake is on its card; and where nobody answered, the agent did as it liked. @param {{ card: number, answer: boolean | null }} mistake */
  const cameOf = ({ card: place, answer: given }) => (given === null ? says.late[place % says.late.length] : deck[place]?.oops) ?? '';

  /** @param {readonly import('./rules.mjs').Happening[]} happened */
  const tell = (happened) => {
    for (const what of happened) {
      const { from, ask, small } = /** @type {import('./deck.mjs').Ask} */ (cardOf(run));
      if (what === 'comes') told.heard = `${told.right ? `${says.was.right} ` : ''}${says.who(from)}: ${sentence(ask)} ${small}`;
      if (run.mistake && (what === 'wrong' || what === 'late')) told.heard = `${says.was.wrong} ${says.did[nameOf(run.mistake.answer)]}. ${cameOf(run.mistake)} ${says.servers[run.servers]}`;
      told.right = what === 'approved' || what === 'denied';
    }
  };

  return {
    long: STEP,
    keys: { ArrowLeft: 'deny', ArrowRight: 'approve', Space: 'on', Enter: 'on' },
    begin(isDark) {
      run = newRun(deck, seen, Math.floor(Math.random() * 2 ** 32));
      night = isDark;
      Object.assign(told, { heard: '', right: false });
      card.fling();
    },
    step() {
      const asks = run.mode === 'asks';
      // Held out to a side as the time runs out, it was answered.
      if (asks && run.since + STEP >= run.long && card.side()) answer(card.side() > 0);
      step(run);
      if (asks && run.answer === null && run.mode !== 'asks') card.fling();
    },
    frame(seconds, now) {
      const happened = run.happened.splice(0);
      tell(happened);
      card.rest(seconds);
      scene.show(happened, run);
      sounds.hear(happened);
      if (!isOver(run)) sounds.hum(dark(), run.mode === 'asks' && hurries(run));
      scene.draw(run, seconds, now / 1000, dark(), gloom());
    },
    // All that was under way has come to its end.
    draw: (now) => scene.draw(run, Infinity, now / 1000, dark(), gloom()),
    fit,
    blur() {
      const softer = on.blur();
      if (softer) fit();
      return softer;
    },

    act(name, isOn) {
      if (isOn && (name !== 'on' || run.mode === 'tells')) answer(name === 'approve');
    },
    // Anywhere on the stage a hand takes the card along, and lets go of it for an answer or short of one.
    point(what, { id, x, taken }) {
      const now = performance.now() / 1000;
      if (what === 'down') {
        goesOn = run.mode === 'tells';
        card.take(id, x, now);
      } else if (card.isHeldBy(id)) {
        if (what === 'move') card.pull(x, now);
        else if (taken) card.letGo();
        else {
          const side = card.drop();
          if (run.mode === 'asks' ? side : goesOn) answer(side > 0);
        }
      }
    },
    letGo: card.letGo,

    state: () => (!isOver(run) ? 'riding' : run.since < SETTLED ? 'ending' : 'still'),
    tally: () => ({ score: run.points }),
    asked() {
      const { from, ask, small } = /** @type {import('./deck.mjs').Ask} */ (cardOf(run));
      const slip = run.mode === 'tells' || run.mode === 'lost' ? run.mistake : null;
      return {
        tells: slip !== null,
        ...(slip ? { who: `${says.did[nameOf(slip.answer)]}: ${ask}`, what: cameOf(slip), small: says.servers[run.servers] ?? '' } : { who: says.who(from), what: ask, small }),
        nth: `${run.at + 1}/${run.line.length}`,
        heard: told.heard,
        left: leftOf(run),
        ends: run.mode === 'asks' && hurries(run),
        ...card.lies(run),
      };
    },
    behind: scene.behind,
    ending() {
      const won = run.mode === 'won';
      const [slip, all] = [run.mistake, run.line.length];
      const how = nameOf(slip ? slip.answer : null);
      const came = slip && `${sentence(deck[slip.card]?.ask ?? '')} ${cameOf(slip)}`;
      return {
        why: won ? 'won' : how,
        line: !won ? 'lost' : run.settled === all ? 'clean' : run.servers > 1 ? 'won' : 'one',
        numbers: { n: run.settled, c: all, s: run.servers },
        won,
        far: farOf(run),
        ...(came && { came: { said: `${says.did[how]}: ${came}`, sent: `${says.sent[how]}: ${came}` } }),
      };
    },
    async picture(on, size) {
      const { drawRun, ended } = await import('./picture.mjs');
      drawRun(on, size, /** @type {import('./scene.mjs').Pictures} */ (pictures), ended(run, dark(), says));
      return dark();
    },
  };
}
