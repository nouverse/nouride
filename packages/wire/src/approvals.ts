/**
 * An approval a turn waits on, as the chat and the approvals list show it, and the answers it takes.
 */

import type { ApprovalDecision } from "@nouride/shared";

export type ApprovalPreview =
  | { kind: "new_file"; path: string; lines: number; bytes: number }
  | { kind: "overwrite"; path: string; lines: number; bytes: number; wasLines: number; wasBytes: number }
  | {
      kind: "edit";
      path: string;
      added: number;
      removed: number;
      hunk: { sign: "-" | "+" | " "; text: string }[];
      clipped: boolean;
    }
  | { kind: "command"; command: string; cwd?: string; clipped: boolean; shell?: boolean }
  | { kind: "files"; paths: string[]; clipped: boolean }
  | { kind: "params"; json: string; clipped: boolean };

export interface ApprovalRequest {
  id: string;
  agentId: string;
  chatId: string;
  /** The connection it is asked on: a chat id alone is that chat on every one. */
  gateway: string;
  tool: string;
  params: Record<string, unknown>;
  preview?: ApprovalPreview;
  /** Whether `allow-always` would do anything. A button that is silently downgraded teaches distrust. */
  grantable?: boolean;
  reason?: string;
  /** The entry of the fixed list it was asked under: a `folder` question is its own sentence, said once. */
  hardlineClass?: string;
  requestedAt: number;
  timeoutMs: number;
  /** Not asked in its chat yet: it waits behind the question shown there, one at a time. Answerable here all the same. */
  queued?: boolean;
  /** The connected app it is asked for, by its name. `itself`: the call is the app's own, made as that agent. */
  app?: { name: string; itself?: true };
}

export type { ApprovalDecision };
