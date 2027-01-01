/**
 * An `approvals` row, read as the request a person is shown — the one mapping the gate's every reader goes through —
 * and what of it stays once the request is answered.
 *
 * Out of `approvals.store.ts` because it is a pure function of a row and nothing else: the store decides when a request
 * is asked and answered, and this only says how its stored form reads back.
 */

import { redact } from "@nouride/secrets";
import { commandOf, type ApprovalDecision, type ApprovalPreview, type ApprovalRequest, type ApprovalStatus, type DiffLine, type GatewayName, type HardlineClass } from "@nouride/shared";
import type { KeptExtras } from "./approvals-kept.ts";
import { auditableArgs } from "./audited.ts";

export interface ApprovalRow {
  id: string;
  agent_id: string;
  chat_id: string;
  gateway: string;
  tool: string;
  params: string;
  status: string;
  requested_at: number;
  resolved_at: number | null;
  resolved_by: string | null;
  timeout_ms: number;
  decision: string | null;
  grantable: number;
  auto_coverable: number;
  reason: string | null;
  preview_json: string | null;
  hardline_class: string | null;
  /** What only the asking process knew (076), read by `rowExtras`: of it a request carries who asked for the work, and where. */
  extras_json: string | null;
}

export function toRequest(row: ApprovalRow): ApprovalRequest {
  const { askedBy, folder } = rowExtras(row) ?? {};
  return {
    id: row.id,
    agentId: row.agent_id,
    chatId: row.chat_id,
    gateway: row.gateway as GatewayName,
    tool: row.tool,
    params: safeParams(row.params),
    status: row.status as ApprovalStatus,
    requestedAt: row.requested_at,
    ...(row.resolved_at ? { resolvedAt: row.resolved_at } : {}),
    ...(row.resolved_by ? { resolvedBy: row.resolved_by } : {}),
    ...(askedBy ? { askedBy } : {}),
    ...(folder ? { folder } : {}),
    grantable: row.grantable === 1,
    // Every row has it: 063 filled the ones written before the column existed (0.7.22).
    autoCoverable: row.auto_coverable === 1,
    ...(row.hardline_class ? { hardlineClass: row.hardline_class as HardlineClass } : {}),
    ...(row.reason ? { reason: row.reason } : {}),
    ...(row.decision ? { decision: row.decision as ApprovalDecision } : {}),
    ...(safePreview(row.preview_json) ? { preview: safePreview(row.preview_json)! } : {}),
    timeoutMs: row.timeout_ms,
  };
}

/**
 * What only the process that asked knew about a request, as its row keeps it from the moment it is asked (076): who
 * asked, its turn, the grant `always` writes. Null for a row asked before 0.8.18, or one that cannot be read: such a
 * request is kept without them, as a crash left it before, and `always` on it runs the call once.
 */
export function rowExtras(row: Pick<ApprovalRow, "extras_json">): KeptExtras | null {
  if (!row.extras_json) return null;
  try {
    const value: unknown = JSON.parse(row.extras_json);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as KeptExtras) : null;
  } catch {
    return null;
  }
}

/**
 * What stays of a call on its row once its question is answered, however it was. A person judges a call by its arguments,
 * so they stand there as they came while it waits, a credential among them. After that nobody needs the credential, and
 * the row is kept for months: the arguments become what the audit log has of them, in what the question showed too, and
 * the grant `always` writes goes, with the command in it.
 */
export function answeredForm(row: ApprovalRow): Pick<ApprovalRow, "params" | "preview_json" | "extras_json"> {
  const params = auditableArgs(safeParams(row.params));
  const preview = safePreview(row.preview_json);
  const { grant: _grant, toolGrant: _toolGrant, jobGrant: _jobGrant, ...extras } = rowExtras(row) ?? {};
  return { params: JSON.stringify(params), preview_json: preview ? JSON.stringify(shownAfter(preview, params)) : null, extras_json: JSON.stringify(extras) };
}

/**
 * What the question showed, without a credential. A long command and a call's JSON are cut short there, and half a
 * credential has no shape to know it by: they are cut again from the arguments that have none. The digest a persona
 * change is checked by, after the yes, stays as it is.
 */
function shownAfter(preview: ApprovalPreview, params: Record<string, unknown>): ApprovalPreview {
  switch (preview.kind) {
    case "command": {
      const command = commandOf(params) ?? redact(preview.command).text;
      return { ...preview, command: preview.clipped ? command.slice(0, preview.command.length) : command };
    }
    case "params": {
      const json = JSON.stringify(params);
      return { ...preview, json: preview.clipped ? json.slice(0, preview.json.length) : json };
    }
    case "edit":
      return { ...preview, hunk: linesAfter(preview.hunk) };
    case "files":
      return { ...preview, paths: preview.paths.map((path) => redact(path).text) };
    default:
      return { ...preview, path: redact(preview.path).text };
  }
}

/** An edit's lines, those of one sign read together: a private key stands on many, and none of them alone says it is one. */
function linesAfter(hunk: readonly DiffLine[]): DiffLine[] {
  const together: DiffLine[] = [];
  for (const { sign, text } of hunk) {
    const last = together.at(-1);
    if (last?.sign === sign) last.text += `\n${text}`;
    else together.push({ sign, text });
  }
  return together.flatMap(({ sign, text }) => redact(text).text.split("\n").map((line) => ({ sign, text: line })));
}

/**
 * A stored preview, or undefined.
 *
 * Never throws: a malformed blob means the prompt shows raw parameters, which is the old behaviour and
 * perfectly usable. Failing the whole pending list because one summary is corrupt would take the gate
 * offline over a cosmetic field.
 */
function safePreview(raw: string | null): ApprovalPreview | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as ApprovalPreview;
  } catch {
    return undefined;
  }
}

/**
 * Params are shown to a human in full so they can judge the call (§7.3 SPEC).
 *
 * Unparseable JSON becomes a visible marker rather than an empty object: approving a request
 * whose arguments could not be read would be approving something unknown.
 */
function safeParams(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : { _unreadable: raw };
  } catch {
    return { _unreadable: raw };
  }
}
