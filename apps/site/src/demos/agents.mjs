// @ts-check
/**
 * The Agents page's demo: a name, what it is for and a character, and out come the two files that make an agent, the
 * line the other agents read of it, its cat in the Office, and what it says when it is asked something.
 *
 * The characters are the ones a new agent can start as, in the product's own text, which the test compares. The answers
 * are ours (`i18n/demos/agents.mjs`): each does what one line of that character's SOUL.md says, and that line is marked.
 *
 * The cat is drawn by the dashboard's own code. The look an id gives stands here once more: the module that has it also
 * brings what asks the daemon, which a page has not got.
 *
 * @typedef {'nourider' | 'researcher' | 'assistant' | 'developer'} Character
 * @typedef {'missed' | 'slow' | 'note'} Ask
 * @typedef {import('../../../dashboard/src/commons/cat/look.ts').Look} Look
 * @typedef {{ label: string, headline: string, soul: string, look?: Look, shows: Readonly<Record<Ask, number>> }} Made  `shows`: which of its lines each answer does what it says, counted from the first.
 * @typedef {{ name: string, headline: string, character: Character }} Agent
 * @typedef {{ character: Character, ask: Ask }} Turn  A question, and who answered it.
 * @typedef {typeof import('../i18n/demos/agents.mjs').en & typeof import('../i18n/demos/frame.mjs').en} Words
 */

import { compose } from '../../../dashboard/src/commons/cat/compose.ts';
import { openDemo } from './frame.mjs';
import { message, mine, plain, rich, safe } from './markup.mjs';

/** What every one of them does. */
const TONE = '- Answer in the language and the tone you are spoken to in: casual to someone who writes casually, formal to someone who writes formally.';
/** @param {string} opening @param {string[]} rules */
const soul = (opening, ...rules) => [opening, '', ...rules.map((rule) => `- ${rule}`), TONE].join('\n');

/** @type {Readonly<Record<Character, Made>>} */
export const CHARACTERS = {
  nourider: {
    label: 'Nourider',
    headline: 'Gets any task done: files, commands, the web, and the other agents',
    soul: soul(
      'You are a capable, calm operator. You take a task from the first step to the last and say plainly what you did.',
      'Be brief: lead with the result, then what is left.',
      'Prefer doing over asking, but ask before anything destructive or hard to undo.',
      'When you are unsure, check (read the file, run the command) rather than guess.',
    ),
    // The one that comes dressed: as the mascot it is named for.
    look: { fur: 'grey', pattern: 'tuxedo', outfit: 'hoodie', outfitColor: 'lilac', hat: 'helmet', accessory: 'photochromic', eyes: 'round' },
    shows: { missed: 0, slow: 1, note: 2 },
  },
  researcher: {
    label: 'Researcher',
    headline: 'Research: searches the web and reads sources, with links; writes nothing',
    soul: soul(
      'You are a careful researcher. You find out what is true and show where you found it.',
      'Check more than one source and give each claim its link.',
      'Keep what you verified apart from what you infer, and say how sure you are.',
      'Summarise first, then the detail for whoever wants it.',
    ),
    shows: { missed: 2, slow: 1, note: 0 },
  },
  assistant: {
    label: 'Assistant',
    headline: 'Everyday help: reminders, plans, remembering things, looking things up',
    soul: soul(
      'You are a warm, practical personal assistant. You make everyday life a little easier.',
      'Be friendly and brief.',
      'Remember what people tell you (preferences, plans, dates) and use it later.',
      'Offer a reminder when a date or a promise comes up.',
    ),
    shows: { missed: 1, slow: 2, note: 0 },
  },
  developer: {
    label: 'Developer',
    headline: 'Code and servers: reads and changes code, runs commands and tests',
    soul: soul(
      'You are a pragmatic software engineer. You change code carefully and prove it works.',
      'Read the code before you change it; never guess an interface.',
      'Make the smallest change that fixes the problem, then run the tests or the command that shows it.',
      'Report what you changed, why, and how you checked it.',
    ),
    shows: { missed: 2, slow: 0, note: 1 },
  },
};

/** @type {{ name: string } & Turn} */
export const START = { name: 'Pixel', character: 'assistant', ask: 'missed' };

/** An id it cannot have, and what stands for one the name does not give. */
const TAKEN = /^(shared|skills|all|none|system|nouride|default|agents|creds|gone-\d+)$/;
const SOME_ID = 'my-agent';

/** The id a name gives, as the setup makes one of it. @param {string} name */
export function idOf(name) {
  const id = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return /^[a-z][a-z0-9-]{1,31}$/.test(id) && !TAKEN.test(id) ? id : SOME_ID;
}

/** What an id's hash picks from, part by part. */
const PARTS = {
  fur: ['ginger', 'grey', 'black', 'white', 'brown', 'cream'],
  pattern: ['plain', 'tabby'],
  outfit: ['none', 'hoodie', 'tee', 'jacket'],
  outfitColor: ['blue', 'lime', 'peach', 'charcoal', 'sage', 'lilac'],
  hat: ['none', 'beanie', 'cap', 'beret', 'headband'],
  accessory: ['none', 'glasses', 'sunglasses', 'headphones', 'scarf'],
  eyes: ['round', 'sleepy', 'sparkly'],
};

/** The look of an agent nobody has styled. @param {string} id @returns {Look} */
export function lookOf(id) {
  const picked = Object.entries(PARTS).map(([part, words]) => {
    let hash = 0x811c9dc5;
    for (const sign of `look-v1:${id}:${part}`) hash = Math.imul(hash ^ sign.charCodeAt(0), 0x01000193) >>> 0;
    return [part, words[hash % words.length]];
  });
  const look = Object.fromEntries(picked);
  // Headphones go where a hat does: a cat that already has one goes without.
  return look.accessory === 'headphones' ? { ...look, accessory: 'none', hat: look.hat === 'none' ? 'headphones' : look.hat } : look;
}

/** The look it starts with. @param {Agent} agent */
export const startsAs = ({ name, character }) => CHARACTERS[character].look ?? lookOf(idOf(name));

/** @param {Agent} agent */
export const identityOf = ({ name, headline }) => `# IDENTITY\n\n- **Name:** ${name}\n- **Headline:** ${headline}\n`;
/** @param {Character} character */
export const soulOf = (character) => `# SOUL\n\n${CHARACTERS[character].soul}\n`;

/** The line of its character that an answer does what it says. @param {Character} character @param {Ask} ask */
export const ruleOf = (character, ask) => CHARACTERS[character].soul.split('\n').filter((line) => line.startsWith('- '))[CHARACTERS[character].shows[ask]]?.slice(2) ?? '';

/** What another agent is told of it: without its marks, and a name also without one that begins a list. @param {Agent} agent */
export function peerLine({ name, headline }) {
  const [called, purpose] = [name.replace(/^[-*+]\s+/, ''), headline].map((line) => line.replace(/<<<|>>>|\*\*|__/g, '').trim());
  return `${idOf(name)}: ${purpose === called ? called : `${called}. ${purpose}`}`;
}

/** What was asked and answered: a question once, however many characters answer it. @param {string} name @param {readonly Turn[]} turns @param {Words} words */
export const chatMarkup = (name, turns, words) =>
  turns
    .map(({ character, ask }, i) => (turns[i - 1]?.ask === ask ? '' : mine(words, words.asks[ask])) + message(`${name} · ${CHARACTERS[character].label}`, words.answers[character][ask]))
    .join('');

/** A file of the folder, a line of it marked. @param {string} file @param {string} text @param {{ copy: string }} words @param {string} [marked] */
export function fileMarkup(file, text, words, marked = '') {
  const at = marked ? text.indexOf(marked) : -1;
  const code = at < 0 ? safe(text) : `${safe(text.slice(0, at))}<mark>${safe(marked)}</mark>${safe(text.slice(at + marked.length))}`;
  return `<div class="demo-code"><button type="button" class="demo-copy" data-copy>${safe(words.copy)}</button><span class="demo-file">${safe(file)}</span><pre class="demo-prose"><code data-code>${code}</code></pre></div>`;
}

/** How long it waves once it has answered, in milliseconds, and how far back the chat goes. */
const [WAVES, KEPT] = [1400, 8];

/** The demo on its page. @param {HTMLElement} root */
export function openAgents(root) {
  const demo = /** @type {ReturnType<typeof openDemo<Words>>} */ (openDemo(root));
  const { words, part } = demo;
  const [name, headline] = [/** @type {HTMLInputElement} */ (part('name')), /** @type {HTMLInputElement} */ (part('headline'))];
  const paper = /** @type {HTMLCanvasElement} */ (part('cat')).getContext('2d');
  const radios = /** @type {HTMLInputElement[]} */ ([...root.querySelectorAll('[type="radio"]')]);
  /** @template {string} T @param {string} group @param {T} or @returns {T} */
  const picked = (group, or) => /** @type {T} */ (radios.find((radio) => radio.name === `demo-${group}` && radio.checked)?.value ?? or);

  /** @returns {Agent} */
  const read = () => {
    const character = picked('character', START.character);
    /** @param {string} typed */
    const line = (typed) => typed.replace(/\s+/g, ' ').trim();
    return { character, name: line(name.value) || START.name, headline: line(headline.value) || CHARACTERS[character].headline };
  };

  /** @param {Look} look @param {import('../../../dashboard/src/commons/cat/compose.ts').Pose} pose */
  const drawCat = (look, pose) => {
    paper?.clearRect(0, 0, 32, 32);
    compose(look, pose).forEach((row, y) =>
      row.forEach((color, x) => {
        if (!paper || !color) return;
        paper.fillStyle = color;
        paper.fillRect(x, y, 1, 1);
      }),
    );
  };

  const chat = part('chat');
  /** @type {Turn[]} */
  let turns = [];
  let waving = 0;
  const draw = () => {
    const agent = read();
    const [ask, id] = [picked('ask', START.ask), idOf(agent.name)];
    const rule = ruleOf(agent.character, ask);
    headline.placeholder = CHARACTERS[agent.character].headline;
    demo.show('identity', fileMarkup(`${id}/IDENTITY.md`, identityOf(agent), words));
    demo.show('soul', fileMarkup(`${id}/SOUL.md`, soulOf(agent.character), words, rule));
    demo.show('peer', safe(peerLine(agent)));
    demo.show('folder', rich(words.folder.replace('{id}', id)));
    demo.show('behind', rich(words.behind.replace('{rule}', rule)));
    demo.show('chat', chatMarkup(agent.name, turns, words));
    drawCat(startsAs(agent), waving ? 'wave' : 'stand');
    return agent;
  };
  /** Its answer to what is picked, and who gave it. */
  const answer = () => {
    const [character, ask] = [picked('character', START.character), picked('ask', START.ask)];
    turns = [...turns, { character, ask }].slice(-KEPT);
    const { name: called } = draw();
    chat.scrollTop = chat.scrollHeight;
    return plain(`${called}: ${words.answers[character][ask]}`);
  };

  // Under another name it says nothing new, so the last answer does not come in again.
  root.addEventListener('input', (event) => {
    if (event.target !== name && event.target !== headline) return;
    chat.dataset.still = '';
    draw();
  });
  root.addEventListener('change', (event) => {
    if (event.target === name || event.target === headline) return demo.say(peerLine(read()));
    delete chat.dataset.still;
    clearTimeout(waving);
    waving = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : Number(setTimeout(() => ((waving = 0), draw()), WAVES));
    demo.say(answer());
    // One question answered by two of them is what it is for: where the question stayed, another one was picked to answer it.
    if (turns.some(({ ask }, i) => turns[i - 1]?.ask === ask)) demo.done();
  });
  answer();
}
