/**
 * What a file of an agent's folders is checked with before it leaves them, whichever way it goes: into this chat, carried
 * to another, sent as a mission's report, or given to a mission. One set, so no way out checks less than the next.
 */

import type { GlobalConfig } from "@nouride/shared";
import type { FileChecks } from "@/modules/tools/builtins/local-file.ts";
import { everyDaemonValue } from "@/modules/tools/credential-files.ts";
import type { Stores } from "./stores.ts";

/** What the checks read of the stores. */
export type FileCheckStores = Pick<Stores, "secrets" | "childEnv"> & Partial<Pick<Stores, "heldSecrets" | "ownSecrets">>;

export function fileChecksFor(config: GlobalConfig, stores: FileCheckStores): FileChecks {
  const { secrets, childEnv, ownSecrets, heldSecrets } = stores;
  return {
    // The same knob that bounds what this install accepts. "How big a file this daemon moves" is
    // one question, and two numbers would drift until one of them was wrong.
    maxBytes: config.attachments.maxSizeMb * 1024 * 1024,
    // So a file holding one of the agent's credentials, or one of the daemon's own, is refused rather than posted unmasked.
    childEnv,
    daemonValues: everyDaemonValue(() => secrets.knownValues(), ownSecrets, heldSecrets),
  };
}
