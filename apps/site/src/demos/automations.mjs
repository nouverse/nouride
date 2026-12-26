// @ts-check
/**
 * The Automations page's demo: what should happen and when, picked in plain words, and the `nouride cron add` line that
 * does it, with the days it runs on.
 *
 * It opens on the page's own example. The line is what the command takes: the test has a shell read it, the CLI send it
 * and the engine check it. When a schedule is due is the engine's sum, done here once more for the few that can be
 * picked, since a page has no engine to ask; the test holds the two together in zones that change their clocks.
 *
 * A day is a number here, counted from the first of January 1970, and what a clock on the wall says is written as if
 * the wall were in UTC. Only `instant` makes a moment of it.
 *
 * @typedef {'message' | 'mission' | 'text' | 'command'} Kind  What a run does, by the flag that says it.
 * @typedef {'daily' | 'weekdays' | 'weekly' | 'monthly' | 'interval' | 'once'} Rhythm
 * @typedef {'weekday' | 'day' | 'count' | 'date' | 'time'} Field
 * @typedef {{ does: Kind, said: string, when: Rhythm, time: string, weekday: number, day: number, count: number, unit: 'm' | 'h', date: string }} Plan  `said` is what was typed, nothing for the example.
 * @typedef {{ day: number, past: boolean, today: boolean, runs: boolean }} Square  One day of the calendar.
 * @typedef {typeof import('../i18n/demos/automations.mjs').en & typeof import('../i18n/demos/frame.mjs').en} Words
 */

import { openDemo } from './frame.mjs';
import { codeBlock, plain, rich, safe } from './markup.mjs';

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];

/** The page's own example, and the zone it is in. @type {Plan} */
export const START = { does: 'message', said: '', when: 'daily', time: '09:00', weekday: 1, day: 1, count: 15, unit: 'm', date: '' };
export const ZONE = 'Asia/Jakarta';

/** What a rhythm still has to be told. @type {Readonly<Record<Rhythm, readonly Field[]>>} */
export const NEEDS = { daily: ['time'], weekdays: ['time'], weekly: ['weekday', 'time'], monthly: ['day', 'time'], interval: ['count'], once: ['date', 'time'] };

/** The longest interval that still says something as a number of runs a month. */
export const MOST = { m: 999, h: 168 };

/** The flags that say when. @param {Plan} plan @param {string} zone */
export function scheduleFlags({ when, time, weekday, day, count, unit, date }, zone) {
  if (when === 'interval') return `--every ${count}${unit}`;
  if (when === 'once') return `--at "${date} ${time}" --tz ${zone}`;
  const [hour, minute] = time.split(':').map(Number);
  const days = { daily: '* * *', weekdays: '* * 1-5', weekly: `* * ${weekday}`, monthly: `${day} * *` }[when];
  return `--cron "${minute} ${hour} ${days}" --tz ${zone}`;
}

/** A text as one word of a shell: in double quotes, unless something in it means something there. @param {string} text */
const quoted = (text) => (/["$`\\!]/.test(text) ? `'${text.replaceAll("'", `'\\''`)}'` : `"${text}"`);

/** A short name out of what was typed: its first words. @param {string} text */
const nameOf = (text) => Array.from((text.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 4).join('-')).slice(0, 40).join('');

/** The whole command. @param {Plan} plan @param {string} zone @param {Words} words */
export function commandOf(plan, zone, words) {
  const { name, example } = words.does[plan.does];
  const said = plan.said.trim();
  // A text that begins with a dash could be a flag to the command. A space before it, which nobody sees, keeps it a text.
  const text = quoted(said.startsWith('-') ? ` ${said}` : said || example);
  return [`nouride cron add --name "${nameOf(said) || name}"`, scheduleFlags(plan, zone), '--agent nouva --gateway telegram:nouva --chat 123456789', `--${plan.does} ${text}`].join(' ');
}

/** What the wall clock says at a moment. @param {number} at @param {string} zone */
function wallAt(at, zone) {
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const said = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(said.year ?? 0, (said.month ?? 1) - 1, said.day, said.hour, said.minute);
}

/** The moment the wall clock says so. Asked twice, since what a zone is off by can change in between. @param {number} wall @param {string} zone */
function instant(wall, zone) {
  /** @param {number} at */
  const offBy = (at) => wallAt(at, zone) - Math.floor(at / MINUTE) * MINUTE;
  return wall - offBy(wall - offBy(wall));
}

/** The day it is. @param {number} at @param {string} zone */
export const dayAt = (at, zone) => Math.floor(wallAt(at, zone) / DAY);
/** @param {number} day */
const weekdayOf = (day) => new Date(day * DAY).getUTCDay();
/** A day as a date field has it. @param {number} day */
export const dateOf = (day) => new Date(day * DAY).toISOString().slice(0, 10);

/** Whether a rhythm that goes by the calendar has that day. @param {Plan} plan @param {number} day */
function has({ when, weekday, day: ofMonth, date }, day) {
  if (when === 'weekdays') return weekdayOf(day) % 6 !== 0;
  if (when === 'weekly') return weekdayOf(day) === weekday;
  if (when === 'monthly') return new Date(day * DAY).getUTCDate() === ofMonth;
  return when === 'daily' || dateOf(day) === date;
}

/** Its first run on a day that is still to come, or none. @param {Plan} plan @param {number} day @param {number} now @param {string} zone */
function runOn(plan, day, now, zone) {
  if (plan.when === 'interval') {
    const every = plan.count * (plan.unit === 'h' ? HOUR : MINUTE);
    const at = now + Math.max(1, Math.ceil((instant(day * DAY, zone) - now) / every)) * every;
    return at < instant((day + 1) * DAY, zone) ? at : null;
  }
  if (!has(plan, day)) return null;
  const [hour = 0, minute = 0] = plan.time.split(':').map(Number);
  const at = instant(day * DAY + hour * HOUR + minute * MINUTE, zone);
  return at > now ? at : null;
}

/** The next times it runs. @param {Plan} plan @param {number} now @param {string} zone */
export function nextRuns(plan, now, zone, most = 3) {
  if (plan.when === 'interval') return Array.from({ length: most }, (_, i) => now + (i + 1) * plan.count * (plan.unit === 'h' ? HOUR : MINUTE));
  const today = plan.when === 'once' ? Date.parse(plan.date) / DAY : dayAt(now, zone);
  /** @type {number[]} */
  const runs = [];
  // Three times a 31st are half a year apart at the most.
  for (let day = today; runs.length < most && day < today + (plan.when === 'once' ? 1 : 200); day++) {
    const at = runOn(plan, day, now, zone);
    if (at !== null) runs.push(at);
  }
  return runs;
}

/** Five weeks, from the Monday of this one. @param {Plan} plan @param {number} now @param {string} zone @returns {Square[]} */
export function squares(plan, now, zone) {
  const today = dayAt(now, zone);
  const monday = today - ((weekdayOf(today) + 6) % 7);
  return Array.from({ length: 35 }, (_, i) => ({ day: monday + i, past: monday + i < today, today: monday + i === today, runs: runOn(plan, monday + i, now, zone) !== null }));
}

/** How often in a month of thirty days. @param {Plan} plan */
export const runsAMonth = ({ when, count, unit }) => ({ daily: 30, weekdays: 22, weekly: 4, monthly: 1, once: 1, interval: Math.round((30 * DAY) / (count * (unit === 'h' ? HOUR : MINUTE))) })[when];

/** A day in words, with its year where one could take it for a nearer one. @param {number} day @param {number} today @param {Words} words */
function dayText(day, today, words) {
  const date = new Date(day * DAY);
  return words.near[day - today] ?? `${words.days[weekdayOf(day)]} ${date.getUTCDate()} ${words.months[date.getUTCMonth()]}${day - today > 300 ? ` ${date.getUTCFullYear()}` : ''}`;
}

/** A run in words, on a line of its own. @param {number} at @param {number} now @param {string} zone @param {Words} words */
export function runText(at, now, zone, words) {
  const day = dayText(dayAt(at, zone), dayAt(now, zone), words);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${new Date(wallAt(at, zone)).toISOString().slice(11, 16)}`;
}

/** The schedule in words. @param {Plan} plan @param {number} today @param {Words} words */
export function said({ when, time, weekday, day, count, unit, date }, today, words) {
  const units = words.units[unit];
  return words.said[when]
    .replace('{time}', time)
    .replace('{weekday}', words.days[weekday] ?? '')
    .replace('{day}', String(day))
    .replace('{date}', date && dayText(Date.parse(date) / DAY, today, words))
    .replace('{count} {unit}', count === 1 ? units.one : `${count} ${units.many}`);
}

/** How often that is, and what is worth knowing about it. @param {Plan} plan @param {Words} words @param {string} locale */
export function countSaid(plan, words, locale) {
  const { counts } = words;
  if (plan.when === 'once') return counts.once;
  if (plan.when === 'monthly') return [counts.one, ...(plan.day > 28 ? [counts.short.replace('{day}', String(plan.day))] : [])].join(' ');
  const many = counts.many.replace('{n}', runsAMonth(plan).toLocaleString(locale));
  return plan.when === 'interval' && (plan.does === 'message' || plan.does === 'mission') ? `${many} ${counts.often}` : many;
}

/** The calendar: the days it has yet to run on have a paw. Without one, it is drawn empty. @param {readonly Square[]} days @param {Words} words */
export function calendarMarkup(days, words) {
  let paws = 0;
  const names = [1, 2, 3, 4, 5, 6, 0].map((weekday) => `<b>${(words.days[weekday] ?? '').slice(0, 3)}</b>`).join('');
  const drawn = Array.from({ length: 35 }, (_, i) => {
    const square = days[i];
    if (!square) return '<span></span>';
    const date = new Date(square.day * DAY);
    const marks = [square.past ? ' data-past' : '', square.today ? ' data-today' : '', square.runs ? ` data-runs style="--n: ${paws++}"` : ''].join('');
    const label = date.getUTCDate() === 1 ? `1 ${(words.months[date.getUTCMonth()] ?? '').slice(0, 3)}` : date.getUTCDate();
    return `<span${marks}><i>${label}</i>${square.runs ? '<svg viewBox="0 0 24 24"><use href="#demo-paw" /></svg>' : ''}</span>`;
  });
  return names + drawn.join('');
}

/** The number somebody typed, or the nearest whole one there is a schedule for; with none typed, the one it opened on. @param {string} typed @param {number} most @param {number} or */
export function numberOf(typed, most, or) {
  const number = Math.round(Number(typed));
  return typed.trim() && !Number.isNaN(number) ? Math.min(most, Math.max(1, number)) : or;
}

/**
 * The demo on its page. What it goes by is the reader's own clock.
 *
 * @param {HTMLElement} root @param {{ now?: () => number, zone?: string }} [by]
 */
export function openAutomations(root, { now = Date.now, zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } = {}) {
  const demo = /** @type {ReturnType<typeof openDemo<Words>>} */ (openDemo(root, { copied: () => demo.done() }));
  const { words, part } = demo;
  /** @param {string} name */
  const field = (name) => /** @type {HTMLInputElement} */ (root.querySelector(`[name="demo-${name}"]`));
  /** @param {string} name */
  const picked = (name) => /** @type {HTMLInputElement[]} */ ([...root.querySelectorAll(`[name="demo-${name}"]`)]).find((radio) => radio.checked)?.value;
  const text = /** @type {HTMLTextAreaElement} */ (part('said'));
  const [time, weekday, day] = [field('time'), field('weekday'), field('day')];
  const [count, unit, date] = [field('count'), field('unit'), field('date')];

  const today = dayAt(now(), zone);
  date.min = dateOf(today);
  date.value ||= dateOf(today + 1);
  /** What was last whole in a field that can be half filled in. */
  const whole = { time: START.time, date: date.value };
  /** What was typed stays with the kind it was typed for. */
  const typed = { message: '', mission: '', text: '', command: '' };
  let does = /** @type {Kind} */ (picked('does'));

  /** @returns {Plan} */
  const read = () => {
    const by = unit.value === 'h' ? 'h' : 'm';
    const kind = /** @type {Kind} */ (picked('does'));
    if (kind !== does) {
      typed[does] = text.value;
      text.value = typed[kind];
      does = kind;
    }
    whole.time = time.value || whole.time;
    whole.date = date.value || whole.date;
    return {
      ...whole,
      does,
      said: text.value,
      when: /** @type {Rhythm} */ (picked('when')),
      weekday: Number(weekday.value),
      day: numberOf(day.value, 31, START.day),
      count: numberOf(count.value, MOST[by], START.count),
      unit: by,
    };
  };

  const draw = (plan = read()) => {
    const at = now();
    const { example, asks, says } = words.does[plan.does];
    for (const one of root.querySelectorAll('[data-field]')) /** @type {HTMLElement} */ (one).hidden = !NEEDS[plan.when].some((name) => name === one.getAttribute('data-field'));
    text.placeholder = example;
    demo.show('asks', safe(asks));
    demo.show('does-says', rich(says));

    const next = nextRuns(plan, at, zone).map((run) => runText(run, at, zone, words));
    const when = said(plan, dayAt(at, zone), words);
    demo.show('calendar', calendarMarkup(squares(plan, at, zone), words));
    demo.show('when', safe(when));
    demo.show('next', next.map((run) => `<li>${safe(run)}</li>`).join(''));
    demo.show('counts', rich(next.length ? countSaid(plan, words, document.documentElement.lang) : words.past));
    demo.show('zone', rich(words.zone.replace('{zone}', zone)));
    part('upcoming').hidden = part('result').hidden = next.length === 0;
    demo.show('command', codeBlock(commandOf(plan, zone, words), words));
    return next[0] ? `${when}. ${words.next}: ${next[0]}.` : plain(words.past);
  };

  root.addEventListener('change', () => {
    const plan = read();
    demo.say(draw(plan));
    // What stands in a field is what the command has, also after a number there is no schedule for was typed.
    [day.value, count.value] = [String(plan.day), String(plan.count)];
  });
  // And these two once they are left: while one is filled in, a part of it is empty.
  root.addEventListener('focusout', () => {
    time.value ||= whole.time;
    date.value ||= whole.date;
  });
  root.addEventListener('input', () => draw());
  draw();
}
