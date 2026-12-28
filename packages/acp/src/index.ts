/**
 * `@nouride/acp` — the Agent Client Protocol (protocol version 1), both ways.
 *
 * - `protocol.ts` — the wire format: JSON-RPC framing and the ACP shapes used. Pure, no I/O.
 * - `peer.ts` — one connection, both directions: calls matched to answers by id, the peer's calls answered, timeouts,
 *   every waiting call failed when the peer is gone.
 * - `client.ts` — Nouride driving a coding CLI (an external agent): handshake, sessions, a prompt and its updates, a
 *   cancel, and the permission the agent asks for, answered by the caller.
 * - `server.ts` — Nouride's agents served to an editor that speaks ACP.
 * - `clis/` — the built-in coding CLIs, one file each, all of one shape (`clis/row.ts`): how each is started, signed in,
 *   pointed at a profile, and how its account's use is read.
 * - `versions.ts` — where a CLI's version stands against the versions this Nouride was tested with.
 * - `handshake.ts` — what a CLI's handshake lacks of what Nouride uses, read after an update and each week in CI.
 *
 * Nothing here starts a process or knows the daemon: a caller feeds lines in and says when the peer ended, which is
 * what keeps the protocol testable against an in-memory peer, and the package usable by another tool.
 */

export {
  BUILT_IN_CLIS,
  endsTurn,
  helpersUpdate,
  modeIn,
  modesOf,
  sandboxSaid,
  type CliPreset,
  type CliRow,
  type CliUse,
  sessionMeta,
  timeOf,
  type OthersFolders,
  type SaidHelpers,
  type UseLimit,
  type UseReader,
  type UseToken,
  type UseWindow,
} from "./clis/index.ts";
export { cliStanding, steersByPrompt, type CliOut, type CliStanding, type CliVersionView } from "./versions.ts";
export { cliPart, partsNamed, underMinimum, type CliPart, type CliPartKind } from "./parts.ts";
export { handshakeProblem } from "./handshake.ts";
export { AcpClient, type AcpClientOptions } from "./client.ts";
export { AcpServer, authRequired, type AcpAgentHandlers, type AcpServerOptions, type SessionChannel, type Speaker } from "./server.ts";
export { AcpError, type LineTransport } from "./peer.ts";
export {
  AUTH_REQUIRED,
  INTERNAL_ERROR,
  INVALID_PARAMS,
  RESOURCE_NOT_FOUND,
  blockText,
  steeringOffered,
  type AuthMethod,
  type ContentBlock,
  type InitializeResult,
  type McpServer,
  type NewSessionResult,
  type PermissionOption,
  type PermissionOutcome,
  type PlanEntry,
  type RequestPermissionParams,
  type SessionConfigOption,
  type SessionMode,
  type SessionOptions,
  type SessionUpdate,
  type SteerOutcome,
  type StopReason,
  type PromptAnswer,
  type PromptUsage,
  type ToolCall,
  type ToolCallContent,
  type ToolKind,
} from "./protocol.ts";
