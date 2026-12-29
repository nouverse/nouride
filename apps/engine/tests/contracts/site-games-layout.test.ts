/**
 * Where the site's games may reach, and what may reach them.
 *
 * A game is a folder of its own (`games/<id>`): what it is made of is there and nowhere else, and what two games use is
 * in `games/shared`, which knows neither. The page shows any of them on one stage (`components/games`). The rest of the
 * site, the manual before all, has nothing to do with them: a page of the docs that loaded a game would make every
 * reader pay for it, and a game that wrote on the page could be shown on no other.
 *
 * Each border is a line of `BORDERS`. The tree is held to all of them, and each is shown to say no: a copy of the tree
 * with one line planted across it names that file.
 */

import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";
import { MAY_TAKE, SITE } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);

interface Entry {
  id: string;
  name: Record<string, string>;
  best: string;
}
const { GAMES } = (await import(join(SITE, "src/games/catalog.mjs"))) as { GAMES: readonly Entry[] };

/** The site's own sources by their path from its folder. */
type Tree = ReadonlyMap<string, string>;
const tree: Tree = new Map(
  (readdirSync(join(SITE, "src"), { recursive: true }) as string[])
    .filter((file) => /\.(astro|mjs|ts|md|mdx|css)$/.test(file))
    .map((file) => `src/${file}`)
    .concat("astro.config.mjs")
    .map((file) => [file, readFileSync(join(SITE, file), "utf8")]),
);

/** Everything a file asks for by its address, a type or a pattern too, as a path from the site's folder, or as it stands where it is none (`@brand/...`, a package). */
function asks(file: string, text: string): string[] {
  const named = [
    ...text.matchAll(/(?:^|[\s;}])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]/g),
    ...text.matchAll(/(?:^|[\s;({])@?import\s*\(?\s*['"`]([^'"`]+)['"`]/g),
    ...text.matchAll(/import\.meta\.glob(?:<[^(]*>)?\(\s*['"`]([^'"`]+)['"`]/g),
  ].map((found) => found[1]!);
  return [...new Set(named)].map((name) => (name.startsWith(".") ? posix.normalize(posix.join(posix.dirname(file), name)) : name));
}

const read = new Map<string, Set<string>>();
/** The names a module uses that it does not say itself what they are: `document`, but not `sheet.document`. A text is read once. */
function globalsOf(text: string): Set<string> {
  const known = read.get(text);
  if (known) return known;
  const names = new Set<string>();
  read.set(text, names);
  const visit = (node: ts.Node): void => {
    const own = ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) && !(ts.isPropertyAssignment(node.parent) && node.parent.name === node);
    if (own) names.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile("module.mjs", text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS));
  return names;
}

const folderOf = (file: string) => /^src\/games\/([^/]+)\//.exec(file)?.[1];
const isGame = (file: string) => folderOf(file) !== undefined && folderOf(file) !== "shared";
const isStage = (file: string) => file.startsWith("src/components/games/");
/** What of the games a path is: the list of them, the stage and its pages, or the inside of a game. */
const reaches = (path: string) => (path === "src/games/catalog.mjs" ? "catalog" : path.startsWith("src/games/") ? "inside" : isStage(path) ? "stage" : null);

/** What the page and the browser are to a script. */
const PAGE = ["document", "window", "self", "globalThis", "localStorage", "sessionStorage", "indexedDB", "navigator", "location", "history", "fetch", "HTMLElement", "customElements"];
/** And what would make a run another one each time, or on each device. */
const NOT_PLAIN = [...PAGE, "Image", "OffscreenCanvas", "Path2D", "AudioContext", "requestAnimationFrame", "setTimeout", "setInterval", "performance", "Date", "matchMedia"];

/** What is seen, heard or read of a game, and the page's half of it. */
const SHOWN = /\/(scene|sounds|poster|words|picture|front|game|speaker|view|backdrop|town)\.mjs$/;
/** The modules a game's rules are: `rules.mjs`, `level.mjs`, and whatever either is made of. */
function plainOf(files: Tree): string[] {
  const found = new Set(GAMES.flatMap(({ id }) => [`src/games/${id}/rules.mjs`, `src/games/${id}/level.mjs`]));
  for (const file of found) for (const path of asks(file, files.get(file) ?? "")) if (files.has(path) && !SHOWN.test(path)) found.add(path);
  return [...found];
}

type Border = { says: string; crossed: (files: Tree) => string[]; plant: Record<string, string> };
const some = (files: Tree, of: (file: string) => boolean, bad: (file: string, text: string) => string[]): string[] =>
  [...files].filter(([file]) => of(file)).flatMap(([file, text]) => bad(file, text).map((what) => `${file}: ${what}`));

const BORDERS: Border[] = [
  {
    says: "a game is made of its own folder and of what the games share, and only its front names pictures",
    crossed: (files) =>
      some(files, isGame, (file, text) =>
        asks(file, text).filter((path) => {
          const own = path.startsWith(`src/games/${folderOf(file)}/`) || path.startsWith("src/games/shared/");
          return !own && !(path.startsWith("@brand/") && file.endsWith("/front.mjs"));
        }),
      ),
    plant: {
      "src/games/special-delivery/scene.mjs": "import { PIECES } from '../another-game/level.mjs';",
      "src/games/special-delivery/words.mjs": "import { gamesCopy } from '../../i18n/games.mjs';",
      "src/games/special-delivery/poster.mjs": "import cat from '@brand/mascot/standing/12-head.webp';",
      "src/games/special-delivery/game.mjs": "/** @typedef {import('../../components/games/stage.mjs').Words} Words */",
    },
  },
  {
    says: "what the games share asks for nothing else",
    crossed: (files) => some(files, (file) => folderOf(file) === "shared", (file, text) => asks(file, text).filter((path) => !path.startsWith("src/games/shared/"))),
    plant: {
      "src/games/shared/view.mjs": "import { TALL } from '../special-delivery/road.mjs';",
      "src/games/shared/score.mjs": "import { gameById } from '../catalog.mjs';",
      "src/games/shared/loop.mjs": "import { openStage } from '../../components/games/stage.mjs';",
    },
  },
  {
    says: "neither what they share, nor the stage, nor the page's words know a game by name",
    crossed: (files) =>
      some(files, (file) => folderOf(file) === "shared" || isStage(file) || file === "src/i18n/games.mjs", (_, text) =>
        GAMES.flatMap(({ id, name, best }) => [id, best, ...Object.values(name)]).filter((name) => text.includes(name)),
      ),
    plant: {
      "src/games/shared/town.mjs": "// Higher, for Special Delivery's wires.",
      "src/components/games/stage.mjs": "const isFirst = root.dataset.game === 'special-delivery';",
      "src/components/games/EndCard.astro": "<p>Antar Pesan</p>",
      "src/i18n/games.mjs": "export const best = 'nouride-play-best';",
    },
  },
  {
    says: "the rules and the level are plain: no page, no canvas, no storage, no clock and no dice of their own",
    crossed: (files) =>
      plainOf(files).flatMap((file) => {
        const text = files.get(file) ?? "";
        const used = globalsOf(text);
        return [...NOT_PLAIN.filter((name) => used.has(name)), ...(/\bMath\.random\b/.test(text) ? ["Math.random"] : []), ...(/\.getContext\(|\.drawImage\(/.test(text) ? ["a canvas"] : [])].map((what) => `${file}: ${what}`);
      }),
    plant: {
      "src/games/special-delivery/rules.mjs": "const best = localStorage.getItem('best');",
      "src/games/special-delivery/level.mjs": "const cone = Math.random() < 0.5;",
    },
  },
  {
    says: "the rules and the level ask for no picture, sound or word",
    crossed: (files) => plainOf(files).flatMap((file) => asks(file, files.get(file) ?? "").filter((path) => SHOWN.test(path)).map((path) => `${file}: ${path}`)),
    plant: {
      "src/games/special-delivery/level.mjs": "import { createScene } from './scene.mjs';",
      "src/games/special-delivery/rules.mjs": "import { HILLS } from '../shared/town.mjs';",
    },
  },
  {
    says: "a game touches nothing of the page: it draws on what it is given and says what happened",
    crossed: (files) => some(files, isGame, (_, text) => PAGE.filter((name) => globalsOf(text).has(name))),
    plant: {
      "src/games/special-delivery/game.mjs": "document.querySelector('[data-total]').textContent = '10';",
      "src/games/special-delivery/scene.mjs": "window.addEventListener('resize', () => {});",
      "src/games/special-delivery/sounds.mjs": "localStorage.setItem('sound', 'on');",
    },
  },
  {
    says: "only the game itself plays its rules: its scene, sounds and words read a run and never move it on",
    crossed: (files) =>
      some(files, (file) => isGame(file) && /\/(scene|sounds|poster|words)\.mjs$/.test(file), (_, text) =>
        [...text.matchAll(/import \{([^}]*)\} from '\.\/rules\.mjs'/g)].flatMap((found) => found[1]!.match(/\w+/g) ?? []).filter((name) => /^(newRun|step|press|release|act|steer|drop)/.test(name)),
      ),
    plant: { "src/games/special-delivery/scene.mjs": "import { step } from './rules.mjs';" },
  },
  {
    says: "the landing page and the lost one ask for the stage and the list of games, the landing page for the games' cards, and the rest of the site for nothing",
    crossed: (files) =>
      some(files, (file) => !file.startsWith("src/games/") && !isStage(file) && !/^src\/pages\/\w+\/play\b/.test(file), (file, text) =>
        asks(file, text).filter((path) => {
          const what = reaches(path);
          if (!what) return false;
          if (file === "astro.config.mjs") return what !== "catalog";
          if (file === "src/components/Landing.astro" && path === "src/components/games/GameCards.astro") return false;
          return !(["src/components/Landing.astro", "src/components/Lost.astro"].includes(file) && (what === "catalog" || path === "src/components/games/Stage.astro"));
        }),
      ),
    plant: {
      "src/components/DocsContent.astro": "import Stage from './games/Stage.astro';",
      "src/content/docs/en/docs/manual/missions.md": "import { GAMES } from '../../../../../games/catalog.mjs';",
      "src/companion/drive.mjs": "const { createGame } = await import('../games/special-delivery/game.mjs');",
      "src/demos/places.mjs": "const games = import.meta.glob('../games/*/front.mjs');",
      "src/components/Landing.astro": "import { createSpeaker } from '../games/shared/speaker.mjs';",
      "src/components/Lost.astro": "import Start from './games/Start.astro';",
      "astro.config.mjs": "import { TALL } from './src/games/special-delivery/road.mjs';",
      "src/styles/custom.css": "@import '../components/games/parts.css';",
    },
  },
  {
    says: "the games' own pages ask for the page of a game and the list of them",
    crossed: (files) => some(files, (file) => /^src\/pages\/\w+\/play\b/.test(file), (file, text) => asks(file, text).filter((path) => reaches(path) === "inside")),
    plant: { "src/pages/en/play/[game].astro": "import { front } from '../../../games/special-delivery/front.mjs';" },
  },
];

describe("where the site's games may reach", () => {
  test("a border is told from the sources, whichever way a module asks for another", () => {
    const text = "import a from './a.mjs';\nimport './b.css';\nconst c = await import('../c.mjs');\nimport type { D } from '@brand/d';\nconst e = import.meta.glob<{ x: 1 }>('../e/*/f.mjs', { eager: true });\nexport * from './g.mjs';\n/** @typedef {import('./h.mjs').H} H */\nimport {\n  i,\n  j,\n} from './i.mjs';";
    expect(asks("src/one/two.mjs", text).sort()).toEqual(["@brand/d", "src/c.mjs", "src/e/*/f.mjs", "src/one/a.mjs", "src/one/b.css", "src/one/g.mjs", "src/one/h.mjs", "src/one/i.mjs"]);
    expect([...globalsOf("const x = { window: 1 }; x.document; sheet.window.y; document.title;")].filter((name) => PAGE.includes(name))).toEqual(["document"]);
  });

  test.each(BORDERS)("$says", ({ crossed, plant }) => {
    expect(crossed(tree)).toEqual([]);
    for (const [file, line] of Object.entries(plant)) {
      expect([file, tree.has(file)]).toEqual([file, true]);
      const across = new Map(tree).set(file, `${line}\n${tree.get(file)}`);
      expect(crossed(across).map((found) => found.split(": ")[0])).toEqual([file]);
    }
  });

  test("each game in the list has its folder, whole, and each folder is in the list", () => {
    const folders = readdirSync(join(SITE, "src/games"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);
    expect(folders.filter((name) => name !== "shared").sort()).toEqual(GAMES.map(({ id }) => id).sort());
    for (const { id } of GAMES) {
      for (const part of ["rules", "level", "scene", "sounds", "poster", "words", "picture", "front", "game"]) expect([id, part, existsSync(join(SITE, `src/games/${id}/${part}.mjs`))]).toEqual([id, part, true]);
    }
    for (const key of ["id", "best"] as const) expect(new Set(GAMES.map((game) => game[key])).size).toBe(GAMES.length);
    // The one flat folder there was is gone, and does not come back beside this.
    for (const gone of ["src/play", "src/components/play"]) expect([gone, existsSync(join(SITE, gone))]).toEqual([gone, false]);
  });
});
