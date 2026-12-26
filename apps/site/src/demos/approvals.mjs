// @ts-check
/**
 * The Approvals page's demo: something you ask for, the command it takes, and what each answer to the agent's question
 * leads to.
 *
 * What asks at which level, the question, its buttons and the line that takes its place are the product's. The page is
 * static and cannot ask the engine, so they stand here once more, and the test has the engine write each of them and
 * compares. What you and the agent say around it is ours (`i18n/demos/approvals.mjs`).
 *
 * @typedef {'careful' | 'balanced' | 'trusted'} Level
 * @typedef {'tests' | 'nginx' | 'push' | 'disk'} Task
 * @typedef {'once' | 'always' | 'deny' | 'late'} Answer
 * @typedef {{ task: Task, level: Level, answer: Answer | null, granted: boolean }} State  `granted`: Always was said, to the one command that takes it.
 * @typedef {Answer | 'asks' | 'granted' | 'level' | 'looks'} Why  How it stands, and why.
 * @typedef {{ tool: 'exec' | 'nouride', command: string, asksAt: readonly Level[], grantable: boolean, admin?: boolean, reason: string }} Asked  `tool`: what the agent runs it with, its shell or Nouride's own command line. `admin`: only an admin may answer.
 * @typedef {typeof import('../i18n/demos/approvals.mjs').en & { you: string }} Words
 */

import { openDemo } from './frame.mjs';
import { message, mine, plain, rich } from './markup.mjs';

/** Who asks, and who answers: the names the manual's own examples have. */
export const [AGENT, PERSON, REQUEST] = ['nouva', 'Mira', 'apr_1a2b3c'];

/** @type {Readonly<Record<Task, Asked>>} */
export const TASKS = {
  tests: { tool: 'exec', command: 'npm test', asksAt: ['careful'], grantable: true, reason: 'first time this agent has run this command' },
  nginx: { tool: 'nouride', command: 'nouride pkg install nginx', asksAt: ['careful', 'balanced'], grantable: false, admin: true, reason: "changes this machine's installed packages, as root, through nouride-pkg" },
  push: { tool: 'exec', command: 'git push --force origin main', asksAt: ['careful'], grantable: false, reason: '`git` force-pushes, which overwrites history for everyone who has it' },
  disk: { tool: 'exec', command: 'df -h', asksAt: [], grantable: false, reason: '' },
};

/** It opens on the one question that has all three buttons. @type {State} */
export const START = { task: 'tests', level: 'careful', answer: null, granted: false };

/** @param {State} state @returns {Why} */
export function whyOf({ task, level, answer, granted }) {
  const { asksAt, grantable } = TASKS[task];
  if (answer) return answer;
  if (asksAt.length === 0) return 'looks';
  if (!asksAt.includes(level)) return 'level';
  return grantable && granted ? 'granted' : 'asks';
}

/** Whether the command ran. @param {Why} why */
export const ran = (why) => why !== 'asks' && why !== 'deny' && why !== 'late';

/** The question as a chat app gets it. @param {Asked} asked */
export const promptText = ({ tool, command, grantable, admin, reason }) =>
  [
    `⏸ **${AGENT}** is waiting on you before running **${tool}**.`,
    '',
    '```',
    command,
    '```',
    // The reason is no text of the agent's to mark up: a mark in it is shown as itself.
    `Why I am asking: ${reason.replace(/[`*_]/g, '\\$&')}.`,
    ...(admin ? ['Only an admin can answer this one.'] : []),
    '',
    grantable
      ? 'Tap a button below (**Always** stops asking for this exact command), or answer with `/approve` · `/approve always` · `/deny`'
      : 'Tap a button below, or answer with `/approve` · `/deny`\nThis one always asks: it cannot be granted permanently.',
    '`/approve all` answers everything waiting',
    `id: \`${REQUEST}\``,
  ].join('\n');

/** The buttons under it. @param {Asked} asked @returns {import('./markup.mjs').Press[]} */
export const buttonsFor = ({ grantable }) => [{ press: 'once', label: 'Approve', tone: 'yes' }, ...(grantable ? [{ press: 'always', label: 'Always' }] : []), { press: 'deny', label: 'Deny', tone: 'no' }];

/** The line that takes the question's place, its buttons gone. @param {Asked} asked @param {Answer} answer */
export function settledText({ tool, command }, answer) {
  const said = {
    once: `✅ Approved by ${PERSON}: **${AGENT}** may run **${tool}**`,
    always: `✅ Approved for good by ${PERSON}: **${AGENT}** may run **${tool}**, and is not asked again for it`,
    deny: `🚫 Denied by ${PERSON}: **${AGENT}** will not run **${tool}**`,
    late: `⌛ Nobody answered in time: **${AGENT}** did not run **${tool}**`,
  };
  return `${said[answer]}\n\`${command}\``;
}

/** The chat as it stands. @param {State} state @param {Words} words */
export function chatMarkup(state, words) {
  const asked = TASKS[state.task];
  const said = words.tasks[state.task];
  const why = whyOf(state);
  return [
    mine(words, said.ask),
    ...(state.answer ? [message(AGENT, settledText(asked, state.answer))] : why === 'asks' ? [message(AGENT, promptText(asked), buttonsFor(asked))] : []),
    ...(why === 'asks' ? [] : [message(AGENT, ran(why) ? said.ran : said.not)]),
  ].join('');
}

/** What came of it, and why. @param {State} state @param {Words} words */
export const whySaid = (state, words) => words.why[whyOf(state)].replace('{level}', state.level).replace('{command}', TASKS[state.task].command);

/** The demo on its page. @param {HTMLElement} root */
export function openApprovals(root) {
  const demo = /** @type {ReturnType<typeof openDemo<Words>>} */ (openDemo(root));
  const { words, part } = demo;
  let state = START;
  const [late, again, revoke] = [part('late'), part('again'), part('revoke')];

  /** @param {Partial<State>} next */
  const go = (next) => {
    state = { ...state, ...next };
    const why = whyOf(state);
    demo.show('level-says', rich(words.levels[state.level]));
    demo.show('chat', chatMarkup(state, words));
    demo.show('why', rich(whySaid(state, words)));
    late.hidden = why !== 'asks';
    again.hidden = state.answer === null;
    revoke.hidden = why !== 'granted';
    demo.say(plain([state.answer ? settledText(TASKS[state.task], state.answer) : '', whySaid(state, words)].filter(Boolean).join('. ')));
  };
  // What was pressed is gone after the press, so the focus goes on to what can be pressed next.
  const onward = () => {
    const next = /** @type {(HTMLElement | null)[]} */ ([again, revoke, root.querySelector('[data-press]'), part('chat')]);
    next.find((one) => one && !one.hidden)?.focus({ preventScroll: true });
  };

  root.addEventListener('change', (event) => {
    const { name, value } = /** @type {HTMLInputElement} */ (event.target);
    go({ [name.replace('demo-', '')]: value, answer: null });
  });
  root.addEventListener('click', (event) => {
    const pressed = event.target instanceof Element ? event.target.closest('button') : null;
    if (!pressed) return;
    const answer = /** @type {Answer | undefined} */ (pressed === late ? 'late' : pressed.dataset.press);
    if (answer) go({ answer, granted: state.granted || answer === 'always' });
    else go({ answer: null, granted: state.granted && pressed !== revoke });
    onward();
    if (answer) demo.done();
  });
}
