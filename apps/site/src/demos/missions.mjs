// @ts-check
/**
 * The Missions page's demo: one mission through one night, to be dragged through.
 *
 * Each moment has two sides: what the chat was sent by then, and how the mission stands on the dashboard. The words on
 * both are the product's, and the test has the engine's cards and the dashboard's board write them for a mission in
 * that state and compares. What is said of a moment is ours (`i18n/demos/missions.mjs`), and so is what a real mission
 * has in its person's language too: what it is about, what it asks, and what its agent says at the end.
 *
 * @typedef {'asked' | 'draft' | 'started' | 'working' | 'asks' | 'restart' | 'answered' | 'failed' | 'reviewed' | 'done'} Name
 * @typedef {{ name: Name, at: string, sign: string, column: string, badge: string, done: number }} Moment  `done`: how many of its steps.
 * @typedef {{ text: string, buttons?: import('./markup.mjs').Press[] }} Message
 * @typedef {typeof import('../i18n/demos/missions.mjs').en & { you: string }} Words
 */

import { AGENT, PERSON } from './approvals.mjs';
import { openDemo } from './frame.mjs';
import { message, mine, plain, rich, safe } from './markup.mjs';

export const [ID, TITLE] = ['msn_3f2a91', 'Move the blog to the new site'];
export const STEPS = ['List every old address', 'Move the posts', 'Move their pictures', 'Read every post on the new site', 'Redirect the old addresses'];
export const CHECKS = ['bun test', 'bun run count-posts 48', 'bun run old-addresses'];
/** Its result, by which of the two posts kept the address. In English, as a mission hands it back. */
export const SUMMARY = ['newer', 'older'].map((kept) => `All 48 posts are on the new site with their pictures, and every old address leads to its post. The ${kept} of the two posts at /about kept that address.`);
export const COLUMNS = ['Backlog', 'Working', 'Needs you', 'Finished'];

/** The night. @type {readonly Moment[]} */
export const MOMENTS = [
  { name: 'asked', at: '21:40', sign: '💬', column: '', badge: '', done: 0 },
  { name: 'draft', at: '21:43', sign: '📝', column: 'Backlog', badge: 'Draft', done: 0 },
  { name: 'started', at: '21:45', sign: '▶', column: 'Working', badge: 'Working', done: 0 },
  { name: 'working', at: '23:15', sign: '▶', column: 'Working', badge: 'Working', done: 2 },
  { name: 'asks', at: '00:20', sign: '❓', column: 'Needs you', badge: 'Needs you · a question', done: 3 },
  { name: 'restart', at: '02:30', sign: '❓', column: 'Needs you', badge: 'Needs you · a question', done: 4 },
  { name: 'answered', at: '06:30', sign: '▶', column: 'Working', badge: 'Working', done: 4 },
  { name: 'failed', at: '06:50', sign: '▶', column: 'Working', badge: 'Working', done: 5 },
  { name: 'reviewed', at: '07:05', sign: '☑', column: 'Working', badge: 'Checking', done: 5 },
  { name: 'done', at: '07:15', sign: '✓', column: 'Finished', badge: 'Done', done: 5 },
];
/** @param {Name} name */
export const indexOf = (name) => MOMENTS.findIndex((moment) => moment.name === name);

/** A card as a chat app gets it, any mark in its state with a backslash before it. @param {string} sign @param {string} state @param {string[]} words */
const card = (sign, state, ...words) => [`${sign} **${TITLE}**\n${state}`, ...words].join('\n\n');

/** The line that says how far it is, written from its checklist. @param {number} done */
const progress = (done) => `… ${TITLE} (${ID}): ${done} of ${STEPS.length} steps done (last: ${STEPS[done - 1]})`;

/** What the agent's side of the chat has by then. @param {number} at @param {number} picked  Which answer was tapped. @param {Words} words @returns {Message[]} */
export function chatAt(at, picked, words) {
  /** @param {Name} name @param {string} text @param {import('./markup.mjs').Press[]} [buttons] @returns {Message[]} */
  const since = (name, text, buttons) => (at < indexOf(name) ? [] : [{ text, ...(buttons ? { buttons } : {}) }]);
  const open = { press: 'open', label: 'Open page' };
  const done = MOMENTS[at]?.done ?? 0;
  // One line, which goes on being the same message for as long as the daemon knows which one that was: until its restart.
  const before = Math.min(done, MOMENTS[indexOf('restart')]?.done ?? 0);
  const lettered = words.options.map((text, i) => ({ letter: 'AB'[i], text }));
  const asks = card('❓', 'Asks you, and works on meanwhile', `${words.question}\n\n${lettered.map(({ letter, text }) => `${letter}) ${text}`).join('\n')}`, 'Tap an answer, or reply to this in your own words.');
  return [
    ...(at < indexOf('started')
      ? since('draft', card('📝', 'Draft, not started', words.gist), [{ press: 'start', label: 'Start it' }, { press: 'drop', label: 'Drop it' }, open])
      : since('started', card('▶', `Started by ${PERSON}`), [open])),
    ...since('started', card('▶', 'Started', 'Works on its own model: no stronger model is set.'), [open]),
    ...since('working', progress(before)),
    ...(at < indexOf('answered')
      ? since('asks', asks, [...lettered.map(({ letter, text }, i) => ({ press: `pick-${i}`, label: `${letter}: ${text}` })), open])
      : since('answered', card('❓', `Answered by ${PERSON}: ${words.options[picked]}`, words.question), [open])),
    ...since('failed', progress(done)),
    ...since('done', card('✓', 'Done \\(checks passed, reviewed\\)', SUMMARY[picked] ?? ''), [open]),
    ...since('done', words.own[picked] ?? ''),
  ];
}

/** @param {number} at @param {number} picked @param {Words} words */
export const chatMarkup = (at, picked, words) => mine(words, words.ask) + chatAt(at, picked, words).map(({ text, buttons }) => message(AGENT, text, buttons)).join('');

/** The one line the board has on it then: a word and what follows it. @param {Moment} moment @param {Words} words @returns {[string, string] | null} */
export function lineOf({ name, done }, words) {
  switch (name) {
    case 'draft':
      return ['Done when', `${CHECKS.length} checks pass, then a reviewer signs it off`];
    case 'started':
      return ['Now', 'writing its checklist'];
    case 'asks':
    case 'restart':
      return ['Asks', plain(words.question)];
    case 'reviewed':
      return ['Now', 'running its checks'];
    case 'failed':
      return ['Now', 'between steps'];
    case 'asked':
    case 'done':
      return null;
    default:
      return ['Now', STEPS[done] ?? ''];
  }
}

/** How each check stands: nothing runs until it says it is done. @param {Name} name @returns {('' | 'yes' | 'no')[]} */
export function checksAt(name) {
  if (name === 'failed') return ['yes', 'yes', 'no'];
  return name === 'reviewed' || name === 'done' ? ['yes', 'yes', 'yes'] : ['', '', ''];
}

/** A list with how each line stands, said to a screen reader too. @param {readonly { state: string, text: string }[]} lines @param {Words} words */
const listed = (lines, words) =>
  `<ul class="demo-list">${lines.map(({ state, text }) => `<li data-state="${state}">${state ? `<span class="sr-only">${safe(words.states[/** @type {keyof Words['states']} */ (state)])}: </span>` : ''}${rich(text)}</li>`).join('')}</ul>`;

/** Its place on the board and its page, as they stand then. @param {number} at @param {Words} words */
export function pageMarkup(at, words) {
  const moment = MOMENTS[at];
  if (!moment?.column) return `<p class="demo-quiet">${safe(words.none)}</p>`;
  const { name, column, badge, done } = moment;
  const line = lineOf(moment, words);
  const active = name === 'started' || column === 'Finished' ? -1 : done;
  const steps = name === 'draft' || name === 'started' ? [] : STEPS.map((text, i) => ({ state: i < done ? 'yes' : i === active ? 'now' : '', text }));
  const checks = [...checksAt(name).map((state, i) => ({ state, text: `\`${CHECKS[i]}\`` })), { state: name === 'done' ? 'yes' : name === 'reviewed' ? 'now' : '', text: words.reviewer }];
  return [
    `<ul class="demo-columns">${COLUMNS.map((one) => `<li${one === column ? ' aria-current="true"' : ''}>${one}</li>`).join('')}</ul>`,
    `<p class="demo-mission"><b>${TITLE}</b><span class="demo-badge" data-tone="${column}">${badge}</span></p>`,
    line ? `<p class="demo-line"><b>${line[0]}</b> ${safe(line[1])}</p>` : '',
    steps.length ? listed(steps, words) : '',
    `<p class="demo-name">${safe(words.checks)}</p>${listed(checks, words)}`,
    name === 'draft' ? '<button type="button" class="demo-button" data-tone="main" data-press="start">Start it</button>' : '',
  ].join('');
}

/** A moment in one line, for the slider to say. @param {number} at @param {Words} words */
export const saidAt = (at, words) => {
  const { at: clock, badge, name } = MOMENTS[at] ?? /** @type {Moment} */ (MOMENTS[0]);
  return `${clock}${badge ? `, ${badge}` : ''}. ${plain(words.moments[name])}`;
};

/** The demo on its page. @param {HTMLElement} root */
export function openMissions(root) {
  const demo = /** @type {ReturnType<typeof openDemo<Words>>} */ (openDemo(root));
  const { words, part } = demo;
  const [time, chat, page, back, on] = [/** @type {HTMLInputElement} */ (part('time')), part('chat'), part('page'), part('back'), part('on')];
  const last = MOMENTS.length - 1;
  let picked = 0;

  /** @param {number} to @param {boolean} [told]  Whether the slider has said it itself. */
  const go = (to, told = false) => {
    const at = Math.min(last, Math.max(0, to));
    const moment = /** @type {Moment} */ (MOMENTS[at]);
    time.value = String(at);
    time.setAttribute('aria-valuetext', saidAt(at, words));
    root.style.setProperty('--at', String(at / last));
    part('knob').textContent = moment.sign;
    part('clock').textContent = moment.at;
    demo.show('tells', rich(words.moments[moment.name]));
    demo.show('chat', chatMarkup(at, picked, words));
    demo.show('page', pageMarkup(at, words));
    chat.scrollTop = chat.scrollHeight;
    back.setAttribute('aria-disabled', String(at === 0));
    on.setAttribute('aria-disabled', String(at === last));
    if (!told) demo.say(saidAt(at, words));
    if (at === last) demo.done();
  };

  time.addEventListener('input', () => go(Number(time.value), true));
  root.addEventListener('click', (event) => {
    const pressed = event.target instanceof Element ? event.target.closest('button') : null;
    const press = pressed?.dataset.press;
    if (pressed === back || pressed === on) return go(Number(time.value) + (pressed === on ? 1 : -1));
    if (!press) return;
    if (press === 'open') return page.focus();
    if (press === 'start') go(indexOf('started'));
    // Dropped, nothing of the draft is left: the evening is where it was before there was one.
    else if (press === 'drop') go(indexOf('asked'));
    else {
      picked = Number(press.replace('pick-', ''));
      go(indexOf('answered'));
    }
    // What was pressed is gone after the press: the focus goes on to what moves the night on.
    on.focus({ preventScroll: true });
  });
  // A browser that goes back to the page keeps where the slider was.
  go(Number(time.value), true);
}
