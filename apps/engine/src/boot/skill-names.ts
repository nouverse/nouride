/**
 * A built-in skill given a new name keeps the switches set on its old one.
 *
 * A skill is switched off for one agent in its pack's `skills.toml`, and for every agent in the daemon's
 * `[skills] off`, both by name. A name the built-in skills no longer have matches nothing: the agent that had the skill
 * off would carry it again under its new name, with nothing anywhere to say why. So a start writes each switch found
 * on an old name over to the new one (`RENAMED_SKILLS`), before the packs load. Afterwards no old name is left to
 * find, which is what makes it once: a switch a person changes later is on the new name and stays as they set it.
 *
 * A skill of the install's own pool that still has the old name is the person's, not the one that was renamed: its
 * switch stays, and the built-in under its new name gets the same answer.
 *
 * A file that cannot be written is said and tried again at the next start; it never stops this one. The copy of a
 * skill in a coding CLI's own folder needs nothing here: it is taken out by the list of what was copied there, as any
 * skill the agent no longer holds is (`external-agents/skills.ts`).
 *
 * The release that deletes old forms deletes this file and its call: an install reaches it through one that ran this.
 */

import { parseSkillStates, RENAMED_SKILLS, renderSkillStates, SKILL_STATES_FILE, skillsDirFor, underNewNames, type RawSkillStates } from "@nouride/persona";
import { dirExists, join, listDir, parseToml, statFile } from "@nouride/runtime";
import { createLogger, type GlobalConfig } from "@nouride/shared";
import { editDaemonConfig, editPackFile } from "@/modules/config/config-file.ts";
import { upsertTomlTable } from "@/modules/config/edit.ts";

const log = createLogger("daemon");

/** Bring every switch on an old name forward. Answers the agents whose file was written, and whether the daemon's was. */
export async function carryRenamedSkills(input: { agentsDir: string; configPath: string; config: GlobalConfig }): Promise<{ agents: string[]; everyone: boolean }> {
  const pool = skillsDirFor(input.agentsDir);
  const kept = Object.keys(RENAMED_SKILLS).filter((old) => dirExists(join(pool, old)));
  const agents: string[] = [];
  for (const { name } of dirExists(input.agentsDir) ? listDir(input.agentsDir).filter((entry) => entry.isDirectory) : []) {
    const path = join(input.agentsDir, name, SKILL_STATES_FILE);
    if (statFile(path)?.isDirectory !== false) continue;
    const edit = (text: string) => {
      const states = parseSkillStates(text.trim() ? parseToml<RawSkillStates>(text) : null, path);
      const next = underNewNames(states, kept);
      // The file as it is where nothing moved: written again it would lose nothing, and change its date for nothing.
      return Object.keys(next).length === Object.keys(states).length && Object.keys(states).every((skill) => skill in next) ? text : renderSkillStates(next);
    };
    // A file that cannot be read and a folder that cannot be written in both throw from here: caught, so one agent's pack never stops the start.
    const saved = await editPackFile({ path, edit, backup: false, reload: async () => {} }).catch((err: unknown) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));
    if (saved.ok && saved.changed) agents.push(name);
    if (!saved.ok) log.warn("could not write an agent's switch for a renamed skill: the skill is on for it under its new name until its skills.toml can be written", { agent: name, error: saved.error });
  }

  const off = input.config.skills.off;
  const renamed = [...new Set(off.flatMap((skill) => (skill in RENAMED_SKILLS ? [RENAMED_SKILLS[skill] as string, ...(kept.includes(skill) ? [skill] : [])] : [skill])))].sort();
  let everyone = false;
  if (off.some((skill) => skill in RENAMED_SKILLS) && renamed.join("\n") !== [...off].sort().join("\n")) {
    const saved = await editDaemonConfig(input.configPath, input.config, (source) => upsertTomlTable(source, "skills", { off: renamed }));
    everyone = saved.ok && saved.changed;
    if (!saved.ok) log.warn("could not write [skills] off for a renamed skill: the skill is on under its new name until config.toml can be written", { error: saved.error });
  }
  if (agents.length > 0 || everyone) log.info("a built-in skill has a new name: the switches set on its old one were written over to it", { renamed: RENAMED_SKILLS, agents, ...(everyone ? { everyone: renamed } : {}) });
  return { agents, everyone };
}
