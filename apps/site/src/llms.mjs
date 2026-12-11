/**
 * What `/llms.txt` says: the site's index for a model, laid out as llmstxt.org describes.
 *
 * Someone asks an assistant how to set Nouride up, and it answers from whatever it remembers of an older release.
 * This hands it the pages by name with a line on each, and the few rules that keep its answer right for the install
 * in front of it. Built from the sidebar and each page's own description, so a page added there is listed here and
 * nothing is written twice.
 *
 * Plain `.mjs` and no file access of its own: `astro.config.mjs` loads it outside Vite and passes `describe`.
 */

import { HOME_APK_URL, HOME_MAC_URL, INSTALL_COMMAND, MAC_INSTALL_COMMAND, SITE_URL } from './consts.mjs';

/** The line under the title: what the rest of the file is about. */
const SUMMARY =
  'Nouride is one program you run on your own machine. It hosts several AI agents, each with its own name, persona and memory, and connects them to Telegram, Discord, WhatsApp and a web dashboard.';

/** For an assistant helping a person with their install: what keeps its answer true of that install. */
const GUIDANCE = [
  'If you are helping someone install or run Nouride:',
  '',
  '- These pages describe the latest release, and an install can be older. `nouride status` says its version, `nouride help` and `nouride <command> --help` list that install\'s own commands, and `nouride config explain <path>` its settings. Confirm a command or a setting there before you give it.',
  `- Install on Linux with \`${INSTALL_COMMAND}\`, on a Mac with \`${MAC_INSTALL_COMMAND}\`. Docker, a homelab box and a phone are under Deployment.`,
  `- For someone who would rather not use a terminal, Nouride Home is an app that installs and runs Nouride: on a Mac ${HOME_MAC_URL}, on an Android phone ${HOME_APK_URL}. Its guide is under Deployment.`,
  '- When something does not work, run `nouride doctor` first: it names what is wrong and what to do. After a change to the configuration, `nouride config check` says whether it would start, with the file and the field.',
  '- A key or a token is never typed into a chat or onto a command line. `nouride secret set <name> --stdin` reads it, and the dashboard has a field for it.',
  '- Each page below is plain Markdown, the whole page with every tab of it. The same page for a person is that address without `.md`, ending in `/`.',
  '- Every page is also in Indonesian: put `/id/` in place of `/en/` in its address.',
].join('\n');

/** A page as plain Markdown (`pages/[...slug].md.ts`): what a model reads, with nothing of the site around it. */
const address = (slug) => `${SITE_URL}/en/${slug}.md`;

/**
 * The plugin's options for this site.
 *
 * @param {Array<{ label: string, items: Array<{ label: string, slug: string }> }>} sidebar
 * @param {(slug: string) => string} describe a page's own description, from its front matter
 */
export function llmsOptions(sidebar, describe) {
  const groups = sidebar.map((group) =>
    [`## ${group.label}`, '', ...group.items.map((item) => `- [${item.label}](${address(item.slug)}): ${describe(item.slug)}`)].join('\n'),
  );
  return {
    projectName: 'Nouride',
    description: SUMMARY,
    details: [GUIDANCE, ...groups].join('\n\n'),
    // A section's file is where a reader goes for what a page did not give it, so it keeps the notes and the folded
    // parts the plugin takes out of a compact file by default.
    minify: { note: false, tip: false, details: false },
    // The link beside each heading, whose text for a screen reader ("Section titled …") came out as a line of its own.
    customSelectors: { all: ['.sl-anchor-link'] },
    // One file per sidebar group, for a reader that wants a whole subject and not the whole site.
    customSets: sidebar.map((group) => ({
      label: group.label,
      description: `every page under ${group.label}, as one text file`,
      paths: [`en/docs/${group.items[0].slug.split('/')[1]}/**`],
    })),
  };
}
