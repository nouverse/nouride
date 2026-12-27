// @ts-check
/** What stands on the page before anybody rides, and what the stage has to know of this game (`shared/game.mjs`). */

import hello from '@brand/mascot/companion/hello.webp';
import ride from '@brand/mascot/companion/ride.webp';
import air from '@brand/mascot/special-delivery/air.webp';
import things from '@brand/mascot/special-delivery/things.webp';
import tumble from '@brand/mascot/special-delivery/tumble.webp';
import { poster, waits } from './poster.mjs';
import { LONGEST, TALL, WIDE } from './road.mjs';
import * as words from './words.mjs';

/** @type {import('../shared/game.mjs').Front} */
export const front = {
  words,
  poster,
  view: { wide: WIDE, tall: TALL, longest: LONGEST },
  waits: { ...waits, picture: hello },
  pictures: { ride, air, tumble, things },
  counts: [{ name: 'carried', icon: 'envelope' }],
  acts: [],
};
