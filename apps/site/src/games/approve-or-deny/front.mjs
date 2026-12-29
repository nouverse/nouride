// @ts-check
/** What stands on the page before a shift, and what the stage has to know of this game (`shared/game.mjs`). */

import asks from '@brand/mascot/approve-or-deny/asks.webp';
import glad from '@brand/mascot/approve-or-deny/glad.webp';
import sad from '@brand/mascot/approve-or-deny/sad.webp';
import waiting from '@brand/mascot/approve-or-deny/waiting.webp';
import { LONGEST, TALL, WIDE } from './office.mjs';
import { before, poster, waits } from './poster.mjs';
import * as words from './words.mjs';

/** @type {import('../shared/game.mjs').Front} */
export const front = {
  words,
  poster,
  view: { wide: WIDE, tall: TALL, longest: LONGEST },
  waits: { ...waits, picture: waiting },
  before,
  pictures: { asks, glad, sad },
  counts: [],
  acts: [],
  answers: [{ name: 'deny', icon: 'close', key: 'ArrowLeft' }, { name: 'approve', icon: 'check', key: 'ArrowRight' }],
};
