/**
 * The install's settings and each agent's own, by their key: what the settings command reads and changes, whose an
 * agent may, and what a person is asked before a change of an agent's.
 *
 * One object for the daemon, made at boot and handed to both sides of the command: the control route that answers it,
 * and the `nouride` tool, which refuses an agent or has a person asked before anything runs.
 */

import type { SettingCommand } from "@nouride/cli-kit";
import { approvedByPerson, type ApprovalRequest } from "@nouride/shared";
import { questionOf, type SettingQuestion } from "./asked.ts";
import { plannedIn, type Planned } from "./change.ts";
import { settingField } from "./fields.ts";
import { readSettings, settingsFile, textOf, type SettingOf, type SettingsRead } from "./read.ts";
import { notTheirs } from "./whose.ts";
import { SETTING_CHANGED, writeSetting, type SettingChange, type WriteDeps } from "./write.ts";

/** What an agent's settings command comes to before anything runs. A reason has no full stop of its own but the question's. */
export type SettingVerdict = { action: "run" } | { action: "refuse"; reason: string } | ({ action: "ask" } & SettingQuestion);

/** An approval as kept: what says whether it was a person's yes, and to what. */
type KeptApproval = Pick<ApprovalRequest, "agentId" | "status" | "tool" | "reason" | "resolvedBy" | "hardlineClass">;

/** The approval an agent's change comes with, as kept: with its id, and where it was asked. */
export type ApprovedChange = KeptApproval & Pick<ApprovalRequest, "id" | "gateway" | "chatId">;

/** A word of the command line itself, or a flag of it. */
const OWN_WORD = /^(config|get|set|reset|--|--agent|--json)$/;

export class SettingKeys {
  constructor(private readonly deps: WriteDeps) {}

  read(of: SettingOf): SettingsRead {
    return readSettings(this.deps, of);
  }

  /** What becomes of this agent's command: read, refused before anybody is asked, or put to a person in these words. */
  verdict(agentId: string, command: SettingCommand): SettingVerdict {
    const theirs = notTheirs(agentId, command, this.deps.config.daemon.orchestrator);
    if (theirs) return { action: "refuse", reason: theirs };
    if (command.action === "get") return { action: "run" };
    const planned = this.planned(command);
    if ("refused" in planned) return { action: "refuse", reason: planned.refused };
    const question = questionOf(agentId, planned.change);
    return "refused" in question ? { action: "refuse", reason: question.refused } : { action: "ask", ...question };
  }

  /**
   * The change made: a person's own, or an agent's (`asker`) on the approval it brings. What the tool checked before it
   * ran the command is checked again here, on the file as it is under its lock: the command is the operator's own, with
   * the operator's token, and this is the last place that knows whose change it is.
   */
  async change(command: SettingCommand, by: { actor: string; asker?: { agentId: string; approval: ApprovedChange | null } }): Promise<SettingChange> {
    const { asker } = by;
    if (!asker) return await writeSetting(this.deps, command, { actor: by.actor }, () => null);
    const { agentId, approval } = asker;
    const theirs = notTheirs(agentId, command, this.deps.config.daemon.orchestrator);
    if (theirs) return { ok: false, refused: "yes", error: theirs };
    const asked = { agentId, approval: approval?.id ?? "", ...(approval ? { gatewayId: approval.gateway, chatId: approval.chatId } : {}) };
    return await writeSetting(this.deps, command, { actor: approval?.resolvedBy ?? by.actor, asked }, (change) => {
      const question = questionOf(agentId, change);
      if ("refused" in question) return question.refused;
      return this.notThisYes(agentId, question, approval) ?? (this.made(asked.approval) ? "That yes was to one change, which has been made: ask again for another" : null);
    });
  }

  /** Whether a change was made on this approval already: looked for in every change the log holds, not the newest alone. */
  private made(approval: string): boolean {
    return this.deps.audit.ofActions([SETTING_CHANGED], Number.MAX_SAFE_INTEGER).some((row) => row.details?.approval === approval);
  }

  /**
   * Why the approval a call carries does not let this agent's change be made; null where it is a person's yes to this
   * very question. The question is made again from the settings as they are now, so a yes to "from 2 to 4" is no yes once
   * somebody has made it 3: half of what the person decided by is gone, and whoever changed it meanwhile decided too.
   */
  notThisYes(agentId: string, question: SettingQuestion, approval: KeptApproval | null): string | null {
    if (!approval || !approvedByPerson(approval) || approval.agentId !== agentId || approval.tool !== "nouride" || approval.hardlineClass !== question.hardlineClass) {
      return "A person says yes to a changed setting first, each time, and nobody has said yes to this one";
    }
    if (approval.reason === question.reason) return null;
    return `The setting has changed since that was asked, so the yes was to something else and nothing was changed. It would now be: ${question.reason} Ask again if it still should be`;
  }

  /**
   * The words of a settings command that a log may not keep: beside a key that takes a secret's name, each that is not
   * the command's own, an agent's or a saved name's. It may be the secret itself, typed where its name belongs.
   */
  unrecordable(words: readonly string[]): ReadonlySet<string> {
    const names = words.some((word) => settingField(word, "install")?.secretRef || settingField(word, "agent")?.secretRef);
    const kept = (word: string) => OWN_WORD.test(word) || Boolean(settingField(word, "install")) || Boolean(this.deps.registry.get(word)) || this.deps.secretSet(word);
    return new Set(names ? words.filter((word) => !kept(word)) : []);
  }

  private planned(command: SettingCommand): Planned {
    const agent = command.agent === undefined ? undefined : this.deps.registry.get(command.agent);
    return plannedIn(this.deps, command, textOf(settingsFile(this.deps, agent)));
  }
}
