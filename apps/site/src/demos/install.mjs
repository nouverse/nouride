// @ts-check
/**
 * The Install page's picker: which machine, and the commands for it.
 *
 * Nothing here is a command typed a second time. The installer's are the site's constants, and the rest (what to check
 * on a Raspberry Pi, the package Alpine lacks, the compose file, the tunnel) is read out of the page the picker stands
 * on, so page and picker cannot come to say two things. What to run where nothing starts Nouride is read out of the
 * installer, which says it at its end. A page or an installer that lost one of them stops the build.
 *
 * @typedef {'linux' | 'pi' | 'mac' | 'docker' | 'alpine'} Machine
 * @typedef {'network' | 'packages'} Switch
 * @typedef {{ network: boolean, packages: boolean, port: number }} Options
 * @typedef {{ check: string, library: string, compose: string, start: string, tunnel: string, byHand: string }} Own  What the page itself says to run, and `byHand` the installer.
 * @typedef {{ say: 'check' | 'library' | 'run' | 'runMac' | 'runRoot' | 'byHand' | 'file' | 'start' | 'open' | 'openNetwork' | 'tunnel' | 'mind', code?: string, file?: string }} Step
 * @typedef {typeof import('../i18n/demos/install.mjs').en & typeof import('../i18n/demos/frame.mjs').en} Words
 */

import { DASHBOARD_URL, DEFAULT_PORT, INSTALL_COMMAND, MAC_INSTALL_COMMAND, TOKENS } from '../consts.mjs';
import { openDemo } from './frame.mjs';
import { codeBlock, rich } from './markup.mjs';

/**
 * Each machine with the tab of the page that is about it, by the tab's name, and the switches that mean something there.
 * System packages go through a service of systemd's, which neither a Mac nor Alpine has.
 *
 * @type {Readonly<Record<Machine, { tab: string, switches: readonly Switch[] }>>}
 */
export const MACHINES = {
  linux: { tab: 'Linux', switches: ['network', 'packages'] },
  pi: { tab: 'Linux', switches: ['network', 'packages'] },
  mac: { tab: 'macOS', switches: ['network'] },
  docker: { tab: 'Docker', switches: ['network'] },
  alpine: { tab: 'Linux', switches: ['network'] },
};

/** @type {Options} */
export const PLAIN = { network: false, packages: false, port: DEFAULT_PORT };

/** What the page and the installer say to run, out of their own text. @param {string} body  The page as written. @param {string} installer  `scripts/install.sh`. @returns {Own} */
export function ownCommands(body, installer) {
  const text = body.replace(/@@([A-Z0-9_]+)@@/g, (whole, name) => /** @type {Record<string, string>} */ (TOKENS)[name] ?? whole);
  /** @param {string} what @param {RegExp} pattern */
  const find = (what, pattern) => {
    const found = pattern.exec(text)?.[1];
    if (!found) throw new Error(`The install page no longer says ${what}: the picker has nothing to show for it.`);
    return found.trimEnd();
  };
  const [, indent = '', yaml = ''] = /^( *)```yaml\n([\s\S]*?)\n *```/m.exec(text) ?? [];
  const [, byHand = ''] = /^ *say " +(su .+ start')"$/m.exec(installer) ?? [];
  if (!byHand) throw new Error('The installer no longer says how to start Nouride by hand: the picker has nothing to show for Alpine.');
  const compose = yaml.split('\n').map((line) => line.slice(indent.length)).join('\n');
  if (!compose.includes(portLine(PLAIN))) throw new Error('The install page has no compose file with the port on loopback: the picker has nothing to show for Docker.');
  return {
    check: find('how to see whether a system is 64-bit', /^ *(uname -m)\b/m),
    library: find('which package Alpine needs', /^ *(apk add .+)$/m),
    start: find('how to start the container', /^ *(docker compose up .+)$/m),
    tunnel: find('how to make a tunnel', /`(ssh -L [^`]+)`/),
    // With what the installer goes by unless it is told otherwise.
    byHand: byHand.replace(/\$(\w+)/g, (whole, name) => new RegExp(`^${name}="([^"]*)"$`, 'm').exec(installer)?.[1] ?? whole),
    compose,
  };
}

/** Where the compose file publishes the port. @param {Options} options */
const portLine = ({ network, port }) => `"${network ? '' : '127.0.0.1:'}${port}:${DEFAULT_PORT}"`;

/** The installer with what was switched on. @param {Machine} machine @param {Options} options */
export function installCommand(machine, options) {
  const flags = [
    ...(options.network ? ['--host 0.0.0.0'] : []),
    ...(options.port === DEFAULT_PORT ? [] : [`--port ${options.port}`]),
    ...(options.packages && MACHINES[machine].switches.includes('packages') ? ['--allow-packages'] : []),
  ];
  // On a Mac it is run as oneself. On Alpine one is root, and there is no `sudo`.
  return [machine === 'mac' || machine === 'alpine' ? MAC_INSTALL_COMMAND : INSTALL_COMMAND, ...(flags.length ? ['-s --', ...flags] : [])].join(' ');
}

/** A port somebody may use, or the usual one. @param {string} typed */
export function portOf(typed) {
  const port = Number(typed);
  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : DEFAULT_PORT;
}

/** Everything to do on a machine, in order. @param {Machine} machine @param {Options} options @param {Own} own @returns {Step[]} */
export function stepsFor(machine, options, own) {
  const { network, port } = options;
  const address = DASHBOARD_URL.replace(`:${DEFAULT_PORT}`, `:${port}`);
  /** @type {Step[]} */
  const install =
    machine === 'docker'
      ? [{ say: 'file', file: 'docker-compose.yml', code: own.compose.replace(portLine(PLAIN), portLine(options)) }, { say: 'start', code: own.start }]
      : [{ say: machine === 'mac' ? 'runMac' : machine === 'alpine' ? 'runRoot' : 'run', code: installCommand(machine, options) }];
  return [
    ...(machine === 'pi' ? [/** @type {Step} */ ({ say: 'check', code: own.check })] : []),
    // The installer's own line begins with `curl`, which a bare Alpine lacks as well.
    ...(machine === 'alpine' ? [/** @type {Step} */ ({ say: 'library', code: `${own.library} curl` })] : []),
    ...install,
    ...(machine === 'alpine' ? [/** @type {Step} */ ({ say: 'byHand', code: own.byHand })] : []),
    ...(network
      ? [/** @type {Step} */ ({ say: 'openNetwork', code: address.replace('127.0.0.1', '<address>') }), /** @type {Step} */ ({ say: 'mind' })]
      : [
          /** @type {Step} */ ({ say: 'open', code: address }),
          // A Mac is the machine one sits at. The others mostly are not.
          ...(machine === 'mac' ? [] : [/** @type {Step} */ ({ say: 'tunnel', code: own.tunnel.replaceAll(String(DEFAULT_PORT), String(port)) })]),
        ]),
  ];
}

/** The steps as the page shows them. @param {readonly Step[]} steps @param {Words} words */
export const stepsMarkup = (steps, words) =>
  steps
    .map(({ say, code, file }) => `<li data-say="${say}"><p>${rich(words.steps[say])}</p>${code ? codeBlock(code.replace('<address>', words.address), words, file) : ''}</li>`)
    .join('');

/** The picker on its page. @param {HTMLElement} root */
export function openInstall(root) {
  const demo = /** @type {ReturnType<typeof openDemo<Words>>} */ (openDemo(root, { copied: () => demo.done() }));
  const { words, part } = demo;
  /** @type {Own} */
  const own = JSON.parse(root.dataset.own ?? '{}');
  const radios = /** @type {HTMLInputElement[]} */ ([...root.querySelectorAll('[name="demo-machine"]')]);
  const switches = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('[data-switch]')]);
  const port = /** @type {HTMLInputElement} */ (part('port'));
  const machineNow = () => /** @type {Machine} */ (radios.find((radio) => radio.checked)?.value ?? 'linux');
  /** @param {string} name */
  const isOn = (name) => switches.some((label) => label.dataset.switch === name && label.querySelector('input')?.checked);

  const draw = () => {
    const machine = machineNow();
    const steps = stepsFor(machine, { network: isOn('network'), packages: isOn('packages'), port: portOf(port.value) }, own);
    for (const label of switches) label.hidden = !MACHINES[machine].switches.some((name) => name === label.dataset.switch);
    demo.show('steps', stepsMarkup(steps, words));
    return words.now.replace('{machine}', words.machines[machine]).replace('{n}', String(steps.length));
  };

  // The page's own tabs go along with the machine, so what is under the picker is about the same one.
  const tabs = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('starlight-tabs[data-sync-key="platform"] [role="tab"]')]);
  /** @param {HTMLElement | undefined} tab */
  const nameOf = (tab) => tab?.textContent?.trim();
  const openTab = () => tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
  root.addEventListener('change', (event) => {
    demo.say(draw());
    // The field has what the commands have, also after a port nobody can use was typed.
    port.value = String(portOf(port.value));
    const wanted = tabs.find((tab) => nameOf(tab) === MACHINES[machineNow()].tab);
    if (!wanted || wanted === openTab()) return;
    wanted.click();
    if (event.target instanceof HTMLElement) event.target.focus({ preventScroll: true });
  });
  port.addEventListener('input', draw);

  // And the other way round: a tab picked by hand, or kept from another visit, is the machine the picker shows.
  const follow = () => {
    const open = nameOf(openTab());
    const first = radios.find((radio) => MACHINES[/** @type {Machine} */ (radio.value)].tab === open);
    if (!first || MACHINES[machineNow()].tab === open) return;
    first.checked = true;
    draw();
  };
  const list = tabs[0]?.closest('[role="tablist"]');
  if (list) new MutationObserver(follow).observe(list, { subtree: true, attributeFilter: ['aria-selected'] });
  // A browser that goes back to the page fills in what was chosen before.
  draw();
  follow();
}
