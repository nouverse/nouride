import { existsSync, renameSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The page for an address that leads nowhere, where the host looks for it in each language.
 *
 * The host answers such an address with the nearest `404.html` above it, so one under `/id` is answered in Indonesian
 * by `id/404.html`. Astro gives that name to the root's page alone, and writes a language's as `id/404/index.html`,
 * which would be a page like any other.
 */
export function placeLost(dist, locales) {
  for (const locale of locales) {
    const folder = join(dist, locale, '404');
    if (!existsSync(join(folder, 'index.html'))) throw new Error(`${locale}/404: the page was not built.`);
    renameSync(join(folder, 'index.html'), join(dist, locale, '404.html'));
    rmdirSync(folder);
  }
}

export function lostPages(locales) {
  return {
    name: 'lost-pages',
    hooks: {
      'astro:build:done': ({ dir }) => placeLost(fileURLToPath(dir), locales),
    },
  };
}
