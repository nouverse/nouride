// @ts-check
/**
 * What fills the sheet a finished run is shared from (`ShareSheet.astro`): its picture, in the size somebody picks, and
 * the link that dares a friend. It is fetched when Share is pressed, and not before (`stage.mjs`).
 *
 * The picture is drawn on the player's own device, by the game itself, and goes nowhere but where the player sends it.
 * It is a file before anybody can press Share on it: a phone opens its own sheet in answer to a press only, and has
 * forgotten the press by the time a picture is made.
 *
 * @typedef {import('../../games/shared/share.mjs').Size} Size
 * @typedef {import('./stage.mjs').Words} Words
 * @typedef {{ score: number, record: boolean, feat: string, sent: string, link: string }} Finished  A run that is over. `feat`: what was brought to an end in it, or nothing. `sent`: what came of its last mistake, where the game tells. `link`: what dares somebody to beat it.
 */

import { drawWords, facesReady } from '../../games/shared/picture.mjs';
import { KIND, SIZES, handOver, nameOf, saysOf } from '../../games/shared/share.mjs';
import { counted } from './counted.mjs';

/** For so long a button says that it did what it is for. */
const SAID = 2500;

/**
 * @param {HTMLElement} root  The game on its page.
 * @param {import('../../games/shared/game.mjs').Game['picture']} draw
 * @param {Words} words
 */
export function createSheet(root, draw, words) {
  /** @template {HTMLElement} [T=HTMLElement] @param {string} name @returns {T} */
  const part = (name) => /** @type {T} */ (root.querySelector(`[data-${name}]`));
  /** @type {HTMLDialogElement} */
  const sheet = part('sheet');
  /** @type {HTMLImageElement} */
  const picture = part('picture');
  /** @type {HTMLButtonElement} */
  const send = part('send');
  /** @type {HTMLAnchorElement} */
  const save = part('save');

  /** @type {Finished | undefined} */
  let run;
  /** The pictures of that run, by their size. @type {Map<string, Promise<{ file: File, src: string }>>} */
  let made = new Map();
  /** What this device's own sheet is given. @type {ShareData | null} */
  let given = null;
  /** The size that was asked for last. */
  let asked = {};

  /** Whether the device has a sheet that takes a picture. Without one, saving it comes first. @param {boolean} can */
  const offer = (can) => {
    send.hidden = !can;
    save.classList.toggle('quiet', can);
  };
  offer(Boolean(handOver(navigator, new File([''], 'a.jpg', { type: KIND.type }), '')));

  /** @param {Size} size @param {Finished} of */
  const make = async (size, { score, record, feat }) => {
    await facesReady();
    const canvas = document.createElement('canvas');
    const dark = await draw(canvas, size);
    const says = saysOf({ name: words.name, score, record, feat }, words);
    drawWords(/** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')), size, says, dark);
    /** @type {Blob} */
    const blob = await new Promise((ok, no) => canvas.toBlob((is) => (is ? ok(is) : no(new Error('no picture'))), KIND.type, KIND.quality));
    // A phone has little room for canvases, and counts them until they are small.
    canvas.width = canvas.height = 0;
    const file = new File([blob], nameOf(root.dataset.game ?? '', score, size), { type: KIND.type });
    return { file, src: URL.createObjectURL(file) };
  };

  const show = async () => {
    const mine = (asked = {});
    const of = run;
    const size = SIZES.find(({ id }) => id === /** @type {HTMLInputElement | null} */ (sheet.querySelector('input:checked'))?.value) ?? SIZES[0];
    if (!of || !size) return;
    sheet.dataset.state = 'drawing';
    send.disabled = true;
    save.removeAttribute('href');
    const one = made.get(size.id) ?? make(size, of);
    made.set(size.id, one);
    try {
      const { file, src } = await one;
      if (mine !== asked) return;
      const says = saysOf({ name: words.name, ...of }, words);
      Object.assign(picture, { src, width: size.width, height: size.height, alt: [says.name, says.score, ...says.marks, says.dare].join(' · '), hidden: false });
      Object.assign(save, { href: src, download: file.name });
      given = handOver(navigator, file, [of.sent, words.dareText.replace('{n}', String(of.score)), of.link].filter(Boolean).join(' '));
      send.disabled = !given;
      sheet.dataset.state = 'ready';
    } catch {
      made.delete(size.id);
      if (mine !== asked) return;
      part('link').hidden = false;
      sheet.dataset.state = 'failed';
    }
  };

  /** It went out, as far as the page can know. @param {'sent' | 'saved' | 'link'} how */
  const went = (how) => counted('game-share', { game: root.dataset.game ?? '', how, score: run?.score ?? 0 });
  const copied = () => {
    say(words.sheet.copied);
    went('link');
  };
  /** Said on the button, and read out. @param {string} text */
  const say = (text) => {
    part('copy-says').textContent = text;
    part('told').textContent = text;
    setTimeout(() => (part('copy-says').textContent = words.sheet.copy), SAID);
  };
  sheet.addEventListener('change', show);
  send.addEventListener('click', async ({ detail }) => {
    // The second press of two is meant for the first: the device's sheet is on its way.
    if (!given || detail > 1) return;
    try {
      await navigator.share(given);
      went('sent');
    } catch (error) {
      // Closed again without sending is no fault, and neither is a press while the device's sheet is still open.
      if (error instanceof DOMException && ['AbortError', 'InvalidStateError'].includes(error.name)) return;
      offer(false);
      part('refused').hidden = false;
      save.focus();
    }
  });
  save.addEventListener('click', () => save.hasAttribute('href') && went('saved'));
  part('copy-link').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(run?.link ?? '');
      copied();
    } catch {
      // A page that did not come over https may not write there. The link is shown and selected, and copied the old way.
      part('link').hidden = false;
      getSelection()?.selectAllChildren(part('link'));
      if (/** @type {{ execCommand: (name: string) => boolean }} */ (/** @type {unknown} */ (document)).execCommand('copy')) copied();
    }
  });
  /** A press beside the sheet closes it: one that began there too, and not one that began on it. */
  let beside = false;
  sheet.addEventListener('pointerdown', ({ target }) => (beside = target === sheet));
  sheet.addEventListener('click', ({ target }) => beside && target === sheet && sheet.close());

  /** @param {Finished} finished */
  return (finished) => {
    if (finished !== run) {
      for (const one of made.values()) one.then(({ src }) => URL.revokeObjectURL(src), () => {});
      made = new Map();
      run = finished;
      picture.hidden = true;
      part('link').hidden = true;
      part('refused').hidden = true;
      part('hint').textContent = words.sheet.hint.replace('{n}', String(finished.score));
    }
    return show();
  };
}
