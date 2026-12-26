/**
 * One setting's change made: its file written, the running daemon brought in line, and a line in the audit log.
 *
 * Worked out again from the file's text under the file's own lock (`change.ts`), so what is written is the change that
 * was asked about, and nothing saved meanwhile is written over. Written as every save is (`config-file.ts`): checked
 * that it loads, with the text before it kept, and followed by the running daemon where the setting is read as it runs.
 * One that is read as the daemon starts is saved for its next start, and reads back as waiting for it.
 */

import type { SettingCommand } from "@nouride/cli-kit";
import type { AgentRegistry } from "@nouride/persona";
import { createLogger } from "@nouride/shared";
import type { SettingRead, SettingValue } from "@nouride/wire";
import type { AuditPort } from "@/commons/audit.store.ts";
import { editDaemonConfig, editPackFile } from "@/modules/config/config-file.ts";
import { plannedIn, settled, type ChangeDeps, type PlannedChange } from "./change.ts";
import { settingField } from "./fields.ts";
import { readerOf, settingsFile, textOf } from "./read.ts";

const log = createLogger("config");

export interface WriteDeps extends ChangeDeps {
  registry: ChangeDeps["registry"] & Pick<AgentRegistry, "reload" | "reloadAll">;
  audit: Pick<AuditPort, "record" | "ofActions">;
  /** An agent's name as it reads it itself, in its IDENTITY.md, made to say what its settings say. */
  nameSaid: (agentId: string) => Promise<void>;
}

/** Who made it, as the audit log keeps it: a person, or an agent and whoever said yes to it. */
export interface MadeBy {
  actor: string;
  /** The agent that asked, and the approval that let it. */
  asked?: { agentId: string; approval: string; gatewayId?: string; chatId?: string };
}

export type SettingChange =
  | { ok: true; setting: SettingRead; was: SettingValue | null; caution?: string }
  /** `change`: the setting does not take it. `yes`: an agent's, with no person's yes to it. `after`: saved, and what comes after a save failed. */
  | { ok: false; refused: "change" | "yes" | "after"; error: string };

/** What an audit row of a change is called. */
export const SETTING_CHANGED = "setting_changed";

/**
 * `command` made. `held` is asked under the lock, with the change as it would be written: why it may not be, or null.
 */
export async function writeSetting(deps: WriteDeps, command: SettingCommand, by: MadeBy, held: (change: PlannedChange) => string | null): Promise<SettingChange> {
  const agent = command.agent === undefined ? undefined : deps.registry.get(command.agent);
  let made: PlannedChange | undefined;
  let refused: "change" | "yes" = "change";
  const edit = (text: string): string | { refused: string } => {
    const planned = plannedIn(deps, command, text);
    if ("refused" in planned) return planned;
    const why = held(planned.change);
    if (why !== null) {
      refused = "yes";
      return { refused: why };
    }
    made = planned.change;
    return planned.change.text;
  };
  const path = settingsFile(deps, agent);
  const field = settingField(command.key, agent ? "agent" : "install");
  const saved = agent
    ? await editPackFile({ path, edit, reload: () => deps.registry.reload(agent.config.id) })
    : // One that waits for a restart is not put into the running daemon, which would then be on half of it.
      await editDaemonConfig(path, field?.live ? deps.config : null, edit);
  if (!saved.ok) return { ok: false, refused, error: saved.error };
  if (!made) return { ok: false, refused, error: "Nothing was saved" };
  record(deps, made, by);
  try {
    if (made.agent !== undefined && made.field.path === "agent.display_name") await deps.nameSaid(made.agent);
    // What the install turns off, each agent loads without.
    if (made.agent === undefined && made.field.path === "skills.off") await deps.registry.reloadAll();
  } catch (err) {
    log.error("a setting was saved and not taken up", { key: made.field.path, error: String(err) });
    return { ok: false, refused: "after", error: `${made.field.path} is saved, but it could not be taken up everywhere: ${err instanceof Error ? err.message : String(err)}` };
  }
  return { ok: true, setting: readerOf(deps, textOf(path), agent ? deps.registry.get(agent.config.id) : undefined)(made.field), was: settled(made.before), ...(made.caution ? { caution: made.caution } : {}) };
}

/** The line that says afterwards who changed what of whose, from what to what, and for an agent's who said yes to it. */
function record(deps: Pick<WriteDeps, "audit">, change: PlannedChange, { actor, asked }: MadeBy): void {
  const whose = change.agent ?? "install";
  const agentId = change.agent ?? asked?.agentId;
  const to = settled(change.after);
  deps.audit.record({
    action: SETTING_CHANGED,
    actor,
    ...(agentId === undefined ? {} : { agentId }),
    ...(asked?.gatewayId ? { gatewayId: asked.gatewayId } : {}),
    ...(asked?.chatId ? { chatId: asked.chatId } : {}),
    details: {
      key: change.field.path,
      whose,
      from: settled(change.before),
      to,
      ...(change.reset ? { reset: true } : {}),
      ...(asked ? { asked_by: asked.agentId, approval: asked.approval } : {}),
    },
  });
  // An agent that asks before nothing is a fact a reader of the log should not have to look for.
  const level = change.field.path.endsWith(".approvals") && to === "trusted" ? "warn" : "info";
  log[level]("a setting was changed by its key", { key: change.field.path, whose, actor, ...(asked ? { asked_by: asked.agentId } : {}) });
}
