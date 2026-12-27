// @ts-check
/**
 * A finished run to show somebody: what its picture says, in which sizes, and which ways this browser has to hand it
 * over. Nothing is drawn here (`picture.mjs`), and nothing is sent.
 *
 * @typedef {import('./view.mjs').Box} Box
 *
 * @typedef {object} Size  One picture, in pixels from its upper left corner.
 * @property {string} id
 * @property {string} ratio
 * @property {number} width
 * @property {number} height
 * @property {{ from: number, to: number }} read  Whatever is to be read stands between these: an app may lie over the rest.
 * @property {{ x: number, y: number }} light  The sun or the moon.
 * @property {number} name     The foot of the game's name, and `letters` how large that is.
 * @property {number} letters
 * @property {{ from: number, to: number }} score  The room for the score and its marks.
 * @property {number} largest  How large a figure of the score is at the most.
 * @property {Box} box         Where the run is seen: its foot is the ground.
 * @property {number} dare     The foot of the dare, on the ground.
 * @property {number} address  The middle of the address under it.
 * @property {Box} [sticker]   Room for a link sticker: nothing to read in it.
 *
 * @typedef {object} Says
 * @property {string} name
 * @property {string} score
 * @property {string[]} marks  What was special about it.
 * @property {string} dare
 */

/** What stands on a picture for whoever sees it somewhere else. */
export const ADDRESS = 'nouride.com/play';

/** The first is the one that is offered first. @type {readonly Size[]} */
export const SIZES = [
  {
    id: 'story', ratio: '9:16', width: 1080, height: 1920,
    // Over a Story there is who posted it, and under it what one answers.
    read: { from: 250, to: 1580 }, light: { x: 905, y: 150 },
    name: 312, letters: 80, score: { from: 348, to: 742 }, largest: 390,
    box: { x: 0, y: 756, w: 1080, h: 450 }, dare: 1338, address: 1404,
    sticker: { x: 240, y: 1448, w: 600, h: 132 },
  },
  {
    id: 'post', ratio: '4:5', width: 1080, height: 1350,
    read: { from: 60, to: 1290 }, light: { x: 955, y: 118 },
    name: 130, letters: 74, score: { from: 166, to: 530 }, largest: 350,
    box: { x: 0, y: 546, w: 1080, h: 484 }, dare: 1160, address: 1228,
  },
  {
    id: 'square', ratio: '1:1', width: 1080, height: 1080,
    read: { from: 50, to: 1030 }, light: { x: 965, y: 104 },
    name: 106, letters: 62, score: { from: 136, to: 422 }, largest: 250,
    box: { x: 0, y: 436, w: 1080, h: 382 }, dare: 924, address: 984,
  },
];

/**
 * @param {object} run
 * @param {string} run.name
 * @param {number} run.score
 * @param {boolean} run.record  Better than any before it in this browser.
 * @param {string} run.feat     What was brought to an end in it, in the game's words, or nothing.
 * @param {{ record: string, beat: string }} words
 * @returns {Says}
 */
export const saysOf = ({ name, score, record, feat }, words) => ({ name, score: String(score), marks: [...(record ? [words.record] : []), ...(feat ? [feat] : [])], dare: words.beat });

/** What a picture is kept as: as good as anybody sees, and light enough for a chat. */
export const KIND = { type: 'image/jpeg', quality: 0.92 };
/** What it is called where it is saved. @param {string} game @param {number} score @param {Size} size */
export const nameOf = (game, score, { id }) => `${game}-${score}-${id}.jpg`;

/**
 * What the device's own sheet is given, or nothing where it has none that takes a picture.
 *
 * The picture alone: an app that takes pictures only may not be offered for a picture with words. On Android every app
 * that takes the picture is, and one that has no use for the words leaves them; so there they go along, with the link,
 * and are what stands beside the picture in a chat.
 *
 * @param {Pick<Partial<Navigator>, 'share' | 'canShare'> & { userAgentData?: { platform?: string } }} browser
 * @param {File} file
 * @param {string} text
 * @returns {ShareData | null}
 */
export function handOver(browser, file, text) {
  if (typeof browser.share !== 'function' || !browser.canShare?.({ files: [file] })) return null;
  return browser.userAgentData?.platform === 'Android' ? { files: [file], text } : { files: [file] };
}
