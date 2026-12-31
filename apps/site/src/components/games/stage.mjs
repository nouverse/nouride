// @ts-check
/**
 * A game on its page: the stage's buttons and cards, the focus, and what is said around a run.
 *
 * It is fetched with the game when somebody presses Play, and not before (`Stage.astro`). It knows no game by name: one
 * is handed to it, and tells it what happened (`games/shared/game.mjs`). `data-state` on the root says how things stand,
 * and the stylesheet shows the sheet that goes with it: `idle`, `loading`, `riding`, `paused`, `over`.
 *
 * @typedef {import('../../games/shared/game.mjs').Game} Game
 * @typedef {import('../../games/shared/game.mjs').Given} Given
 * @typedef {import('../../games/shared/game.mjs').Words} Own
 * @typedef {import('../../i18n/games.mjs').GamesCopy} Copy
 * @typedef {Copy & Pick<Own, 'lines' | 'why'> & { name: string, dareText: string }} Words  What the script says: the page's words and the game's.
 */

import { listen } from '../../games/shared/input.mjs';
import { createLoop } from '../../games/shared/loop.mjs';
import { createMouse } from '../../games/shared/mouse.mjs';
import { IN_VIEW, restWhenLeft } from '../../games/shared/rest.mjs';
import { createBest, dareLink, daredBy } from '../../games/shared/score.mjs';
import { createSpeaker } from '../../games/shared/speaker.mjs';
import { createCard } from './card.mjs';
import { counted } from './counted.mjs';

/** After a run a press is a press for the last moment of it, not for the next run, for this long. */
const LAST_PRESS = 550;
/** Back from a pause everything stands for a moment, in seconds: time to look where one was. */
const BREATH = 0.7;
/** How long the page may take to bring the stage into the window, in seconds. */
const COMES = 1;
/** A run that is over is drawn on for so long at least. */
const SETTLES = 1500;

/** @param {string} text @param {Record<string, number>} numbers */
const say = (text, numbers) => text.replace(/\{(\w)\}/g, (_, name) => String(numbers[name] ?? ''));
/** @param {Element} el @param {string | number} text */
const write = (el, text) => {
  if (el.textContent !== String(text)) el.textContent = String(text);
};
/** A picture that stays decoded. Of an image a browser drops what it decoded once it was not drawn for some seconds, and does it again in the frame that needs it: a run stands still for that on a phone. @param {string} src */
async function pictureAt(src) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return createImageBitmap(image);
}

/** @param {HTMLElement} root  The element of `Stage.astro`. @param {(given: Given) => Game | Promise<Game>} createGame */
export async function openStage(root, createGame) {
  /** @type {Words} */
  const words = JSON.parse(root.dataset.words ?? '{}');
  const best = createBest(root.dataset.best ?? '');
  /** @type {Array<[string, string]>} */
  const files = Object.entries(JSON.parse(root.dataset.files ?? '{}'));
  const pictures = Object.fromEntries(await Promise.all(files.map(async ([name, src]) => /** @type {const} */ ([name, await pictureAt(src)]))));

  /** @template {HTMLElement} [T=HTMLElement] @param {string} name @returns {T} */
  const part = (name) => /** @type {T} */ (root.querySelector(`[data-${name}]`));
  const stage = part('stage');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const speaker = createSpeaker();
  const game = await createGame({ canvas: /** @type {HTMLCanvasElement} */ (root.querySelector('canvas')), pictures, calm, speaker, locale: root.dataset.locale === 'id' ? 'id' : 'en' });
  const dare = daredBy(location.hash);

  /** The run that was finished last. */
  let last = { score: 0, record: false, feat: '', sent: '', link: '' };
  /** `coming`: seconds left for the page to be at the game, after a press on a card in the part of it there was. `over`: when the run ended. */
  const at = { coming: 0, over: 0 };
  /** Which game, and the how many-th run of it on this page. */
  const which = { game: root.dataset.game ?? '', run: 0 };
  let inView = true;
  /** How much of it is in the window, as the browser last said. */
  let shown = 1;
  const playing = () => root.dataset.state === 'riding';

  /** @param {'idle' | 'loading' | 'riding' | 'paused' | 'over'} state */
  const become = (state) => {
    root.dataset.state = state;
    tellPage();
  };
  /** The page's companion is away while this cat is the one to look at. */
  const tellPage = () => document.dispatchEvent(new CustomEvent('nouride:play', { detail: { on: inView && root.dataset.state !== 'idle' } }));

  const counts = [...root.querySelectorAll('[data-count]')].map((el) => ({ el, name: /** @type {HTMLElement} */ (el).dataset.count ?? '' }));
  const deeds = [...root.querySelectorAll('[data-act]')].map((el) => /** @type {HTMLElement} */ (el));
  /** Where a game has them (`lasts` in its front): the ring in the corner, and the marks that can stand in it. */
  const ring = /** @type {HTMLElement | null} */ (root.querySelector('[data-lasting]'));
  const marks = [...root.querySelectorAll('[data-lasts]')].map((el) => /** @type {HTMLElement} */ (el));
  const showLasting = () => {
    const has = game.lasting?.();
    if (!ring) return;
    ring.hidden = !has;
    if (!has) return;
    for (const mark of marks) mark.hidden = mark.dataset.lasts !== has.name;
    ring.style.setProperty('--left', has.left.toFixed(2));
    ring.toggleAttribute('data-ends', has.ends);
  };
  /** The card of a game that asks on one, which lies over its canvas. */
  const card = root.dataset.asked === undefined ? undefined : createCard(root, game, { playing, after: () => stage.focus({ preventScroll: true }) });
  const count = () => {
    const tally = game.tally();
    for (const { el, name } of counts) {
      write(el, tally[name] ?? 0);
      el.closest('[data-act]')?.toggleAttribute('data-none', !tally[name]);
    }
    showLasting();
    card?.show();
  };

  const loop = createLoop({
    long: () => game.long,
    before(seconds) {
      if (at.coming <= 0) return;
      at.coming -= seconds;
      if (at.coming <= 0) look();
    },
    step: () => game.step(),
    frame(seconds, now, owed) {
      game.frame(seconds, now, owed);
      // Also in the frame a run ends in: the card that follows says no other number than the corner does.
      count();
      if (game.state() === 'riding') return;
      at.over ||= now;
      if (now - at.over < LAST_PRESS) return;
      if (playing()) finish();
      // Nothing moves any more: the last frame stays.
      if (game.state() === 'still' && now - at.over > SETTLES) loop.stop();
    },
    slow: () => game.blur(),
  });
  /** @param {number} [breath] */
  const go = (breath) => {
    loop.stop();
    become('riding');
    stage.focus({ preventScroll: true });
    loop.go(breath);
    mouse?.take();
  };

  /** The whole stage into the window, and out from under the page's header. @param {ScrollBehavior} [behavior] */
  const bring = (behavior = calm ? 'auto' : 'smooth') => {
    const { top, bottom, left, width, height } = stage.getBoundingClientRect();
    const whole = top >= 0 && bottom <= window.innerHeight && root.contains(document.elementFromPoint(left + width / 2, top + 1));
    at.coming = !whole && playing() ? COMES : 0;
    if (whole) return;
    // What the page leaves free for its header, over whatever it scrolls to. Where that is too little room, the foot of the stage counts: the ground is there.
    const header = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    stage.scrollIntoView({ block: height > window.innerHeight - header ? 'end' : 'center', behavior });
  };

  const start = () => {
    speaker.wake();
    game.begin(document.documentElement.dataset.theme === 'dark');
    at.over = 0;
    which.run++;
    counted('game-start', { ...which, dared: dare !== null });
    count();
    // The canvas has no size to fit before it is shown.
    become('riding');
    game.fit();
    card?.lies();
    const { top, bottom } = stage.getBoundingClientRect();
    // Not where it was scrolled out of sight while it was fetched: whoever pressed Play is reading something else.
    if (top < window.innerHeight && bottom > 0) bring();
    go();
    // Nor does it go on for nobody.
    if (document.hidden || !document.hasFocus()) pause();
  };

  /** @param {boolean} [stays]  The way on is under the focus for when the player is back: not where the focus is what left. */
  const pause = (stays = true) => {
    if (!playing() || game.state() !== 'riding') return;
    loop.stop();
    at.coming = 0;
    game.letGo();
    become('paused');
    mouse?.free();
    if (stays) part('resume').focus({ preventScroll: true });
  };
  const resume = () => {
    speaker.wake();
    go(BREATH);
    bring();
  };
  /** It rests when too little of it is in the window, once the page had its time to bring it there. */
  const look = () => {
    inView = at.coming > 0 || shown >= IN_VIEW;
    if (!inView) pause();
    tellPage();
  };

  const finish = () => {
    const { why, line, numbers, won, far, came } = game.ending();
    const score = game.tally().score ?? 0;
    counted('game-over', { ...which, won, score, why, line, ...(far !== undefined && { far }) });
    const record = best.keep(score);
    // Beside the score stands the best: that this is one, or how much it is where there is any.
    const beside = record ? words.record : best.now() ? `${words.best} ${best.now()}` : '';
    const result = say(words.lines[line] ?? '', numbers);
    const against = dare ? say(score > dare ? words.beaten : words.stands, { n: dare }) : '';
    write(part('said'), words.why[why] ?? '');
    const tale = part('came');
    if (tale) write(tale, came?.said ?? '');
    write(part('total'), score);
    write(part('result'), result);
    write(part('against'), against);
    write(part('record'), beside);
    part('record').toggleAttribute('data-new', record);
    last = { score, record, feat: won ? (words.why[why] ?? '') : '', sent: came?.sent ?? '', link: dareLink(new URL(root.dataset.page ?? '/', location.href).href, score) };
    write(part('best-score'), best.now());
    part('top').hidden = false;
    write(part('live'), [`${words.score} ${score}.`, record ? beside : beside && `${beside}.`, result, against].filter(Boolean).join(' '));
    become('over');
    card?.lies();
    mouse?.free();
    if (root.contains(document.activeElement)) part('again').focus({ preventScroll: true });
  };

  /** What fills the sheet a run is shared from, once it was fetched. @type {Promise<(finished: import('./share.mjs').Finished) => Promise<void>> | undefined} */
  let filling;
  /** The sheet is there with the press, and the picture on it when that is drawn. */
  const shareRun = async () => {
    /** @type {HTMLDialogElement} */
    const sheet = part('sheet');
    write(part('link'), last.link);
    sheet.showModal();
    // Its name has the focus first. The way out would have it otherwise, with a ring around it that is the loudest thing there.
    part('sheet-title').focus();
    try {
      filling ??= import('./share.mjs').then(({ createSheet }) => createSheet(root, game.picture, words));
      await (await filling)(last);
    } catch {
      // Not fetched: the link needs nothing that is not here already.
      filling = undefined;
      sheet.dataset.state = 'failed';
      part('link').hidden = false;
    }
  };

  const mouse = root.dataset.steers === undefined ? undefined : createMouse({ stage, playing, point: game.point, pause: () => pause() });
  listen({ root, stage, buttons: deeds, playing, keys: game.keys, act: game.act, point: game.point, pause: () => pause(), mouse });
  restWhenLeft({
    root,
    stage,
    pause,
    seen(now) {
      shown = now;
      look();
    },
    laidOut(turned) {
      if (root.dataset.state === 'idle' || root.dataset.state === 'loading') return;
      game.fit();
      card?.lies();
      game.draw(performance.now());
      // A phone turned shows another part of the page, to somebody whose hands are busy: it rests, and is there to go on with.
      if (!turned || !inView) return;
      pause();
      bring('instant');
    },
  });

  /** Whether the finger that is down, or was last, came down on the finished game: the card may come up under one that still plays. */
  let onCard = false;
  root.addEventListener('pointerdown', () => (onCard = root.dataset.state === 'over'), true);
  /** What a click on the finished game does: not for the last press of a run let go there, and none for a finger that moves the page. @param {() => void} act @returns {(event: MouseEvent) => void} */
  const meant = (act) => (event) => {
    if (root.dataset.state === 'over' && (onCard || !event.detail)) act();
  };
  stage.addEventListener('click', meant(start));
  part('again').addEventListener('click', meant(start));
  part('share').addEventListener('click', meant(shareRun));
  part('resume').addEventListener('click', resume);
  part('pause').addEventListener('click', () => pause());
  const knob = part('sound');
  const showSound = () => knob.setAttribute('aria-pressed', String(speaker.isOn()));
  knob.addEventListener('click', () => {
    speaker.set(!speaker.isOn());
    showSound();
    if (playing()) stage.focus({ preventScroll: true });
  });
  showSound();

  return { start };
}
