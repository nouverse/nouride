/**
 * The bench of a connected app's own calls (`app-bench.ts`): its agents hold the real `exec`, `nouride` and
 * `secret_save`, so a command is run, a yes is waited for and a value is handed over as in a daemon. What those reach is
 * stood in for: Nouride's command line by a script that says what it was given, and what is saved by a map.
 *
 * Commands run here as whoever runs the tests, so Mira is an admin: on such an install running one is an admin's app's.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ApprovalLevel, ApprovalRequest } from "@nouride/shared";
import type { SettingsAsked } from "@/modules/tools/builtins/setting-asked.ts";
import type { ChildEnv } from "@/modules/tools/exec-secrets.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { eventually, tempDir } from "../helpers.ts";
import { type Answer, type AppBench, appBench } from "./app-bench.ts";

/** What it was run with, whom it runs for, whose yes it brings, and how long what it was fed is: never what that says. */
const COMMAND_LINE =
  '#!/bin/sh\necho "ran: $*"\necho "as: $NOURIDE_AGENT_ID"\n[ -z "$NOURIDE_APPROVAL_ID" ] || echo "on: $NOURIDE_APPROVAL_ID"\nfed=$(cat)\n[ -z "$fed" ] || echo "fed ${#fed} characters"\n';

/** A pack that holds these tools and nothing else. */
export const holding = (tools: readonly string[], more = ""): string => `${more}[llm]\nprovider = "test"\n\n[tools]\nenabled = ${JSON.stringify(tools)}\n`;
export const CALLED = ["exec", "nouride", "secret_save"] as const;

type Given = NonNullable<Parameters<typeof appBench>[0]> & {
  /** Nobody is asked unless a test is about being asked. */
  level?: ApprovalLevel;
  /** What is saved and handed to the agents' commands, by its variable. `bound`: for some commands alone, so each asks. */
  saves?: { handed: Record<string, string>; bound?: true };
  /** The settings by their key, where a test changes one: with none the command line reads and changes none. */
  byKey?: SettingsAsked;
};

export interface CallsBench extends AppBench {
  /** What was kept, by its name. */
  kept: Map<string, { value: string; actor: string; fields?: unknown }>;
  /** Whose commands were given which secret. */
  bound: [agent: string, secret: string][];
  /** The question that waits now, once there is one. */
  asked: (but?: readonly string[]) => Promise<ApprovalRequest>;
  /** A command an app runs, as nova unless said otherwise. */
  run: (value: string, command: string, more?: Record<string, unknown>, init?: RequestInit) => Promise<Answer>;
}

export async function callsBench({ level = "trusted", saves = { handed: {} }, byKey, ...given }: Given = {}): Promise<CallsBench> {
  const installDir = tempDir("app-calls");
  const command = join(installDir, "nouride");
  writeFileSync(command, COMMAND_LINE, { mode: 0o755 });
  const kept: CallsBench["kept"] = new Map();
  const bound: CallsBench["bound"] = [];
  const names = Object.keys(saves.handed).map((name) => name.toLowerCase());
  const childEnv: ChildEnv = Object.assign(() => ({ ...saves.handed }), { forCommand: () => ({ env: { ...saves.handed }, secrets: names, bound: saves.bound ? names : [] }) });
  const b = await appBench({
    agentToml: holding(CALLED),
    ...given,
    configure: async (config, db) => {
      config.security.approvals = level;
      await given.configure?.(config, db);
    },
    tools: ({ bench, held, audit, gate, grants }) =>
      createBuiltinTools({
        security: bench.config.security,
        heldSecrets: held,
        childEnv,
        audit,
        liveGrants: (agentId) => grants.liveKeys(agentId),
        nourideCli: { installDir, command, approval: (id) => gate.get(id), ...(byKey ? { settings: byKey } : {}) },
        // An app's call is never one that goes on without it.
        startJob: () => {
          throw new Error("a job was started");
        },
        secretKeeping: {
          has: (name) => kept.has(name),
          keep: async ({ name, value, actor, fields }) => (kept.set(name, { value, actor, ...(fields ? { fields } : {}) }), { ok: true, restartRequired: false }),
          changeFields: async () => ({ ok: true, restartRequired: false, fields: {} }),
          bind: async (agentId, name) => (bound.push([agentId, name]), { ok: true, changed: true }),
        },
      }),
    deps: async (made) => ({ childEnv, ...(typeof given.deps === "function" ? await given.deps(made) : given.deps) }),
  });
  b.accounts.set("usr_mira", { role: "admin" });
  return {
    ...b,
    kept,
    bound,
    asked: async (but = []) => {
      const next = () => b.gate.pending().find(({ id }) => !but.includes(id));
      await eventually(() => next() !== undefined, 4_000, "a question");
      return next()!;
    },
    run: (value, line, more = {}, init) => b.call(value, "command_run", { agent: "nova", command: line, ...more }, init),
  };
}
