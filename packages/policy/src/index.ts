/**
 * `@nouride/policy` — the exec permission decision layer.
 *
 * Pure: no filesystem, no database, no clock. The daemon supplies the policy, the grants it
 * holds and whether a human is reachable; this package answers run / ask / refuse. Splitting it
 * out is what makes the permission model testable without booting anything, and it is the piece
 * a second Nouverse tool could reuse without dragging the daemon along.
 */

export { findBlocked } from "./blocked.ts";
export { decideExec, everydayCommand, resolveDecision, type DecideInput } from "./decide.ts";
export { commandSegments, looseSegments, secretBindingWarnings, secretsFor, type SecretBinding } from "./exec-secrets.ts";
export { sendDestinations, sendsOverNetwork } from "./network-send.ts";
export { askedAtEveryLevel, autoApprovable, type HardlineVerdict } from "./class-levels.ts";
export {
  classifyHardline,
  classifyOnHost,
  classifyOwnState,
  credentialPath,
  holdsCredential,
  HARDLINE_SUMMARY,
  HARDLINE_EXEMPTIONS,
  SCRATCHPAD_DIRNAME,
} from "./hardline.ts";
export { shellCommands, shellFile, shellScript } from "./shell-commands.ts";
export { launchedScript, scriptParts, type ScriptPart } from "./shell-segments.ts";
export { ownCliIn } from "./own-cli.ts";
export { anothersFolder, anothersFolderSaid, type OwnFolders } from "./private-folders.ts";
export { completesTo, ownSecretReached, type OwnSecrets, type SecretReached } from "./own-secrets.ts";
export { commandsSeen, innermost } from "./commands-run.ts";
export { behind, filesTold, holdsLine, MOST_FILES, namedInLine, readsInput } from "./files-run.ts";
export { makesSeveral, MOST_PLACES, placedIn, type Placed } from "./places-run.ts";
export {
  execGrantKey,
  toolGrantKey,
  type GrantKeyInput,
  type ToolGrantKeyInput,
} from "./grant-key.ts";
export type { ApprovalDecision, ExecGrant, ExecPolicy, ExecRequest, PolicyAsk, PolicyOutcome } from "./types.ts";
export * from "./approvals.ts";
