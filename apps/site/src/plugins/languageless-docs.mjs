import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * An address with no language is the English page itself, as the root is the English landing: `/docs/manual/dashboard`
 * answers with `/en/docs/manual/dashboard`'s page, not with a way to it. The page names `/en/...` as its own (canonical),
 * so the two are one page to a search engine. Copied once the build has written the English pages, as Astro has no
 * route that renders Starlight's page under a second address.
 *
 * `pages` maps each address with no language to the English one it shows.
 */
export function copyLanguageless(dist, pages) {
  for (const [bare, english] of Object.entries(pages)) {
    const from = join(dist, english, 'index.html');
    if (!existsSync(from)) throw new Error(`${bare}: the English page ${english} was not built.`);
    const to = join(dist, bare, 'index.html');
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
}

export function languagelessDocs(pages) {
  return {
    name: 'languageless-docs',
    hooks: {
      'astro:build:done': ({ dir }) => copyLanguageless(fileURLToPath(dir), pages),
    },
  };
}
