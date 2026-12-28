// @ts-check
/** What stands on the page before anybody flies, and what the stage has to know of this game (`shared/game.mjs`). */

import cat from '@brand/mascot/air-cat/cat.webp';
import mainframe from '@brand/mascot/air-cat/mainframe.webp';
import things from '@brand/mascot/air-cat/things.webp';
import waiting from '@brand/mascot/air-cat/waiting.webp';
import { poster, waits } from './poster.mjs';
import { LONGEST, TALL, WIDE } from './sky.mjs';
import * as words from './words.mjs';

/** @type {import('../shared/game.mjs').Front} */
export const front = {
  words,
  poster,
  view: { wide: WIDE, tall: TALL, longest: LONGEST },
  waits: { ...waits, picture: waiting },
  pictures: { cat, things, mainframe },
  counts: [{ name: 'hearts', icon: 'heart' }],
  lasts: [{ name: 'letter', icon: 'envelope' }, { name: 'pigeon', icon: 'bird' }, { name: 'stamp', icon: 'stamp' }],
  acts: [{ name: 'bomb', icon: 'bomb', count: 'bombs', key: 'Space' }],
  steers: true,
};
