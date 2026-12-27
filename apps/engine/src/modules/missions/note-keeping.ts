/**
 * What goes with a person's words to a mission, kept before the words are said: a file's bytes are copied into a folder
 * of the note's own inside the mission's folder, so it is there after the chat or the page it came from lost it; a
 * folder is named where it is, never copied, and never opened by being named. How each reads beside the words is
 * `note-files.ts`.
 *
 * Kept first, because words to a mission at work are in front of its turn the moment they are on its record. Words that
 * are refused after all take their copies with them.
 */

import { basename, extname } from "@nouride/runtime";
import { createLogger, newId, type Attachment, type ImageRefPart } from "@nouride/shared";
import type { MissionsDeps } from "./deps.ts";
import { INPUTS_MAX, keptName, PICTURE_BYTES, pictureType, type GivenFile } from "./inputs.ts";
import type { Missions } from "./missions.ts";
import { isFinal, type Mission, type NoteFile } from "./types.ts";

const log = createLogger("missions");

/** The most a note takes along: what a draft is given, for the same reason. */
export const NOTE_FILES_MAX = INPUTS_MAX;
/** Where they are kept inside the mission's own folder: `notes/<the note's>/<name>`. */
export const NOTES_DIR = "notes";
/** The most pictures one note hands a turn as pictures; the rest by path. As many as a note takes. */
const NOTE_PICTURES_MAX = NOTE_FILES_MAX;

/** Something given with a note: a file as it was sent, or a folder of this machine by its whole path. */
export type GivenToNote = GivenFile | { folder: string };

/** What came with somebody's words, kept and ready to be said with them. */
export interface CameWith {
  files?: readonly NoteFile[];
  /** Its pictures, as a turn at work is handed one. A turn that starts reads them from the note (`notePictures`). */
  pictures?: readonly ImageRefPart[];
  /** Written by an agent in a turn that had read outside content: the words may be what that said, so the mission counts as having read it. */
  outside?: true;
}

/** What a note was given and could not take: `about` for a page's own words, `name` where it is one file's. */
export type NotKept = { refused: string; why: "files"; about: "off" | "many" | "unnamed" | "held" | "unkept"; name?: string };

/** Each name as it is kept in one note's folder: two alike ("image.png", pasted twice) are told apart by a number. */
function namesApart(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const ending = extname(name);
    const stem = name.slice(0, name.length - ending.length);
    let free = name;
    // Compared as a Mac's disk does, which holds `A.png` and `a.png` as one file.
    for (let n = 2; taken.has(free.toLowerCase()); n += 1) free = `${stem}-${n}${ending}`;
    taken.add(free.toLowerCase());
    return free;
  });
}

/** The names a note's files are kept under, or why one of them is not taken. */
function namesFor(deps: MissionsDeps, mission: Mission, given: readonly GivenToNote[]): string[] | NotKept {
  if (!deps.keepNoteFile || !deps.dropNote) return { refused: "This daemon keeps no files for a mission.", why: "files", about: "off" };
  if (given.length > NOTE_FILES_MAX) {
    return { refused: `A note takes ${NOTE_FILES_MAX} files and folders at most, and this has ${given.length}. Put the rest in one archive.`, why: "files", about: "many" };
  }
  const names: string[] = [];
  for (const one of given) {
    if ("folder" in one) continue;
    const name = keptName(one.name);
    if (!name) return { refused: "A file's name leads nowhere: give it a name.", why: "files", about: "unnamed" };
    // As for a draft's files: a name the files listing hides may hold credentials, and belongs in the secret store.
    if (deps.heldBack?.(mission, `${mission.workdir}/${name}`)) {
      return { refused: `${name} may hold credentials, so it is not given to a mission: keep it in the secret store (Secrets, Import), and name the secret in the note.`, why: "files", about: "held", name };
    }
    names.push(name);
  }
  return namesApart(names);
}

/** Copied, and named, in the order they were given. Throws where one could not be written. */
async function kept(deps: MissionsDeps, mission: Mission, note: string, given: readonly GivenToNote[], names: string[]): Promise<{ files: NoteFile[]; pictures: Attachment[] }> {
  const files: NoteFile[] = [];
  const pictures: Attachment[] = [];
  const next = names.values();
  for (const one of given) {
    if ("folder" in one) {
      const opens = (await deps.opensFolder?.(mission, one.folder)) ?? false;
      files.push({ name: basename(one.folder) || one.folder, path: one.folder, kind: "folder", ...(opens ? {} : { closed: true as const }) });
      continue;
    }
    const name = next.next().value!;
    const type = pictureType(name);
    files.push({ name, path: await deps.keepNoteFile!(mission, note, name, one.bytes), kind: type ? "picture" : "file", size: one.bytes.byteLength });
    if (type && one.bytes.byteLength <= PICTURE_BYTES) pictures.push({ type: "image", buffer: one.bytes, mimeType: type, filename: name, size: one.bytes.byteLength });
  }
  return { files, pictures };
}

/**
 * What was given with somebody's words kept, then the words said (`say`), with it. `say` reads the mission again: it
 * may have moved on while a file was written. With nothing given, or nobody left to read it, only `say` answers.
 * `opens`: the words may open an ended mission again, from its folder, so what comes with them is kept for one.
 */
export async function bringing<A extends object>(missions: Pick<Missions, "find" | "folderKept">, deps: MissionsDeps, id: string, given: readonly GivenToNote[], say: (came: CameWith) => A, opens = false): Promise<A | NotKept> {
  const mission = missions.find(id);
  if (given.length === 0 || !mission || (isFinal(mission.status) && !(opens && missions.folderKept(mission)))) return say({});
  const names = namesFor(deps, mission, given);
  if ("refused" in names) return names;
  const note = newId("note");
  const dropped = async () => {
    await deps.dropNote!(mission, note).catch((err: unknown) => log.warn("a refused note's files could not be removed", { mission: mission.id, note, error: String(err) }));
  };
  let came: CameWith;
  try {
    const { files, pictures } = await kept(deps, mission, note, given, names);
    // Only a turn at work is handed them here; one that starts finds them on the record.
    const shown = pictures.length > 0 && missions.find(id)?.status === "running" ? ((await deps.picturesFor?.(mission, pictures)) ?? []) : [];
    came = { files, ...(shown.length > 0 ? { pictures: shown } : {}) };
  } catch (err) {
    log.warn("a note's files could not be kept", { mission: mission.id, note, error: String(err) });
    await dropped();
    return { refused: `What came with it could not be kept in the mission's folder (${err instanceof Error ? err.message : String(err)}), so nothing was sent.`, why: "files", about: "unkept" };
  }
  const acted = say(came);
  if ("refused" in acted) await dropped();
  return acted;
}

/**
 * The pictures of the notes and the answer a turn that starts reads first, with their bytes: its message carries them
 * as a person's does, so a model that sees pictures is shown them and a coding CLI is handed them. One gone, or
 * replaced by a link, since it was kept is by its path alone.
 */
export function notePictures(deps: Pick<MissionsDeps, "ownBytes">, mission: Mission): Attachment[] {
  if (!deps.ownBytes) return [];
  const answer = mission.answers.at(-1);
  const unread = [
    ...(answer?.answeredAt !== undefined && answer.read === undefined ? (answer.files ?? []) : []),
    ...mission.told.filter((one) => one.read === undefined).flatMap((one) => one.files ?? []),
  ];
  // An answer that went to a mission at work is on its question and on the note that took it there: its files are once.
  const paths = [...new Set(unread.filter((file) => file.kind === "picture").map((file) => file.path))];
  return paths.slice(-NOTE_PICTURES_MAX).flatMap((path) => {
    const name = basename(path);
    const type = pictureType(name);
    const bytes = type ? deps.ownBytes!(mission, path, PICTURE_BYTES) : null;
    return type && bytes ? [{ type: "image" as const, buffer: bytes, mimeType: type, filename: name, size: bytes.byteLength }] : [];
  });
}
