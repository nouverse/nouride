// @ts-check
/**
 * What a game is to the page that shows it, said once: nothing here runs.
 *
 * A game has two halves, and the page meets each at its own time. Its `front.mjs` is read while the site is built: what
 * stands on the page before anybody plays, and what the stage has to know of the game to be drawn. Its `game.mjs` is
 * fetched when Play is pressed, and is what is played.
 *
 * A game never touches the page. It is told what the player does (`act`, `point`), it says how things stand (`tally`,
 * `state`, `ending`), and the stage (`components/games/stage.mjs`) writes that on the page.
 *
 * @typedef {'en' | 'id'} Locale
 *
 * @typedef {object} Words  A game's own words, in one language. What every game says is the page's (`i18n/games.mjs`).
 * @property {{ title: string, description: string }} meta  Of its page.
 * @property {{ mouse: string, finger: string }} how        Under Play: how it is played.
 * @property {string} stage     What the stage is called to a screen reader, with its keys.
 * @property {string} resume    The way on from a pause.
 * @property {string} [loading]  While it is fetched, where a line of its own goes with it better than the page's.
 * @property {Record<string, string>} counts  Of the numbers beside the score, by the name `tally` gives them.
 * @property {Record<string, string>} [lasts]  Of what the player has for a while only, by the name `lasting` gives it.
 * @property {Record<string, string>} acts    Of the buttons on the stage, by the name `act` takes.
 * @property {Record<string, string>} [answers]  Of the two answers in a game that asks, by the name `act` takes.
 * @property {Record<string, string>} lines   What a run came to, by the name an ending gives: `{n}` are its numbers.
 * @property {Record<string, string>} why     What ended a run, by the name an ending gives.
 * @property {string} dare      What a score says to a friend, before the link: `{n}` is the score.
 *
 * @typedef {{ src: string, width: number, height: number }} Picture  As the build gives an imported picture.
 *
 * @typedef {object} Front
 * @property {Record<Locale, Words>} words
 * @property {string} poster                       Its first picture, as SVG in the page (`shared/poster.mjs`).
 * @property {{ wide: number, tall: number, longest: number }} view  How much of its world the smallest stage shows, in its own units, and how much the widest.
 * @property {{ picture: Picture, at: string, over: string, under?: boolean }} waits  The cat on the poster: its place in CSS, where the game will draw it, in the stage's unit (`--u`); and how much of the stage's foot stays the cat's where it waits under what is said, so that nothing covers its ears. It does so on a narrow stage, and with `under` on any.
 * @property {string} [before]                     What of that picture stands before the cat.
 * @property {Record<string, Picture>} pictures    Fetched with the game.
 * @property {ReadonlyArray<{ name: string, icon: string }>} counts  Beside the score.
 * @property {ReadonlyArray<{ name: string, icon: string }>} [lasts]  What the player can have for a while only, one of them at a time: its mark stands beside what is counted, in a ring that gets shorter.
 * @property {ReadonlyArray<{ name: string, icon: string, count: string, key: string }>} acts  Buttons on the stage, for a thumb: each with a number of the tally on it, and the key that does the same.
 * @property {readonly [Answer, Answer]} [answers]  Of a game that asks on a card (`Game.asked`): the one it is pulled to the left for, and the one to the right. Each is a button under the card too.
 * @property {boolean} [steers]  A mouse steers the player: it is held on the stage during a run (`shared/mouse.mjs`), and no arrow is drawn.
 *
 * @typedef {{ name: string, icon: string, key: string }} Answer  With the key that gives it.
 *
 * @typedef {'riding' | 'ending' | 'still'} State  Under way; over, with something still to be seen; over, and nothing moves any more.
 *
 * @typedef {object} Ending
 * @property {string} why      What ended it: a name in the words' `why`.
 * @property {string} line     What it came to: a name in the words' `lines`.
 * @property {Record<string, number>} numbers  For that line.
 * @property {boolean} won     Played to its end, and not cut short.
 * @property {number} [far]    How much was done of what its line speaks of, in percent, in a game that has an end.
 * @property {{ said: string, sent: string }} [came]  What came of the last mistake, in a game that tells: to the player under what ended the run, and in the player's own words before the dare.
 *
 * @typedef {{ name: string, left: number, ends: boolean }} Lasting  One of the front's `lasts`: how much of it is left, from 1 to 0, and whether it is about to end.
 *
 * @typedef {object} Asked  What is on the card of a game that asks. The card lies on the page and over the canvas (`components/games/Card.astro`): its words are as sharp as the page's, and are read out.
 * @property {boolean} tells  It tells what came of an answer, and asks nothing.
 * @property {string} who     Who asks, or what was answered.
 * @property {string} what
 * @property {string} small   The line under it.
 * @property {string} nth     Which one it is, of how many.
 * @property {string} heard   For a reader who does not see it: how the last answer was, and all of what is there now.
 * @property {number} left    How much of the time for an answer is left, from 1 to 0, and
 * @property {boolean} ends   whether it is about to end.
 * @property {number} x       How far it is pulled, in pixels,
 * @property {number} turn    how far it is turned, in degrees,
 * @property {number} seen    how much of it is seen, from 0 to 1,
 * @property {number} leans   and how near it is to an answer: -1 is the left one, 1 the right one.
 * @property {boolean} held   Somebody has hold of it.
 *
 * @typedef {'down' | 'move' | 'up'} Touch
 * @typedef {{ id: number, x: number, y: number, mouse: boolean, taken?: boolean }} Spot  A pointer on the stage, in pixels from its corner. `taken`: it did not come up, the browser took it away for itself, and where that was says nothing.
 *
 * @typedef {object} Given  What a game is given to live on.
 * @property {HTMLCanvasElement} canvas
 * @property {Record<string, ImageBitmap>} pictures  Those of its front, by their names there.
 * @property {boolean} calm    The reader asked for less motion.
 * @property {import('./speaker.mjs').Speaker} speaker
 * @property {Locale} locale   The reader's language, for a game that has more to say than its front.
 *
 * @typedef {object} Game
 * @property {number} long     One of its steps, in seconds.
 * @property {Readonly<Record<string, string>>} keys  What a key does (`act`), by its place on the keyboard; and `Mouse`, what its button does in a game it steers.
 * @property {(dark: boolean) => void} begin          A new run, on a light page or on a dark one.
 * @property {() => void} step
 * @property {(seconds: number, now: number, owed: number) => void} frame  Draws it, and is heard: seconds since the last frame, the time, and what is left of a step.
 * @property {() => void} fit      The canvas has another size.
 * @property {(now: number) => void} draw  As it stands: nothing goes on, and nothing is heard.
 * @property {() => boolean} blur  Draws less sharply, where this device does not keep up. Says whether there was anything to give.
 * @property {(name: string, on: boolean) => void} act
 * @property {(what: Touch, spot: Spot) => void} point
 * @property {() => void} letGo    Nothing is held any more: the game rests.
 * @property {() => State} state
 * @property {() => Record<string, number>} tally  `score`, and what its front counts beside it.
 * @property {() => Lasting | undefined} [lasting]  What the player has now that does not last, if anything.
 * @property {() => Asked} [asked]  What is on its card now, in a game that asks.
 * @property {(card: { left: number, top: number, width: number }) => void} [behind]  Where the card is that covers some of the canvas now, in pixels from its corner: the one it asks on, or the one after a run.
 * @property {() => Ending} ending
 * @property {(canvas: HTMLCanvasElement, size: import('./view.mjs').Size) => Promise<number>} picture  The run that ended, as a still picture on a canvas of its own. Says how dark it is there, from 0 by day to 1 at night.
 */

export {};
