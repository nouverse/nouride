/**
 * An external agent's Nouride skills, where its CLI reads its own (0.8.1): each copied into the CLI's skills folder in
 * the agent's profile of it (`skillsDir` on its row — Claude Code's `$CLAUDE_CONFIG_DIR/skills`), read whatever folder
 * the CLI works in, so the Skills tab means the same for it as for any agent. Written as the agent, only when what it should hold changed: when its pack reloads — a skill
 * switched on or off — so a CLI that watches the folder has them before the next message, and before each turn.
 *
 * Only what Nouride put there is Nouride's: the names it copied are kept in `.nouride-skills`, and a skill switched
 * off is removed by that list — a skill the person put in that folder themselves is never touched, and one of Nouride's
 * of the same name is not given.
 */

import { agentCommandsHaveOwnUsers, dirname, join, linkTarget, listDir, namesIn, readFileBytes, readPlainTextFile, runCommand, statFile, writeFileAsAgent } from "@nouride/runtime";
import type { CliRow } from "@nouride/acp";
import { missingToolsFor } from "@nouride/persona";
import { createLogger, type LoadedAgent, type Skill } from "@nouride/shared";
import { profileDirOf } from "./launch.ts";
import { lends } from "./lent-tools.ts";

const log = createLogger("external-agents");

const KEPT = ".nouride-skills";
/** A line a skill: far more than any agent holds. */
const KEPT_MAX_BYTES = 256 * 1024;
/** A skill's folder name: what a CLI shows it as, and nothing a shell or a path could read otherwise. */
const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/**
 * Nouride's tools a CLI has its own of: its files, its shell, the web — and `session`, the same shell (0.8.13: a skill
 * naming it was marked missing on every coding CLI's agent).
 */
const CLI_OWN = new Set(["exec", "read", "write", "edit", "glob", "grep", "session", "web_fetch", "web_search"]);
/**
 * The tools a skill can count on where a coding CLI answers: the CLI's own files, shell and web, and the agent's tools
 * Nouride lends it. Read for the copy, and by the Skills page — which counted an external agent's Nouride toolset, and
 * marked every skill needing `exec` as one it lacked (seen on a live box).
 */
export function toolsOfCli(enabled: readonly string[]): string[] {
  return [...CLI_OWN, ...enabled.filter((name) => lends(name))];
}

/**
 * A tool a coding CLI's agent is never given, neither its own nor lent (`lent-tools.ts`): no built-in is one now, a name no tool has still is. A skill needing one is not copied to the CLI (`syncSkills`), and no pack edit changes that — so the Skills
 * page says so (0.8.13) rather than warning that the agent lacks it and telling the person to add it, which nothing
 * could clear. A tool that is lent and that the agent's pack leaves out is not one of these: switching it on gives it.
 */
export const neverForCli = (tool: string): boolean => !CLI_OWN.has(tool) && !lends(tool);

/** A skill is a few files; one that is not is not copied whole into every agent's folder. */
const MOST_FILES = 200;

/** The skills already said to be somebody's own, by the folder that is there: said when found, not at every copy. */
const saidOwn = new Set<string>();

/** The skills already said to be unreadable, by where their copy goes, each with what it held then. */
const saidUnread = new Map<string, string>();

/**
 * What a skill's folder holds, as its files' count and size and its newest change: a file edited, added or removed
 * anywhere in it changes it. Its `SKILL.md` and folder alone missed an edit to a file in `references/`.
 */
function stampOf(root: string): string {
  let files = 0;
  let bytes = 0;
  let newest = statFile(root)?.mtimeMs ?? 0;
  const walk = (dir: string) => {
    for (const entry of listDir(dir)) {
      if (files > MOST_FILES) return;
      const at = join(dir, entry.name);
      const link = linkTarget(at);
      if (link !== null) {
        files += 1;
        bytes += link.length;
        continue;
      }
      const stat = statFile(at);
      newest = Math.max(newest, stat?.mtimeMs ?? 0);
      if (entry.isDirectory) {
        walk(at);
        continue;
      }
      files += 1;
      bytes += stat?.size ?? 0;
    }
  };
  walk(root);
  return `${files} ${bytes} ${newest}`;
}

/** A skill's files, and its links as links — each by its path inside it. */
interface SkillFiles {
  files: { path: string; data: Uint8Array }[];
  links: { path: string; target: string }[];
}

/**
 * Every file under a skill's folder, by its path inside it — read as the daemon, which can; null where it cannot. A
 * link stays a link: x-twitter-poster links `node_modules/playwright` to the box's own, and read as a file it was a
 * folder, and the whole skill was left out as unreadable (the live box). A link gives the agent nothing its user
 * cannot already read.
 */
async function filesOf(root: string): Promise<SkillFiles | null> {
  const files: SkillFiles["files"] = [];
  const links: SkillFiles["links"] = [];
  const walk = async (dir: string, inside: string): Promise<boolean> => {
    const entries = listDir(dir);
    // One that may not be opened is not an empty one: the copy was made without what is in it.
    if (entries.length === 0 && namesIn(dir) === null) return false;
    for (const entry of entries) {
      const at = join(dir, entry.name);
      const name = inside ? `${inside}/${entry.name}` : entry.name;
      const target = linkTarget(at);
      if (target !== null) {
        links.push({ path: name, target });
        continue;
      }
      if (entry.isDirectory) {
        if (!(await walk(at, name))) return false;
        continue;
      }
      try {
        files.push({ path: name, data: await readFileBytes(at) });
      } catch {
        return false;
      }
      if (files.length > MOST_FILES) return false;
    }
    return true;
  };
  return (await walk(root, "")) && files.length > 0 ? { files, links } : null;
}

/**
 * What the list holds where `failed` could not be read: each keeps the line it had, so its old copy stays and is still
 * Nouride's, and one never copied has none; with no new stamp it is tried again at the next copy. `skipped` names those
 * not yet said for what they hold now.
 */
function notMade(target: string, failed: readonly string[], lines: ReadonlyMap<string, string>, before: ReadonlyMap<string, string>) {
  const held = new Map(lines);
  const skipped = failed.filter((name) => saidUnread.get(join(target, name)) !== lines.get(name));
  for (const name of lines.keys()) if (!failed.includes(name)) saidUnread.delete(join(target, name));
  for (const name of failed) {
    saidUnread.set(join(target, name), lines.get(name)!);
    const old = before.get(name);
    if (old) held.set(name, old);
    else held.delete(name);
  }
  return { skipped, held };
}

/**
 * Copy the agent's skills into its CLI's skills folder in `folder` — its profile; none where the row names no folder. The daemon reads
 * them — a skill's folder is the daemon's, not every agent's to read — and writes them as the agent. Returns the skills
 * it could not read, for the turn to say; `own` is told those not given because somebody's own is in their place.
 *
 * `project` is what the folders in its `skill_roots` bring (`ProjectSkills`): a CLI works in its own folder, not the
 * repository, so it read none of them — its pack named /opt/projects/nouride and the repo's testing skill never reached
 * it (0.8.9). A project skill named like one of the agent's own is left out, as the prompt leaves it out
 * (`skillsInScope`): a repository somebody else writes to does not replace what the operator gave the agent.
 */
export async function syncSkills(agent: LoadedAgent, row: CliRow, folder: string, run: typeof runCommand = runCommand, project: readonly Skill[] = [], own?: (names: string[]) => void): Promise<string[]> {
  if (!row.skillsDir) return [];
  const target = join(folder, row.skillsDir);
  // Not one that needs a tool the CLI neither has nor is lent — one its pack leaves out, or one no CLI is given: it
  // would send the CLI to a tool it cannot call (Nix was given the nouride skill without the tool, on the live box).
  const held = toolsOfCli(agent.config.tools.enabled);
  // Nor one whose folder is gone since the agent loaded: archived by a merge while this copy waited behind an earlier
  // reload's. It is gone, not unreadable — taken out here as the next reload's copy would — and was said as a skill the
  // CLI could not be given (0.8.8, the live box: three approvals, github-pr named for each CLI agent).
  const owned = new Set(agent.skills.map((skill) => skill.name));
  const inScope = [...agent.skills, ...project.filter((skill) => !owned.has(skill.name))];
  const usable = inScope.filter((skill) => SAFE.test(skill.name) && missingToolsFor(skill, held).length === 0 && statFile(dirname(skill.path))?.isDirectory === true);
  // In the agent's folder, which its CLI writes: read only as a plain file (`readPlainTextFile`).
  const kept = readPlainTextFile(join(target, KEPT), KEPT_MAX_BYTES) ?? "";
  const before = new Map(kept.split("\n").map((line) => [line.split(" ")[0] ?? "", line] as const).filter(([name]) => SAFE.test(name)));
  // Something of a name Nouride did not put there is the person's or the CLI's: neither removed nor written into.
  const theirs = new Set(usable.map((skill) => skill.name).filter((name) => !before.has(name) && (linkTarget(join(target, name)) !== null || statFile(join(target, name)) !== null)));
  const found = [...theirs].filter((name) => !saidOwn.has(join(target, name)));
  for (const skill of usable) if (!theirs.has(skill.name)) saidOwn.delete(join(target, skill.name));
  for (const name of found) saidOwn.add(join(target, name));
  if (found.length > 0) {
    log.warn("an external agent's CLI has its own skills of these names: Nouride's are not given", { agent_id: agent.config.id, skills: found });
    own?.(found);
  }
  const skills = usable.filter((skill) => !theirs.has(skill.name));
  // What it should hold, with what each source holds: unchanged, nothing is written.
  const lines = new Map(skills.map((skill) => [skill.name, `${skill.name} ${stampOf(dirname(skill.path))}`]));
  const wanted = [...lines.values()].sort();
  if (kept === `${wanted.join("\n")}\n`) return [];
  // Only what changed is touched: a skill taken out and written again was missing meanwhile, to a CLI watching the folder.
  const changed = skills.filter((skill) => before.get(skill.name) !== lines.get(skill.name));
  const copied = await Promise.all(changed.map(async (skill) => ({ name: skill.name, files: await filesOf(dirname(skill.path)) })));
  const made = copied.filter((skill) => skill.files !== null);
  const { skipped, held: stays } = notMade(target, copied.filter((skill) => !skill.files).map((skill) => skill.name), lines, before);
  const gone = [...[...before.keys()].filter((name) => !lines.has(name)), ...made.map((skill) => skill.name)];
  const list = `${[...stays.values()].sort().join("\n")}\n`;
  // Nothing to take out or make, and the list reads so already: a skill that fails every time costs no run a turn.
  if (gone.length === 0 && kept === list) return skipped;
  const entries = made.flatMap((skill) => [...(skill.files?.files ?? []), ...(skill.files?.links ?? [])].map((entry) => `${skill.name}/${entry.path}`));
  const dirs = [...made.map((skill) => skill.name), ...entries.map(dirname)];
  const links = made.flatMap((skill) => (skill.files?.links ?? []).flatMap((link) => [`${skill.name}/${link.path}`, link.target]));
  // Named as Nouride's before any is made, without its stamp: a daemon stopped halfway left copies no list named, taken
  // for the person's own from then on. The next run copies them again.
  const touched = new Set(gone);
  const pending = [...new Set([...before.keys(), ...gone])].map((name) => (touched.has(name) ? name : before.get(name)));
  // Old copies out, folders made and links made, as the agent, in one step: paths are arguments, never spliced in.
  const script = [
    "set -e",
    'target="$1"; shift',
    'mkdir -p "$target"',
    `cat > "$target/${KEPT}.new"; mv -f "$target/${KEPT}.new" "$target/${KEPT}"`,
    'while [ "$1" != "--" ]; do rm -rf "$target/$1"; shift; done; shift',
    'while [ "$1" != "--" ]; do mkdir -p "$target/$1"; shift; done; shift',
    'while [ "$#" -gt 1 ]; do ln -sfn "$2" "$target/$1"; shift 2; done',
  ].join("\n");
  const out = await run(["sh", "-c", script, "nouride-skills", target, ...gone, "--", ...new Set(dirs), "--", ...links], { cwd: folder, env: { PATH: "/usr/bin:/bin" }, timeoutMs: 30_000, maxOutputBytes: 4096, agent: agent.config.id, stdin: `${pending.join("\n")}\n` });
  if (out.exitCode !== 0) throw new Error(`could not make its skills folder: ${out.stderr.trim() || `exit ${out.exitCode}`}`);
  for (const skill of made) for (const file of skill.files?.files ?? []) await writeFileAsAgent(agent.config.id, join(target, skill.name, file.path), file.data);
  await writeFileAsAgent(agent.config.id, join(target, KEPT), list);
  return skipped;
}

/** What the copies ask of the service that runs the CLIs. */
export interface SkillsHost {
  /** The agent's own folder. */
  privateDir(agentId: string): string;
  /** Its account's sign-in was given to that folder, which is then the HOME its CLI starts with (`launchFor`). */
  given(agent: LoadedAgent, row: CliRow): boolean;
  /** What the folders in its `skill_roots` bring, read now. */
  projectSkills?: ((agent: LoadedAgent) => Promise<Skill[]>) | undefined;
}

/**
 * Each agent's skills where its CLI reads them, and whether they reach it at all. Its copies run one at a time: a
 * reload's and a turn's together would each remove what the other was writing. Each waits for the one before it, failed
 * or not.
 */
export class CliSkills {
  private readonly last = new Map<string, Promise<string[]>>();

  constructor(private readonly host: SkillsHost) {}

  /**
   * Where the agent's CLI keeps its own skills: under its profile folder, or under its HOME where it has none. That
   * HOME is the agent's folder where agents are their own users, and where its account's sign-in was given to the
   * folder. Otherwise it is the one every agent shares with the daemon, on a Mac the person's own: null, and nothing
   * of one agent's is written where every agent's CLI, and the person's own copy of it, would read it.
   */
  home(agent: LoadedAgent, row: CliRow): string | null {
    const folder = this.host.privateDir(agent.config.id);
    if (row.profileEnv) return profileDirOf(folder, row.id, agent.config.external?.profile ?? "default");
    return agentCommandsHaveOwnUsers() || this.host.given(agent, row) ? folder : null;
  }

  /**
   * Whether the agent's Nouride skills reach its CLI, and where they do not, whether an account would bring them: its
   * Skills tab says which. `account`: the CLI reads its skills from a HOME every agent shares, and signed in as an
   * account on the Models page it is given the agent's folder as its HOME.
   */
  reach(agent: LoadedAgent, row: CliRow | undefined): { reach: boolean; account?: true } {
    if (!row?.skillsDir) return { reach: false };
    return this.home(agent, row) === null ? { reach: false, account: true } : { reach: true };
  }

  /** The agent's skills copied where its CLI reads them: the ones that could not be read, for the turn to say. */
  sync(agent: LoadedAgent, row: CliRow, own?: (names: string[]) => void): Promise<string[]> {
    const copy = async (): Promise<string[]> => {
      const home = this.home(agent, row);
      if (home === null) return [];
      // Read at each copy, as the prompt reads them at each turn: a SKILL.md added to the repository reaches the next one.
      const project = await (this.host.projectSkills?.(agent) ?? Promise.resolve([])).catch(() => [] as Skill[]);
      return syncSkills(agent, row, home, undefined, project, own);
    };
    const next = (this.last.get(agent.config.id) ?? Promise.resolve([])).catch(() => []).then(copy);
    this.last.set(agent.config.id, next);
    return next;
  }

  /**
   * A pack reloaded — a skill switched on or off on the Skills tab is one — and its skills copied now, so a CLI that
   * watches its skills folder (Claude Code does) has them before the next message rather than as it arrives.
   */
  reloaded(agent: LoadedAgent, row: CliRow | undefined): void {
    const home = row?.skillsDir ? this.home(agent, row) : null;
    // A profile not made yet — an agent that has not answered — gets its skills at its first message.
    if (!row || home === null || statFile(home)?.isDirectory !== true) return;
    void this.sync(agent, row)
      .then((skipped) => skipped.length > 0 && log.warn("could not read some skills to give an external agent's CLI", { agent_id: agent.config.id, skills: skipped }))
      .catch((err: unknown) => log.warn("could not copy an external agent's skills to its CLI", { agent_id: agent.config.id, error: String(err) }));
  }
}
