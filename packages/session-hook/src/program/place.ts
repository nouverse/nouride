/**
 * The hook put into a profile of an app, and taken out of it: a folder of its own there, and its entries among the app's
 * hooks. One profile and no other: somebody with one for a client's work leaves it out by not running this there.
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type HookApp, MOMENTS, type Moment } from "../apps.ts";
import { emptyIn, readable, withHooks, withoutHooks } from "./hooks-text.ts";
import { keyFileOf, type Nouride } from "./nouride.ts";

/** Why nothing was changed, for the person who asked for it. */
export class Refused extends Error {
  override name = "Refused";
}

/** What the hook knows of itself, in its own folder. */
export interface Kept {
  app: string;
  address: string;
  /** The app had no file for its hooks: it goes with them. */
  madeFile: boolean;
  /** What that file had with nothing in it: it is left so when they go. */
  empty: Record<string, string>;
}

const FOLDER = "nouride";
/** `asking`: a key that is asked about, and is not the one here. `ignored`: who keeps their profile in Git keeps no key in it. */
const FILES = { program: "hook.mjs", starts: "hook.sh", kept: "hook.json", key: "key", asking: "key.asking", ignored: ".gitignore" } as const;
/** What gathers beside them while it runs (`moments.ts`). */
const GATHERED = ["away", "sessions"];

export const profileOf = (app: HookApp, env: Record<string, string | undefined> = process.env): string => resolve(env[app.variable] || join(homedir(), app.folder));
export const folderIn = (profile: string): string => join(profile, FOLDER);
export const keyFileIn = (folder: string): string => join(folder, FILES.key);
/** Null where it was never put in, or not whole. */
export function keptIn(folder: string): Kept | null {
  try {
    return JSON.parse(readFileSync(join(folder, FILES.kept), "utf8")) as Kept;
  } catch {
    return null;
  }
}
export const starterIn = (folder: string): string => join(folder, FILES.starts);

/** A word a shell reads as it is. */
const quoted = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`;

/** What the app runs. It ends well whatever comes of it, with the file gone too: an app takes some endings for a no. */
const commandFor = (folder: string, moment: Moment): string => `test -f ${quoted(starterIn(folder))} && sh ${quoted(starterIn(folder))} ${moment}; true`;

/** The same, read again: what it starts. */
const COMMAND = /^test -f '((?:[^']|'\\'')*)' && sh '\1' [a-z]+; true$/;

const really = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * Whether a hook of the app's is ours in this profile, by whichever way there. A script of the person's own that is called
 * the same is not, and in settings that two computers share, nor is the other one's.
 */
const oursIn = (profile: string) => (hook: unknown): boolean => {
  const { command } = (hook && typeof hook === "object" ? hook : {}) as { command?: unknown };
  const starts = typeof command === "string" ? COMMAND.exec(command)?.[1]?.replaceAll("'\\''", "'") : undefined;
  return starts !== undefined && starts.endsWith(`/${FOLDER}/${FILES.starts}`) && really(dirname(dirname(starts))) === really(profile);
};

/**
 * What starts the program: the runtime it was put in with, or another one that is here by now. An app opened from a menu
 * knows fewer places to look than a terminal does. Nothing of it may stop the app, or say a word in it.
 */
const starter = (app: HookApp, js: string): string => `# Saves the sessions of ${app.name} in this profile to a Nouride. To take it out:  sh ${FILES.starts} remove
# An agent of a Nouride's own says that it is one: what it does is kept there already.
if [ -n "\${NOURIDE_AGENT_COMMAND-}" ] && [ "\${1-}" != remove ]; then exit 0; fi
here=$(dirname "$0")
for js in ${quoted(js)} node bun /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.bun/bin/bun"; do
  if command -v "$js" >/dev/null 2>&1; then exec "$js" "$here/${FILES.program}" "$@"; fi
done
if [ "\${1-}" = remove ]; then echo "This needs Node.js or Bun, and neither is here now." >&2; exit 1; fi
`;

/** A file replaced whole, where it really is, and read by whoever could read it before. */
function replace(file: string, text: string): void {
  const real = existsSync(file) ? realpathSync(file) : file;
  const mode = existsSync(real) ? statSync(real).mode & 0o777 : 0o600;
  writeFileSync(`${real}.nouride-new`, text, { mode });
  renameSync(`${real}.nouride-new`, real);
}

/** The text of the app's hooks file, null where it has none yet; or why it is not one to change. */
function hooksText(app: HookApp, profile: string): string | null {
  if (!existsSync(profile)) throw new Refused(`${app.name} has no profile at ${profile}. Open it there once, or say where its profile is with ${app.variable}.`);
  const file = join(profile, app.file);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (!text.trim()) return null;
  if (!readable(text)) throw new Refused(`${file} cannot be read as ${app.name}'s settings, so nothing was changed. Mend it, and run this again.`);
  return text;
}

export interface Placing {
  address: string;
  key: string;
  /** The runtime this runs in now. */
  js: string;
  program: string;
}

/** What is asked of a Nouride while the hook is put in. */
export interface Asks {
  /** Whether it takes the new key, before anything is changed: it throws where not. */
  answers: (keyFile: string) => void;
  /** That the key before opens nothing any more: who runs a new command may do so because the old one was seen. */
  ends: (before: Nouride) => void;
}

/** Put in, in place of one that is there. */
export function putIn(app: HookApp, profile: string, { address, key, js, program }: Placing, { answers, ends }: Asks): void {
  const was = hooksText(app, profile);
  const folder = folderIn(profile);
  const before = keptIn(folder);
  const keyBefore = existsSync(keyFileIn(folder)) ? readFileSync(keyFileIn(folder), "utf8") : null;
  const made = !existsSync(folder);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const write = (name: string, text: string) => {
    writeFileSync(`${join(folder, name)}.new`, text, { mode: 0o600 });
    renameSync(`${join(folder, name)}.new`, join(folder, name));
  };
  const asking = join(folder, FILES.asking);
  try {
    writeFileSync(asking, keyFileOf(key), { mode: 0o600 });
    answers(asking);
  } catch (error) {
    rmSync(asking, { force: true });
    if (made) rmdirSync(folder);
    throw error;
  }
  // What was said while the key before was good, or was not any more, is not for this one: that may be somebody else's.
  for (const name of GATHERED) rmSync(join(folder, name), { recursive: true, force: true });
  const text = was === null ? "{}\n" : withoutHooks(was, oursIn(profile), before?.empty);
  write(FILES.ignored, "*\n");
  write(FILES.program, program);
  write(FILES.starts, starter(app, js));
  write(FILES.key, keyFileOf(key));
  write(FILES.kept, `${JSON.stringify({ app: app.id, address, madeFile: was === null || before?.madeFile === true, empty: emptyIn(text) } satisfies Kept)}\n`);
  const entries = MOMENTS.map((moment) => {
    const { name, seconds, inBackground } = app.events[moment];
    return { event: name, entry: { hooks: [{ type: "command", command: commandFor(folder, moment), timeout: seconds, ...(inBackground ? { async: true } : {}) }] } };
  });
  replace(join(profile, app.file), withHooks(text, entries));
  if (before && keyBefore !== null && keyBefore !== keyFileOf(key)) {
    writeFileSync(asking, keyBefore, { mode: 0o600 });
    ends({ address: before.address, keyFile: asking });
  }
  rmSync(asking);
}

/** Taken out: its entries first, so nothing calls what is about to go. False where it was not there. */
export function takeOut(app: HookApp, profile: string): boolean {
  const folder = folderIn(profile);
  const kept = keptIn(folder);
  const text = hooksText(app, profile);
  const without = text === null ? null : withoutHooks(text, oursIn(profile), kept?.empty);
  if (text !== null && without !== text) {
    if (kept?.madeFile && Object.keys(JSON.parse(without!) as object).length === 0) rmSync(join(profile, app.file));
    else replace(join(profile, app.file), without!);
  }
  const there = existsSync(folder);
  if (there) {
    for (const name of [...Object.values(FILES), ...GATHERED]) rmSync(join(folder, name), { recursive: true, force: true });
    try {
      rmdirSync(folder);
    } catch {
      // Something of somebody else's is in it.
    }
  }
  return there || without !== text;
}
