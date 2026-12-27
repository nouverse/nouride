// @ts-check
/**
 * The game on a page: the loop, the keys and the finger, pausing, and what the page around it says.
 *
 * It is fetched when somebody presses Play and not before (`components/play/Game.astro`). The rules are `rules.mjs`,
 * what is seen `scene.mjs`, what is heard `sound.mjs`; `data-state` on the root says how things stand, and the
 * stylesheet shows the card that goes with it: `idle`, `loading`, `riding`, `paused`, `over`.
 *
 * The keys are the game's only while it is ridden, and only while the focus is in it: anywhere else on the page a
 * space still scrolls.
 */

import { FASTEST, SLOWEST, STEP, darkness, metres, newRun, press, release, scoreOf, step } from './rules.mjs';
import { createScene } from './scene.mjs';
import { bestScore, dareLink, daredBy, keepScore } from './score.mjs';
import { createSound } from './sound.mjs';

/** After a tumble a press is a press for the last jump, not for the next run, for this long. */
const LAST_PRESS = 550;
/** Back from a pause the road stands for a moment, in seconds: time to look where one was. */
const BREATH = 0.7;
/** The game rests when less of it than this is in the window. */
const IN_VIEW = 0.4;
/** How long the page may take to bring it there, in seconds. */
const COMES = 1;
/** Two seconds in a row of frames slower than this, in seconds each, and it is drawn less sharply. */
const SLOW_FRAME = 1 / 42;

/** @param {HTMLElement} root  The element of `components/play/Game.astro`. */
export async function openGame(root) {
  /** @type {import('../i18n/play.mjs').PlayCopy} */
  const words = JSON.parse(root.dataset.words ?? '{}');
  /** @type {Record<'ride' | 'air' | 'tumble' | 'things', string>} */
  const files = JSON.parse(root.dataset.files ?? '{}');
  /** @param {string} src */
  const picture = async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
  };
  const [ride, air, tumble, things] = await Promise.all([picture(files.ride), picture(files.air), picture(files.tumble), picture(files.things)]);

  /** @template {HTMLElement} [T=HTMLElement] @param {string} name @returns {T} */
  const part = (name) => /** @type {T} */ (root.querySelector(`[data-${name}]`));
  const stage = part('stage');
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = createScene(/** @type {HTMLCanvasElement} */ (root.querySelector('canvas')), { ride, air, tumble, things }, still);
  const sound = createSound();
  const dare = daredBy(location.hash);

  let run = newRun(1);
  /** `coming`: seconds left for the page to be at the game, after a press on a card in the part of it there was. */
  const at = { frame: 0, last: 0, owed: 0, breath: 0, coming: 0, tumbled: 0 };
  let night = 0;
  let pace = { frames: 0, seconds: 0, slow: 0 };
  let inView = true;
  /** How much of it is in the window, as the browser last said. */
  let share = 1;

  /** @param {string} text @param {Record<string, number>} numbers */
  const say = (text, numbers) => text.replace(/\{(\w)\}/g, (_, name) => String(numbers[name] ?? ''));
  /** @param {HTMLElement} el @param {string | number} text */
  const write = (el, text) => {
    if (el.textContent !== String(text)) el.textContent = String(text);
  };

  /** @param {'idle' | 'loading' | 'riding' | 'paused' | 'over'} state */
  const become = (state) => {
    root.dataset.state = state;
    tellPage();
  };
  /** The page's companion is away while this cat is the one to look at. */
  const tellPage = () => document.dispatchEvent(new CustomEvent('nouride:play', { detail: { on: inView && root.dataset.state !== 'idle' } }));

  const count = () => {
    write(part('score'), scoreOf(run));
    write(part('carried'), run.carried);
  };

  /** @param {number} now */
  const tick = (now) => {
    at.frame = requestAnimationFrame(tick);
    const seconds = Math.min(0.1, Math.max(0, (now - at.last) / 1000));
    at.last = now;
    keepUp(seconds);
    if (at.coming > 0) {
      at.coming -= seconds;
      if (at.coming <= 0) look();
    }
    if (at.breath > 0) at.breath -= seconds;
    else at.owed += seconds;
    for (; at.owed >= STEP; at.owed -= STEP) step(run);
    const happened = run.happened.splice(0);
    scene.show(happened);
    sound.hear(happened);
    if (run.mode === 'riding') sound.hum((run.speed - SLOWEST) / (FASTEST - SLOWEST), darkness(run.distance + night));
    // Also in the frame it tumbles in: the card that follows says no other number than the corner does.
    count();
    scene.draw(run, at.owed, seconds, now / 1000, night);
    if (happened.some(({ what }) => what === 'tumble')) at.tumbled = now;
    if (run.mode !== 'tumbled' || now - at.tumbled < LAST_PRESS) return;
    if (root.dataset.state === 'riding') finish();
    // Rolled to a stop: the last frame stays, and nothing more is drawn.
    if (run.speed < 1 && now - at.tumbled > 1500) cancelAnimationFrame(at.frame);
  };

  /** A device that cannot draw it this sharply gets it less sharp, not slower. @param {number} seconds */
  const keepUp = (seconds) => {
    pace.frames++;
    pace.seconds += seconds;
    if (pace.seconds < 1) return;
    const slow = pace.seconds / pace.frames > SLOW_FRAME ? pace.slow + 1 : 0;
    pace = { frames: 0, seconds: 0, slow: slow % 2 };
    if (slow === 2) scene.blur();
  };

  const go = () => {
    cancelAnimationFrame(at.frame);
    Object.assign(at, { last: performance.now(), owed: 0 });
    pace = { frames: 0, seconds: 0, slow: 0 };
    become('riding');
    stage.focus({ preventScroll: true });
    at.frame = requestAnimationFrame(tick);
  };

  /** The whole stage into the window, and out from under the page's header. @param {ScrollBehavior} [behavior] */
  const bring = (behavior = still ? 'auto' : 'smooth') => {
    const { top, bottom, left, width, height } = stage.getBoundingClientRect();
    const whole = top >= 0 && bottom <= window.innerHeight && root.contains(document.elementFromPoint(left + width / 2, top + 1));
    at.coming = !whole && root.dataset.state === 'riding' ? COMES : 0;
    if (whole) return;
    // What the page leaves free for its header, over whatever it scrolls to. Where that is too little room, the foot of the stage counts: the road is there.
    const header = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    stage.scrollIntoView({ block: height > window.innerHeight - header ? 'end' : 'center', behavior });
  };

  const start = () => {
    sound.wake();
    run = newRun(Math.floor(Math.random() * 2 ** 32));
    // On a dark page the ride begins at night, and it gets light on the way.
    night = document.documentElement.dataset.theme === 'dark' ? 7000 : 0;
    run.mode = 'riding';
    at.breath = 0;
    count();
    // The canvas has no size to fit before it is shown.
    become('riding');
    scene.fit();
    const { top, bottom } = stage.getBoundingClientRect();
    // Not where it was scrolled out of sight while it was fetched: whoever pressed Play is reading something else.
    if (top < window.innerHeight && bottom > 0) bring();
    go();
    // Nor does it ride for nobody.
    if (document.hidden || !document.hasFocus()) pause();
  };

  /** @param {boolean} [stays]  The way on is under the focus for when the player is back: not where the focus is what left. */
  const pause = (stays = true) => {
    if (root.dataset.state !== 'riding' || run.mode !== 'riding') return;
    cancelAnimationFrame(at.frame);
    at.coming = 0;
    release(run);
    run.down = false;
    become('paused');
    if (stays) part('resume').focus({ preventScroll: true });
  };
  const resume = () => {
    sound.wake();
    at.breath = BREATH;
    go();
    bring();
  };
  /** It rests when too little of it is in the window, once the page had its time to bring it there. */
  const look = () => {
    inView = at.coming > 0 || share >= IN_VIEW;
    if (!inView) pause();
    tellPage();
  };

  const finish = () => {
    const score = scoreOf(run);
    const record = keepScore(score);
    const result = say(run.delivered === 1 ? words.one : words.result, { n: run.delivered, m: metres(run) });
    const against = dare ? say(score > dare ? words.beaten : words.stands, { n: dare }) : '';
    write(part('said'), words.hit[/** @type {keyof typeof words.hit} */ (run.hit)] ?? '');
    write(part('total'), score);
    write(part('result'), result);
    write(part('against'), against);
    part('record').hidden = !record;
    part('link').hidden = true;
    write(part('dare'), words.dare);
    write(part('best'), bestScore());
    part('top').hidden = false;
    write(part('live'), [`${words.score} ${score}.`, record ? words.record : `${words.best} ${bestScore()}.`, result, against].join(' ').trim());
    become('over');
    if (root.contains(document.activeElement)) part('again').focus({ preventScroll: true });
  };

  /** Hands the link over the way the device does: its own sheet on a phone, the clipboard elsewhere, and in plain sight where neither works. */
  const dareFriend = async () => {
    const score = scoreOf(run);
    const url = dareLink(new URL(root.dataset.page ?? '/', location.href).href, score);
    const text = say(words.dareText, { n: score });
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: words.name, text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      write(part('dare'), words.copied);
    } catch {
      write(part('link'), url);
      part('link').hidden = false;
    }
  };

  const JUMPS = ['Space', 'ArrowUp', 'KeyW'];
  const DOWNS = ['ArrowDown', 'KeyS'];
  /** A jump's key, still down. When a card comes meanwhile its button has the focus, and the key coming up there would press it. */
  let held = false;
  /** @param {KeyboardEvent} event */
  const onKey = (event) => {
    if (root.dataset.state !== 'riding') {
      if (!event.repeat) held = false;
      else if (held && JUMPS.includes(event.code)) event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // A button in the corner is still a button.
    if (event.target instanceof HTMLButtonElement && (event.code === 'Space' || event.code === 'Enter')) return;
    if (JUMPS.includes(event.code)) {
      held = true;
      if (!event.repeat) press(run);
    } else if (DOWNS.includes(event.code)) run.down = true;
    else if (event.code === 'Escape' || event.code === 'KeyP') pause();
    else return;
    event.preventDefault();
  };
  /** @param {KeyboardEvent} event */
  const onKeyUp = (event) => {
    if (JUMPS.includes(event.code)) {
      release(run);
      if (held && root.dataset.state !== 'riding') event.preventDefault();
      held = false;
    }
    if (DOWNS.includes(event.code)) run.down = false;
  };
  /** @param {PointerEvent} event */
  const onPress = (event) => {
    if (event.button !== 0 || root.dataset.state !== 'riding') return;
    event.preventDefault();
    press(run);
  };
  /** Whether the finger that is down, or was last, came down on the finished game: the card may come up under one that still jumps. */
  let onCard = false;
  /** What a click on the finished game does: not for the last jump's press let go there, and none for a finger that moves the page. @param {() => void} act @returns {(event: MouseEvent) => void} */
  const meant = (act) => (event) => {
    if (root.dataset.state === 'over' && (onCard || !event.detail)) act();
  };

  root.addEventListener('keydown', onKey);
  root.addEventListener('keyup', onKeyUp);
  root.addEventListener('pointerdown', () => (onCard = root.dataset.state === 'over'), true);
  stage.addEventListener('pointerdown', onPress);
  stage.addEventListener('click', meant(start));
  // A long press is a high jump, not a menu.
  stage.addEventListener('contextmenu', (event) => root.dataset.state === 'riding' && event.preventDefault());
  for (const end of ['pointerup', 'pointercancel']) window.addEventListener(end, () => release(run));
  root.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && !root.contains(event.relatedTarget)) pause(false);
  });
  // A click elsewhere on the page takes the keys from it too, and leaves the focus on nothing.
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.target instanceof Node && !root.contains(event.target)) pause(false);
  });
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  window.addEventListener('blur', () => pause());
  new IntersectionObserver(
    (entries) => {
      share = entries.at(-1)?.intersectionRatio ?? 1;
      look();
    },
    { threshold: [0, IN_VIEW, 1] },
  ).observe(stage);
  let wide = stage.clientWidth;
  new ResizeObserver(() => {
    if (root.dataset.state === 'idle' || root.dataset.state === 'loading') return;
    scene.fit();
    scene.draw(run, 0, 0, performance.now() / 1000, night);
    if (stage.clientWidth === wide) return;
    wide = stage.clientWidth;
    // A phone turned shows another part of the page, to somebody whose hands are busy: it rests, and is there to go on with.
    if (!inView) return;
    pause();
    bring('instant');
  }).observe(stage);

  part('again').addEventListener('click', meant(start));
  part('resume').addEventListener('click', resume);
  part('pause').addEventListener('click', () => pause());
  part('dare').addEventListener('click', meant(dareFriend));
  const speaker = part('sound');
  const showSound = () => speaker.setAttribute('aria-pressed', String(sound.isOn()));
  speaker.addEventListener('click', () => {
    sound.set(!sound.isOn());
    showSound();
    if (root.dataset.state === 'riding') stage.focus({ preventScroll: true });
  });
  showSound();

  return { start };
}
