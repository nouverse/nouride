/**
 * Writing a `SKILL.md` into the pool — the one place that knows what the file looks like.
 *
 * Two callers render one: the `skill_write` tool, where an agent writes a skill on the spot, and the RSI
 * approval path, where a human says yes to a draft the reflection pass produced. Approving a draft
 * does exactly what `skill_write` does without `why`, and the only way to keep that true
 * is for both to call the same function — two renderers agreeing about frontmatter today is two
 * renderers disagreeing about it after the next field is added. The dashboard's editor renders nothing: a
 * person's own text is kept as it is (`saveSkillSource`).
 *
 * Reloading the registry is deliberately *not* here. Every caller does it, and words the failure
 * differently: an agent reads "wrote the file but reloading failed", an operator reads it in an HTTP
 * response. What is shared is the file format and the refusal to overwrite, and nothing else.
 */

import {
  dirExists,
  dirname,
  ensureDir,
  fileExists,
  fileMode,
  join,
  listDir,
  readFileBytes,
  readTextFileIfExists,
  removeEmptyDir,
  removePath,
  renamePath,
  setFileMode,
  writeFileAtomic,
  writeTextFileAtomic,
} from "@nouride/runtime";
import { createLogger, snapshotStamp } from "@nouride/shared";
import { skillsDirFor } from "./loader.ts";
import { parseFrontmatter } from "./skills.ts";

const log = createLogger("skills.writer");

/** Skill names double as directory names. */
export const VALID_SKILL_NAME = /^[a-z][a-z0-9-]{1,47}$/;

export interface SkillDocument {
  name: string;
  description: string;
  /** Host software the procedure needs, comma-separated. Empty writes no `requires:` line. */
  requires?: string;
  /** Nouride tools the procedure calls, comma-separated. The other axis — see `Skill.needsTools`. */
  needsTools?: string;
  body: string;
  /** Agent that wrote it. Provenance, not a permission — every agent can read every skill. */
  author?: string;
  /** The agents it is on for, comma-separated — `Skill.agents`. Empty writes no line: on for everyone. */
  agents?: string;
  /** Who approved it, for a skill that came through the RSI gate. */
  verifiedBy?: string;
  /** `YYYY-MM-DD`. Supplied by the caller so a test can pin it. */
  created?: string;
  /** `YYYY-MM-DD` of the most recent improvement. Only ever set by `updateExistingSkill`. */
  updated?: string;
  /**
   * Where an installed skill came from — `github:owner/repo@sha/path`, `clawhub:slug@1.2.0`. Absent
   * for one an agent or a person wrote here. What a later "is there a newer one" compares against.
   */
  source?: string;
}

export type SkillWriteResult = { ok: true; path: string } | { ok: false; error: string };

/**
 * Frontmatter plus body, exactly as `@nouride/persona` parses it back.
 *
 * The parser is `key: value` lines and not YAML (TD-014), so a colon inside a value is fine and a
 * newline inside one is not — which is why every single-line field is flattened before it lands here.
 */
export function renderSkillMarkdown(doc: SkillDocument): string {
  const line = (value: string): string => value.replace(/\r?\n/g, " ").trim();

  return [
    "---",
    `name: ${doc.name}`,
    `description: ${line(doc.description)}`,
    ...(doc.requires?.trim() ? [`requires: ${line(doc.requires)}`] : []),
    ...(doc.needsTools?.trim() ? [`needs_tools: ${line(doc.needsTools)}`] : []),
    ...(doc.author ? [`author: ${line(doc.author)}`] : []),
    ...(doc.agents?.trim() ? [`agents: ${line(doc.agents)}`] : []),
    ...(doc.verifiedBy ? [`verified_by: ${line(doc.verifiedBy)}`] : []),
    ...(doc.created ? [`created: ${line(doc.created)}`] : []),
    ...(doc.updated ? [`updated: ${line(doc.updated)}`] : []),
    ...(doc.source ? [`source: ${line(doc.source)}`] : []),
    "---",
    "",
    doc.body.trim(),
    "",
  ].join("\n");
}

/** Where a skill of this name lives. */
function skillPath(agentsDir: string, name: string): string {
  return join(skillsDirFor(agentsDir), name, "SKILL.md");
}

/**
 * Write a new skill. Never overwrites.
 *
 * A skill somebody has been refining is not something to clobber because a model picked the same
 * name twice, and "create" should never be destructive. Rewriting an existing one is `edit` on its
 * path, which `nouride skills -v` prints.
 */
export async function writeNewSkill(
  agentsDir: string,
  doc: SkillDocument & { files?: readonly SkillFileInput[]; installed?: boolean },
): Promise<SkillWriteResult> {
  if (!VALID_SKILL_NAME.test(doc.name)) {
    return {
      ok: false,
      error: `"${doc.name}" is not a valid skill name: lowercase letters, digits and hyphens, starting with a letter, 2–48 characters.`,
    };
  }
  if (!doc.description.trim()) {
    return { ok: false, error: "`description` is required: it is how the skill is found later." };
  }
  if (!doc.body.trim()) {
    return { ok: false, error: "`body` is required: a skill with no instructions is not a skill." };
  }

  const path = skillPath(agentsDir, doc.name);
  if (await fileExists(path)) {
    return {
      ok: false,
      error: `A skill called "${doc.name}" already exists at ${path}. Use \`edit\` to change it, or pick another name.`,
    };
  }

  const fileError = validateSupportFiles(doc.files ?? [], { installed: doc.installed });
  if (fileError) return { ok: false, error: fileError };

  await writeSkill(path, renderSkillMarkdown(doc), doc.files ?? []);
  return { ok: true, path };
}

export type SkillDeleteResult = { ok: true; path: string } | { ok: false; error: string };

/**
 * Remove a skill from the pool — the whole directory, `references/` and `scripts/` with it.
 *
 * The name is validated against `VALID_SKILL_NAME` before it is joined to anything, and that check is
 * the security boundary rather than a politeness: a name is a path segment here, and a route that
 * passed `../../..` through to `removePath` would delete whatever the daemon can reach. The pattern
 * admits lowercase letters, digits and hyphens only, so a traversal cannot be spelled in it.
 *
 * Built-in skills are refused by the **caller**, not here: they live in a different directory
 * entirely (`skillsDirFor` only ever names the pool), so this function cannot reach one to begin
 * with. Deleting a skill that is not in the pool is simply "no such skill".
 *
 * What this deliberately does not do is tidy `skills.toml`. An agent that had this skill switched
 * off keeps a line saying so, which costs nothing and is already surfaced by `unknownSkillStates`
 * and `nouride doctor`. Rewriting up to six pack files on a delete is a much larger blast radius
 * than the delete itself, and a partial failure would leave the packs disagreeing with each other.
 */
export async function deletePoolSkill(agentsDir: string, name: string): Promise<SkillDeleteResult> {
  if (!VALID_SKILL_NAME.test(name)) {
    return { ok: false, error: `"${name}" is not a valid skill name` };
  }

  const path = skillPath(agentsDir, name);
  if (!(await fileExists(path))) {
    return { ok: false, error: `no skill called "${name}" is in the pool` };
  }

  // The directory, not just the file. A skill is a directory holding `SKILL.md` plus whatever
  // support files it came with, and leaving those behind would make the name un-recreatable —
  // `writeNewSkill` refuses an existing path, and the operator would have no way to see why.
  removePath(dirname(path));
  return { ok: true, path };
}

/**
 * Move a skill out of the pool into `skills/.archive/` — what the weekly review's archive and merge proposals do once
 * a person approves them. Kept rather than deleted, so moving the directory back undoes it; a directory without a
 * `SKILL.md` at its top is not a skill, so the loader passes `.archive` by. A name archived twice gets `-2`, `-3`.
 */
export async function archivePoolSkill(agentsDir: string, name: string): Promise<SkillDeleteResult> {
  if (!VALID_SKILL_NAME.test(name)) return { ok: false, error: `"${name}" is not a valid skill name` };
  const path = skillPath(agentsDir, name);
  if (!(await fileExists(path))) return { ok: false, error: `no skill called "${name}" is in the pool` };
  const archive = join(skillsDirFor(agentsDir), ".archive");
  let to = join(archive, name);
  for (let n = 2; dirExists(to); n += 1) to = join(archive, `${name}-${n}`);
  ensureDir(archive);
  renamePath(dirname(path), to);
  return { ok: true, path: to };
}

/**
 * Where a support file may go, and nowhere else.
 *
 * One level under one of three known directories, and the segment is a plain filename. This is the
 * same boundary `deletePoolSkill` relies on: a path from a model or an HTTP body is joined to a
 * directory the daemon can write, so the pattern is what stands between a skill and an arbitrary
 * file write. `..` cannot be spelled in it, and neither can a second slash.
 *
 * Writing only: reading follows the directory (`skill-files.ts`), and the reflection pass reads
 * the files its listing showed it, whatever their case (`apps/engine` reflection `pool.ts`).
 */
export const VALID_SUPPORT_PATH = /^(references|scripts|templates)\/[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * The wider shape a skill installed from elsewhere may have.
 *
 * Skills written to the open format put files where they like: `reference.md` beside `SKILL.md`,
 * a script nested a level down under `scripts/`, `assets/`, capital letters.
 Forcing those into the three one-level
 * directories above would break every relative link the skill's own instructions make, so an
 * installed skill keeps its layout — within limits that still make a path safe to join: up to seven
 * segments, no segment starting with a dot (so no `..`, no hidden files), and not `SKILL.md` itself.
 * Only the installer passes `installed`; an agent writing a skill still gets the narrow rule.
 */
export const VALID_INSTALLED_PATH = /^(?!SKILL\.md$)[A-Za-z0-9_][A-Za-z0-9._-]{0,99}(\/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}){0,6}$/;

export interface SkillFileInput {
  path: string;
  content: string;
}

/** Refuse the whole set, naming the first offender. Half-written support files help nobody. */
export function validateSupportFiles(files: readonly SkillFileInput[], options: { installed?: boolean } = {}): string | null {
  for (const file of files) {
    if (options.installed ? !VALID_INSTALLED_PATH.test(file.path) : !VALID_SUPPORT_PATH.test(file.path)) {
      return options.installed
        ? `"${file.path}" is not a path an installed skill may have: at most seven segments, none starting with a dot.`
        : `"${file.path}" is not a valid support-file path: use references/<name>, scripts/<name> or templates/<name>, one level, lowercase.`;
    }
    if (!file.content.trim()) return `"${file.path}" is empty.`;
  }
  return null;
}

/**
 * Write the files a skill ships and then its `SKILL.md`, and remove the files it no longer has. All of it or none: a
 * full disk left a new skill without its files, listed all the same and refused as already there on the next try.
 *
 * `SKILL.md` comes after the files, so a daemon stopped part way leaves no skill that points at what is not there.
 * Removals are last, so a file both replaced and listed for removal ends up gone rather than half-there.
 *
 * Anything under `scripts/` is made executable. The pool holds real Python and shell helpers — 44 of
 * them on the live box — and a skill whose procedure says `./scripts/wake_pc.py` against a file
 * written 0644 fails with `Permission denied`, which reads as a broken skill rather than a missing
 * bit. `setFileMode` is a no-op where the filesystem has no modes, so this costs nothing on hosts
 * that do not care.
 */
async function writeSkill(path: string, source: string, files: readonly SkillFileInput[], removed: readonly string[] = []): Promise<void> {
  const root = dirname(path);
  const undo = await asItWas([path, ...[...files.map((file) => file.path), ...removed].map((relative) => join(root, relative))]);
  try {
    for (const file of files) {
      const to = join(root, file.path);
      await writeTextFileAtomic(to, file.content);
      if (file.path.startsWith("scripts/")) setFileMode(to, 0o755);
    }
    await writeTextFileAtomic(path, source);
    for (const relative of removed) removePath(join(root, relative));
  } catch (err) {
    await undo();
    throw err;
  }
}

/**
 * What puts `paths` back as they are now: each file's old bytes, and no file or folder that was not there. A folder
 * standing where a file would go is left as it is.
 */
async function asItWas(paths: readonly string[]): Promise<() => Promise<void>> {
  const files = new Map<string, { bytes: Uint8Array; mode: number | null } | null>();
  const folders = new Set<string>();
  for (const path of paths) {
    if (dirExists(path)) continue;
    files.set(path, (await fileExists(path)) ? { bytes: await readFileBytes(path), mode: fileMode(path) } : null);
    for (let folder = dirname(path); !dirExists(folder); folder = dirname(folder)) folders.add(folder);
  }
  const attempt = async (path: string, step: () => unknown): Promise<void> => {
    try {
      await step();
    } catch (err) {
      log.warn("a skill that could not be written could not be put back whole", { path, error: String(err) });
    }
  };
  return async () => {
    // The new ones first: on a full disk their room is what the old ones are written back into.
    for (const [path, old] of files) if (!old) await attempt(path, () => removePath(path));
    for (const folder of [...folders].sort((a, b) => b.length - a.length)) await attempt(folder, () => removeEmptyDir(folder));
    for (const [path, old] of files) if (old) await attempt(path, () => writeFileAtomic(path, old.bytes, old.mode === null ? {} : { mode: old.mode }));
  };
}

/**
 * Improve a skill that already exists — the verb the loop was missing.
 *
 * Overwrites `SKILL.md` rather than applying a patch, and that is deliberate. A patch is a diff that
 * can fail to apply against a file that moved on, and the failure arrives *after* a human approved
 * it, which is the worst moment for it. A whole body always applies; the reviewing surface computes
 * the diff, so the person still sees exactly what changes.
 *
 * Provenance is merged rather than replaced. The original `author`, `created` and `source` survive — the
 * agent that first worked this out still wrote it — and `updated` plus `verified_by` record this round. A
 * skill that loses its history on the first improvement cannot answer "where did this come from"
 * six months later, which is half the reason the gate is human.
 */
export async function updateExistingSkill(
  agentsDir: string,
  doc: SkillDocument & { files?: readonly SkillFileInput[]; removeFiles?: readonly string[] },
): Promise<SkillWriteResult> {
  if (!VALID_SKILL_NAME.test(doc.name)) {
    return { ok: false, error: `"${doc.name}" is not a valid skill name` };
  }
  if (!doc.body.trim()) return { ok: false, error: "`body` is required." };

  const fileError = validateSupportFiles(doc.files ?? []);
  if (fileError) return { ok: false, error: fileError };
  // Removals go through the same pattern as writes: the path is joined to a directory the daemon
  // can delete from, so it is exactly as much of a boundary.
  for (const path of doc.removeFiles ?? []) {
    if (!VALID_SUPPORT_PATH.test(path)) return { ok: false, error: `"${path}" is not a support-file path.` };
  }

  const path = skillPath(agentsDir, doc.name);
  const existing = await readTextFileIfExists(path);
  if (existing === null) {
    return { ok: false, error: `no skill called "${doc.name}" is in the pool to update` };
  }

  const { fields } = parseFrontmatter(existing);
  // The version an approval replaces is kept (0.8.18): an improvement overwrote it and kept nothing.
  await keepPreviousSkill(agentsDir, doc.name, existing);
  await writeSkill(
    path,
    renderSkillMarkdown({
      ...doc,
      description: doc.description.trim() || (fields.description ?? ""),
      ...(fields.author ? { author: fields.author } : doc.author ? { author: doc.author } : {}),
      // Who it is on for is the operator's line once written: an improvement keeps it as it was.
      ...(fields.agents ? { agents: fields.agents } : {}),
      ...(fields.created ? { created: fields.created } : {}),
      ...(fields.source && !doc.source ? { source: fields.source } : {}),
      ...(doc.verifiedBy ? { verifiedBy: doc.verifiedBy } : {}),
      ...(doc.updated ? { updated: doc.updated } : {}),
    }),
    doc.files ?? [],
    doc.removeFiles,
  );
  return { ok: true, path };
}

/**
 * `source` with `key:` of its frontmatter saying `value`, where it says it already or as a new last line. A line set in
 * from the edge is part of another key's value (`metadata:` with a `name:` under it), and stays as it is.
 */
function withField(source: string, key: string, value: string): string {
  const [open = "", block = ""] = /^---\n([\s\S]*?)\n---/.exec(source) ?? [];
  const lines = block.split("\n");
  const says = (line: string) => line.slice(0, Math.max(0, line.indexOf(":"))).trimEnd() === key;
  const written = lines.some(says) ? lines.map((line) => (says(line) ? `${key}: ${value}` : line)) : [...lines, `${key}: ${value}`];
  return `---\n${written.join("\n")}\n---${source.slice(open.length)}`;
}

/**
 * A pool skill's `SKILL.md` as a person wrote it, whole: a key nothing here knows, where it came from and who it is on
 * for are theirs to keep or to change. Two lines are not: `name:`, which is the folder's, and `updated:`, which is today.
 * The caller has read its frontmatter and body, and found a description and a procedure in them.
 */
export async function saveSkillSource(agentsDir: string, name: string, source: string, updated: string): Promise<SkillWriteResult> {
  const path = skillPath(agentsDir, name);
  const existing = VALID_SKILL_NAME.test(name) ? await readTextFileIfExists(path) : null;
  if (existing === null) return { ok: false, error: `no skill called "${name}" is in the pool to update` };
  await keepPreviousSkill(agentsDir, name, existing);
  await writeTextFileAtomic(path, withField(withField(source.replace(/\r\n/g, "\n"), "name", name), "updated", updated));
  return { ok: true, path };
}

/** How many earlier versions of a skill's `SKILL.md` the pool keeps. */
const SKILL_VERSIONS = 10;

/**
 * `skills/.history/<name>/<stamp>.md`, ten deep: what a skill said before an improvement replaced it, readable and
 * copied back by hand. Beside `.archive/`, and as that one is, never read as a skill: it holds no `SKILL.md` of its own.
 */
async function keepPreviousSkill(agentsDir: string, name: string, text: string, now: number = Date.now()): Promise<void> {
  const dir = join(skillsDirFor(agentsDir), ".history", name);
  const kept = () => listDir(dir).filter((entry) => !entry.isDirectory).map((entry) => entry.name).sort();
  // Two in one second are two versions. The later one's name sorts after the first's: `_` comes after the dot.
  const stamp = snapshotStamp(now);
  const last = kept().findLast((file) => file.startsWith(stamp));
  const again = last === undefined ? "" : `_${String(Number(/_(\d+)\.md$/.exec(last)?.[1] ?? 1) + 1).padStart(3, "0")}`;
  await writeTextFileAtomic(join(dir, `${stamp}${again}.md`), text);
  const versions = kept();
  for (const old of versions.slice(0, Math.max(0, versions.length - SKILL_VERSIONS))) removePath(join(dir, old));
}

/**
 * English function words. Frequency, not vocabulary.
 *
 * These are the words English prose cannot avoid — a paragraph is dense with them, and a paragraph
 * of any other language is not. That is what makes the test work in *one* direction for *every*
 * other language, rather than needing a pattern per language.
 */
const ENGLISH =
  /\b(the|of|and|to|in|is|that|it|for|with|as|on|this|be|are|from|by|or|an|a|not|you|your|if|when|which|there|then|do|does|use|can|will|has|have|its|at|into|out|so|but|than|each|any|all|no|only|what|how|why|after|before|while|until|unless|these|those|they|them|their)\b/gi;

/**
 * Below this share of function words, the prose is not English.
 *
 * Measured against the twenty skills on the live box plus samples, not picked. The least
 * function-word-dense *English* skill of a judgeable length scores 14.6%; Spanish prose scores 2.6%
 * and Indonesian 0%. Eight per cent sits 3× above the highest non-English sample and 1.8× below the
 * lowest English one — a wide, empty gap.
 */
const ENGLISH_SHARE = 0.08;

/** Prose the check has to see before it can say anything. Below this, it says nothing. */
const MIN_PROSE_WORDS = 50;

/**
 * Is this skill body written in English?
 *
 * A skill is read by every agent on the daemon and by whoever reviews it next, so it is written in
 * English whatever language the conversation was in. Saying that in the prompt was not enough — a
 * model working in another language all turn writes the skill in that language too, and one sat in
 * the live pool for weeks before anybody noticed.
 *
 * **Positive detection, and that is the whole point.** The first version of this looked for
 * Indonesian, which is backwards: it passes Spanish, Javanese, Japanese and everything else that is
 * also not English. Asking "does this read as English" is one test that covers every language nobody
 * thought of, which is exactly the set that matters.
 *
 * Code is stripped first — a fenced block is not prose, and a shell snippet full of short tokens
 * would drag the ratio around for no reason. A body with too little prose left to measure passes:
 * three lines carry no statistics, and refusing one on a coin flip is worse than letting it reach a
 * human who sees it immediately.
 *
 * Applied to what a **model** produces, never to what a person types. An operator editing a draft in
 * the Workshop may write in any language they like — it is their skill and their call. The rule
 * exists to stop the machine drifting, not to police the human.
 */
export function skillBodyIsEnglish(body: string): boolean {
  const prose = body.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  const words = prose.split(/\s+/).filter(Boolean).length;
  if (words < MIN_PROSE_WORDS) return true;
  return (prose.match(ENGLISH) ?? []).length / words > ENGLISH_SHARE;
}
