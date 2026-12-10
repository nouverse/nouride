/**
 * What reaches a mission's chat of the files it hands back, as boot gives it to the missions: those its agent marked
 * to send, through `send_file` in the mission's chat under its agent's own name, and the rule for one never sent.
 */

import { basename, relative } from "@nouride/runtime";
import { createLogger, type Tool, type ToolContext } from "@nouride/shared";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import { albumAndRest } from "@/modules/missions/results.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { trackedIn, worktreeBranch, type AsAgent } from "@/modules/missions/worktree.ts";
import { leftOut } from "@/modules/web/control/system-files.ts";

const log = createLogger("boot.missions");

export function deliveryPorts(o: {
  /** `send_file`, once the tools exist. */
  sendFile: () => Tool | undefined;
  /** The connection its agent speaks on in the mission's chat; null before the pipeline exists. */
  voice: (mission: Mission) => string | null;
  commandContext: (mission: Mission) => ToolContext | null;
  asTheAgent: (agentId: string) => AsAgent;
}): Pick<MissionsDeps, "deliver" | "heldBack"> {
  return {
    deliver: async (mission, marked) => {
      const sendFile = o.sendFile();
      const ctx = o.commandContext(mission);
      const voice = o.voice(mission);
      if (!sendFile || !ctx || !voice) return marked.map((file) => basename(file.path));
      const at = { ...ctx, gatewayId: voice, chatId: mission.chatId };
      // In a worktree of its own, what git tracks is the work on its branch, which the notice names, even
      // marked to send: the code a mission changed was most of what its chat was sent.
      const tracked = worktreeBranch(mission) ? await trackedIn(mission.workdir, marked.map((file) => file.path), o.asTheAgent(mission.agentId)) : new Set<string>();
      if (!tracked) log.warn("git could not say which of a mission's files it tracks, so all of them are sent", { mission: mission.id });
      const files = marked.filter((file) => !tracked?.has(file.path));
      const unsent: string[] = [];
      // Its pictures as one album, each under its own caption; every other file by itself, captioned where its report
      // draws it (`albumAndRest`).
      const { album, alone } = albumAndRest(files);
      if (album.length > 0) {
        const sent = await sendFile.execute({ paths: album.map((file) => file.path), captions: album.map((file) => file.caption) }, at);
        if (sent.isError) unsent.push(...album.map((file) => basename(file.path)));
      }
      for (const file of alone) {
        const sent = await sendFile.execute({ path: file.path, ...(file.caption !== basename(file.path) ? { caption: file.caption } : {}) }, at);
        if (sent.isError) unsent.push(basename(file.path));
      }
      return unsent;
    },
    // A name the files listing hides may hold credentials: named on the page, never sent or served.
    heldBack: (mission, path) => leftOut(relative(mission.workdir, path)),
  };
}
