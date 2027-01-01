/**
 * Files given with a draft: a screenshot sent with "make a mission to fix this", a sheet to work through. A draft was
 * text alone, and a file sent with the ask stayed in the chat, where the mission never saw it.
 *
 * Each is copied into `inputs/` in the mission's own folder, beside `BRIEF.md` and outside its worktree, so nothing of
 * it reaches a commit; named in `BRIEF.md` under one heading, which every turn reads; and its pictures go with its
 * first turn as pictures (`Missions.begin`), so a model that sees them sees them, one that does not has them read, and
 * a coding CLI has their paths. Added and taken away until it starts: a started mission's files are fixed.
 */

import { basename, extname } from "@nouride/runtime";
import { formatBytes, type Attachment } from "@nouride/shared";
import { announceDraft } from "./draft-edit.ts";
import { isDraft } from "./drafts.ts";
import type { MissionsDeps } from "./deps.ts";
import type { Missions } from "./missions.ts";
import { shortId } from "./page.ts";

/** Where a mission's given files are kept, inside its own folder. */
export const INPUTS_DIR = "inputs";
/** The most files a draft is given: a chat's worth, a choice. */
export const INPUTS_MAX = 10;
/** The heading `BRIEF.md` names them under, rewritten whole as they change. */
const HEADING = "## Files given with the brief";

/** A file given with a draft, as it was sent: its name and its bytes. */
export interface GivenFile {
  name: string;
  bytes: Uint8Array;
}

/** A given file as it is kept: its name in `inputs/`, its path and its size. */
export interface KeptInput {
  name: string;
  path: string;
  size: number;
}

/** A picture past this goes by its path alone: 20 MB, what the pages draw, and well past what a model is sent. */
export const PICTURE_BYTES = 20 * 1024 * 1024;

/** What a picture is, by its ending: handed to a turn as a picture. */
const PICTURES: Readonly<Record<string, string>> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

export function pictureType(name: string): string | null {
  return PICTURES[extname(name).toLowerCase()] ?? null;
}

/**
 * The name it is kept under: its own name without a folder, the characters a file name should not carry made plain. A
 * name that leads nowhere (`..`, empty) is none.
 */
export function keptName(name: string): string | null {
  const plain = basename(name.replaceAll("\\", "/")).replace(/[\u0000-\u001f/]/g, "_").trim();
  return plain && plain !== "." && plain !== ".." ? plain : null;
}

/**
 * Each name as it is kept in a folder that holds `held` already: two alike ("image.png", pasted twice) are told apart by
 * a number, so that the second is never written over the first.
 */
export function namesApart(names: readonly string[], held: readonly string[] = []): string[] {
  // Compared as a Mac's disk does, which holds `A.png` and `a.png` as one file.
  const taken = new Set(held.map((name) => name.toLowerCase()));
  return names.map((name) => {
    const ending = extname(name);
    const stem = name.slice(0, name.length - ending.length);
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n += 1) free = `${stem}-${n}${ending}`;
    taken.add(free.toLowerCase());
    return free;
  });
}

/**
 * The pictures it was given, with their bytes, for its first turn: the turn's message carries them as a person's message
 * does, so a model that sees pictures is shown them, one that does not has them read, and a coding CLI has their paths
 * (the intake's, `pipeline/attachments.ts`). Its later turns have them by path in `BRIEF.md`.
 */
export function givenPictures(deps: Pick<MissionsDeps, "inputsOf" | "ownBytes">, mission: Parameters<NonNullable<MissionsDeps["inputsOf"]>>[0]): Attachment[] {
  return (deps.inputsOf?.(mission) ?? []).flatMap((input) => {
    const type = pictureType(input.name);
    const bytes = type ? deps.ownBytes?.(mission, input.path, PICTURE_BYTES) : null;
    return type && bytes ? [{ type: "image" as const, buffer: bytes, mimeType: type, filename: input.name, size: bytes.byteLength }] : [];
  });
}

/** A list line as it is written here: rewritten with the list. One a person added words to is not this shape. */
const WRITTEN_LINE = /^- `inputs\/.+`: a (picture|file), [\d.]+ ?[KMGT]?B$/;
const SENTENCE = "Given with the brief, in this mission's own folder: open each where the work needs it.";

/**
 * `BRIEF.md` with its given files under their heading: written where it was, added where it was not. None: none. Only
 * the heading, its sentence and its list are written anew: the box a person edits ends in this section, so what they
 * typed after the list was cut on Save. A list line they added words to stays as they left it, and is not listed twice.
 */
export function briefWithInputs(brief: string, inputs: readonly KeptInput[]): string {
  const at = brief.indexOf(HEADING);
  if (at < 0 && inputs.length === 0) return brief;
  const before = (at < 0 ? brief : brief.slice(0, at)).trimEnd();
  const rest = at < 0 ? "" : brief.slice(at + HEADING.length);
  const next = rest.search(/\n#{1,6} /);
  const edited = new Map<string, string>();
  const theirs = (next < 0 ? rest : rest.slice(0, next)).split("\n").filter((line) => {
    if (line === SENTENCE || WRITTEN_LINE.test(line)) return false;
    const given = inputs.find((input) => !edited.has(input.name) && line.startsWith(`- \`${INPUTS_DIR}/${input.name}\``));
    if (given) edited.set(given.name, line);
    return !given;
  });
  const after = `${theirs.join("\n")}${next < 0 ? "" : rest.slice(next)}`.replace(/^\s*\n/, "").trimEnd();
  const lines = inputs.map((input) => edited.get(input.name) ?? `- \`${INPUTS_DIR}/${input.name}\`: ${pictureType(input.name) ? "a picture" : "a file"}, ${formatBytes(input.size)}`);
  const said = inputs.length > 0 ? [HEADING, "", SENTENCE, "", ...lines].join("\n") : "";
  return `${[before, said, after].filter(Boolean).join("\n\n")}\n`;
}

/**
 * Files added to a draft, or one taken away (`drop`): kept in `inputs/`, named in its brief, and said under its notice,
 * which sends the brief again. Refused once it has started, past `INPUTS_MAX`, and for a name that leads nowhere.
 */
export async function changeInputs(missions: Missions, deps: MissionsDeps, id: string, change: { add?: readonly GivenFile[]; drop?: string; /** Not sent again: the draft it is given with was sent a moment ago, by the same call. */ quiet?: boolean }): Promise<{ refused: string } | { inputs: KeptInput[] }> {
  const mission = missions.find(id);
  if (!mission) return { refused: `No mission ${id}.` };
  if (!isDraft(mission)) return { refused: `Mission ${shortId(mission.id)} has started: the files it was given are fixed. Tell it about another in its chat.` };
  if (!deps.keepInput || !deps.inputsOf || !deps.dropInput) return { refused: "This daemon keeps no files for a mission." };
  const add = change.add ?? [];
  const names = add.map((file) => keptName(file.name));
  if (names.some((name) => name === null)) return { refused: "A file's name leads nowhere: give it a name." };
  // A name the files listing hides may hold credentials: kept in the secret store, never in a mission's folder.
  const held = (names as string[]).find((name) => deps.heldBack?.(mission, `${mission.workdir}/${name}`));
  if (held) return { refused: `${held} may hold credentials, so it is not given to a mission: keep it in the secret store (Secrets, Import), and name the secret in the brief.` };
  const had = deps.inputsOf(mission);
  const after = had.length + add.length;
  if (after > INPUTS_MAX) return { refused: `A mission is given ${INPUTS_MAX} files at most, and this would make ${after}. Put the rest in one archive.` };
  const keptAs = namesApart(names as string[], had.map((input) => input.name));
  for (const [at, file] of add.entries()) await deps.keepInput(mission, keptAs[at]!, file.bytes);
  if (change.drop !== undefined && !(await deps.dropInput(mission, change.drop))) return { refused: `It was given no file named ${change.drop}.` };
  const inputs = deps.inputsOf(mission);
  const brief = missions.brief(mission);
  const said = [...(add.length > 0 ? [`given ${keptAs.join(", ")}`] : []), ...(change.drop !== undefined ? [`${change.drop} taken away`] : [])];
  await announceDraft(deps, mission, { brief: briefWithInputs(brief?.text ?? "", inputs), changed: said, rewritten: change.quiet !== true });
  return { inputs };
}
