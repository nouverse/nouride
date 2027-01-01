import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLlmsTxt from 'starlight-llms-txt';
import { unified } from '@astrojs/markdown-remark';
import { remarkConsts } from './src/plugins/remark-consts.mjs';
import { languagelessDocs } from './src/plugins/languageless-docs.mjs';
import { lostPages } from './src/plugins/lost-pages.mjs';
import { llmsOptions } from './src/llms.mjs';
import { GAMES } from './src/games/catalog.mjs';
import { markDemos } from './src/demos/places.mjs';
import * as demoWords from './src/i18n/demos/frame.mjs';
import { GITHUB_REPO, SITE_URL, UMAMI_SCRIPT_URL, UMAMI_WEBSITE_ID } from './src/consts.mjs';

/**
 * A social preview's address, with the picture's own hash in it: the site's own, and the games' for their pages.
 *
 * X, WhatsApp, Telegram and Facebook keep a link's preview by the image's address. A new og.png served at the same
 * `/og.png` went on showing the old picture wherever the link had been shared, so a changed picture is a new address.
 */
const previewAt = (file) => `${SITE_URL}/${file}?v=${createHash('sha256').update(readFileSync(new URL(`./public/${file}`, import.meta.url))).digest('hex').slice(0, 12)}`;
const OG_IMAGE = previewAt('og.png');
/** By a game's name, and the one of the list of them. */
const OG_GAMES = { list: previewAt('og-play.png'), ...Object.fromEntries(GAMES.map(({ id }) => [id, previewAt(`og-${id}.png`)])) };

/**
 * The brand assets, which live once in `packages/shared/assets` and are used by every surface.
 *
 * An alias rather than a `@nouride/shared` dependency: these are files, not modules, so Astro hashes
 * them into this site's own output and none of the package's code follows. The dashboard resolves
 * `@brand` the same way — see its `vite.config.ts` for why the dependency edge is not worth a logo.
 */
const brand = fileURLToPath(new URL('../../packages/shared/assets', import.meta.url));

/**
 * Nouride's three faces (Fredoka, Manrope, DM Mono), the woff2 files the dashboard serves from beside its stylesheet.
 *
 * Read from there rather than copied here: `custom.css` names them as `@fonts/<file>`, and the build hashes them into
 * this site's own output, so the site is served its fonts by itself (no font CDN, as the design rules ask) and the
 * repository keeps one copy of each, which a change of face cannot leave behind in one app.
 */
const fonts = fileURLToPath(new URL('../dashboard/src/styles/fonts', import.meta.url));

/**
 * One entry per page, in the order it is meant to be read.
 *
 * The order is the argument. Somebody arriving here has downloaded a binary and wants a working
 * assistant; the architecture is what they read afterwards, if at all. So the first two groups are
 * the install and the manual, and nothing in them assumes a checkout, a terminal beyond one command,
 * or that the reader knows what a persona pack is.
 */
const sidebar = [
  {
    label: 'Start Here',
    translations: { id: 'Mulai di Sini' },
    items: [
      { label: 'What is Nouride?', slug: 'docs/start/what-is-nouride', translations: { id: 'Apa itu Nouride?' } },
      { label: 'Install', slug: 'docs/start/install', translations: { id: 'Instalasi' } },
      { label: 'First run', slug: 'docs/start/first-run', translations: { id: 'Menyalakan Pertama Kali' } },
      { label: 'Connect a chat app', slug: 'docs/start/connect-chat', translations: { id: 'Menyambungkan Aplikasi Chat' } },
      { label: 'When it does not work', slug: 'docs/start/troubleshooting', translations: { id: 'Kalau Belum Jalan' } },
    ],
  },
  {
    label: 'Manual',
    translations: { id: 'Panduan Pemakaian' },
    items: [
      { label: 'Day to day', slug: 'docs/manual/overview', translations: { id: 'Pemakaian Sehari-hari' } },
      { label: 'The dashboard', slug: 'docs/manual/dashboard', translations: { id: 'Dashboard' } },
      { label: 'Talking to an agent', slug: 'docs/manual/chatting', translations: { id: 'Mengobrol dengan Agent' } },
      { label: 'Knowledge base', slug: 'docs/manual/knowledge', translations: { id: 'Knowledge Base' } },
      { label: 'Approvals & permissions', slug: 'docs/manual/approvals', translations: { id: 'Approval & Izin' } },
      { label: 'Skills & learning', slug: 'docs/manual/skills', translations: { id: 'Skill & Pembelajaran' } },
      { label: 'Folders an agent works in', slug: 'docs/manual/folders', translations: { id: 'Folder Kerja Agent' } },
      { label: 'Sign-ins your agents share', slug: 'docs/manual/sign-ins', translations: { id: 'Sign-in yang Dipakai Bareng' } },
      { label: 'Who may talk to it', slug: 'docs/manual/access', translations: { id: 'Siapa yang Boleh Bicara' } },
      { label: 'Automations', slug: 'docs/manual/schedule', translations: { id: 'Automations' } },
      { label: 'Missions', slug: 'docs/manual/missions', translations: { id: 'Misi' } },
      { label: 'External agents', slug: 'docs/manual/external-agents', translations: { id: 'Agent Eksternal' } },
      { label: 'Connected apps', slug: 'docs/manual/connected-apps', translations: { id: 'Aplikasi Terhubung' } },
      { label: 'Office', slug: 'docs/manual/office', translations: { id: 'Office' } },
      { label: 'Backup, upgrade, uninstall', slug: 'docs/manual/maintenance', translations: { id: 'Backup, Upgrade, Uninstall' } },
    ],
  },
  {
    label: 'Architecture',
    translations: { id: 'Arsitektur' },
    items: [
      { label: 'Overview & design', slug: 'docs/architecture/overview', translations: { id: 'Ikhtisar & Desain' } },
      { label: 'Agents & persona packs', slug: 'docs/architecture/agents', translations: { id: 'Agent & Persona Pack' } },
      { label: 'Tools, sandbox & policy', slug: 'docs/architecture/tools', translations: { id: 'Tool, Sandbox & Policy' } },
      { label: 'State & storage', slug: 'docs/architecture/storage', translations: { id: 'State & Penyimpanan' } },
      { label: 'Memory', slug: 'docs/architecture/memory', translations: { id: 'Memori' } },
      { label: 'Footprint & performance', slug: 'docs/architecture/performance', translations: { id: 'Konsumsi Sumber Daya' } },
    ],
  },
  {
    label: 'Gateways',
    translations: { id: 'Gateway' },
    items: [
      { label: 'Overview', slug: 'docs/gateways/overview', translations: { id: 'Ikhtisar' } },
      { label: 'Telegram', slug: 'docs/gateways/telegram' },
      { label: 'Discord', slug: 'docs/gateways/discord' },
      { label: 'WhatsApp', slug: 'docs/gateways/whatsapp' },
      { label: 'Terminal chat', slug: 'docs/gateways/cli-chat', translations: { id: 'Chat lewat Terminal' } },
    ],
  },
  {
    label: 'Models & providers',
    translations: { id: 'Model & Provider' },
    items: [
      { label: 'Provider profiles', slug: 'docs/providers/configuration', translations: { id: 'Profil Provider' } },
      { label: 'Nougate gateway', slug: 'docs/providers/nougate', translations: { id: 'Gateway Nougate' } },
    ],
  },
  {
    label: 'CLI',
    items: [
      { label: 'Command reference', slug: 'docs/cli/reference', translations: { id: 'Referensi Perintah' } },
      { label: 'doctor', slug: 'docs/cli/doctor' },
      { label: 'Cron & webhooks', slug: 'docs/cli/cron', translations: { id: 'Cron & Webhook' } },
    ],
  },
  {
    label: 'Deployment',
    translations: { id: 'Deployment' },
    items: [
      { label: 'Builds & downloads', slug: 'docs/deployment/binaries', translations: { id: 'Build & Unduhan' } },
      { label: 'Server & systemd', slug: 'docs/deployment/production', translations: { id: 'Server & Systemd' } },
      { label: 'System packages', slug: 'docs/deployment/system-packages', translations: { id: 'Paket sistem' } },
      { label: 'Docker & Compose', slug: 'docs/deployment/docker' },
      { label: 'Homelab & mini PCs', slug: 'docs/deployment/homelab', translations: { id: 'Homelab & Mini PC' } },
      { label: 'Nouride Home', slug: 'docs/deployment/nouride-home' },
      { label: 'An Android phone as a server', slug: 'docs/deployment/android-server', translations: { id: 'HP Android Jadi Server' } },
      { label: 'Nouride Pro', slug: 'docs/deployment/pro' },
      { label: 'Sign in with Nouverse', slug: 'docs/deployment/sign-in', translations: { id: 'Masuk dengan Nouverse' } },
      { label: 'Updating', slug: 'docs/deployment/updating', translations: { id: 'Memperbarui' } },
      { label: 'Move to another machine', slug: 'docs/deployment/move-to-another-machine', translations: { id: 'Pindah ke Mesin Lain' } },
      { label: 'Upgrading to 0.8', slug: 'docs/deployment/upgrading-to-0-8', translations: { id: 'Upgrade ke 0.8' } },
    ],
  },
  {
    label: 'Reference',
    translations: { id: 'Referensi' },
    items: [
      { label: 'Configuration', slug: 'docs/reference/config', translations: { id: 'Konfigurasi' } },
      { label: 'Environment variables', slug: 'docs/reference/environment', translations: { id: 'Environment Variable' } },
      { label: 'FAQ', slug: 'docs/reference/faq' },
      { label: 'License', slug: 'docs/reference/license', translations: { id: 'Lisensi' } },
    ],
  },
];

/**
 * `/docs/manual/dashboard` shows `/en/docs/manual/dashboard`, one entry per page, `/docs` the first page, and `/play` the
 * games, each under its name.
 *
 * Derived from the sidebar and from the games' own list so that none of them can disagree: a page added there gets its
 * languageless address for free, and one removed loses it.
 */
const languageless = {
  '/docs': '/en/docs/start/what-is-nouride',
  ...Object.fromEntries(['/play', ...GAMES.map(({ id }) => `/play/${id}`)].map((path) => [path, `/en${path}`])),
  ...Object.fromEntries(
    sidebar
      .flatMap((group) => group.items)
      .map((item) => [`/${item.slug}`, `/en/${item.slug}`]),
  ),
};

/**
 * A page's own description, read from its front matter, for the line `/llms.txt` gives it.
 *
 * A page the sidebar names and the folder does not hold stops the build here, by its name, not as a line that says
 * "undefined" to every model that reads the file.
 */
function describePage(slug) {
  for (const extension of ['md', 'mdx']) {
    const file = new URL(`./src/content/docs/en/${slug}.${extension}`, import.meta.url);
    if (!existsSync(file)) continue;
    const line = readFileSync(file, 'utf8').split('\n').find((text) => text.startsWith('description:'));
    if (!line) break;
    const value = line.slice('description:'.length).trim();
    return value.startsWith('"') ? JSON.parse(value) : value;
  }
  throw new Error(`llms.txt: the page ${slug} has no description to list it by.`);
}

export default defineConfig({
  site: SITE_URL,
  vite: {
    define: {
      'import.meta.env.OG_IMAGE': JSON.stringify(OG_IMAGE),
      'import.meta.env.OG_GAMES': JSON.stringify(OG_GAMES),
    },
    resolve: {
      alias: { '@brand': brand, '@fonts': fonts },
    },
  },
  markdown: {
    processor: unified({
      remarkPlugins: [remarkConsts],
    }),
  },
  /**
   * A page's own address starts with its language; one without a language is the English page itself (the root,
   * and `/docs/...` through `languagelessDocs` below), as `nouride.com/docs/...` is what anybody shortens a link to.
   *
   * Locale first (`/en/docs/...`) and not `/docs/en/...`: Starlight derives its routes as `/<locale>/<slug>`, so
   * this is the shape the integration produces rather than one fought for.
   */
  redirects: {
    '/cloud': 'https://app.nouverse.tech/pod/products/nouride',
  },
  integrations: [
    starlight({
      title: 'Nouride',
      favicon: '/favicon.png',
      social: [
        { icon: 'github', label: 'GitHub', href: `https://github.com/${GITHUB_REPO}` },
      ],
      head: [
        {
          tag: 'meta',
          attrs: {
            property: 'og:image',
            content: OG_IMAGE,
          },
        },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:secure_url',
            content: OG_IMAGE,
          },
        },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:width',
            content: '1200',
          },
        },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:height',
            content: '630',
          },
        },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:type',
            content: 'image/png',
          },
        },
        {
          tag: 'meta',
          attrs: {
            property: 'og:site_name',
            content: 'Nouride',
          },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'twitter:card',
            content: 'summary_large_image',
          },
        },
        {
          tag: 'meta',
          attrs: {
            name: 'twitter:image',
            content: OG_IMAGE,
          },
        },
        {
          tag: 'script',
          attrs: {
            defer: true,
            src: UMAMI_SCRIPT_URL,
            'data-website-id': UMAMI_WEBSITE_ID,
          },
        },
        {
          tag: 'script',
          attrs: {
            defer: true,
            src: '/analytics.js',
          },
        },
      ],
      defaultLocale: 'en',
      locales: {
        en: { label: 'English', lang: 'en' },
        id: { label: 'Bahasa Indonesia', lang: 'id' },
      },
      // The cat's head alone is the logo (the design rules, The mascot); the title beside it says the name.
      logo: {
        src: '@brand/mascot/standing/12-head.webp',
        alt: '',
      },
      customCss: ['./src/styles/custom.css'],
      components: {
        Footer: './src/components/DocsFooter.astro',
        Head: './src/components/DocsHead.astro',
        MarkdownContent: './src/components/DocsContent.astro',
        PageTitle: './src/components/DocsPageTitle.astro',
      },
      // Every page in both languages, so a reader who switches locale mid-way lands on the same
      // page rather than back at the index.
      sidebar: markDemos(sidebar, demoWords),
      plugins: [starlightLlmsTxt(llmsOptions(sidebar, describePage))],
      // The site has a page of its own for an address that leads nowhere (`src/pages/404.astro`), in both languages.
      disable404Route: true,
    }),
    languagelessDocs(languageless),
    lostPages(['id']),
  ],
});
