/**
 * An approval summary, drawn for a terminal.
 *
 * The counterpart to the chat renderer in `notify.ts`: same decision about what matters, different
 * drawing. A terminal gets colour and a diff; a chat bubble gets three lines of markdown.
 *
 * What this replaced: `JSON.stringify(params, null, 2)`, which for a `write` printed the entire file. A
 * 3KB landing page scrolled past three times in one turn and the operator answered `y` without reading
 * any of it — the gate was technically working and practically off.
 */

import { previewHeadline, writtenOnOneLine, writtenOut, type ApprovalPreview, type ApprovalRequest } from "@nouride/shared";
import { BOLD, YELLOW } from "@nouride/cli-kit";

const RESET = "\x1b[0m";
const DIM = "\x1b[90m";
const RED = "\x1b[31m";
const GREEN = "\x1b[32m";

/** A question as `nouride chat` puts it: the tool, why it asks, and what is asked. */
export function renderAsking(request: ApprovalRequest): string[] {
  return [
    `${YELLOW}⚠ approval needed${RESET} ${BOLD}${writtenOnOneLine(request.tool)}${RESET} ${DIM}(${request.id})${RESET}`,
    ...(request.reason ? [`${DIM}  ${writtenOnOneLine(request.reason)}${RESET}`] : []),
    // A summary, not the arguments. Printing a `write`'s content meant a whole file scrolled past and
    // the operator answered without reading it — a gate nobody reads is a gate that is off.
    ...renderPreview(request.preview, request.params),
  ];
}

/**
 * The lines to print for one pending approval.
 *
 * What the call holds is written out (`writtenOut`) before a colour goes round it: a return or an escape sequence in a
 * command erased the line and drew another one for the person to approve.
 *
 * Returns lines rather than printing them so the caller owns output — and so this is testable without
 * capturing stdout, which is the difference between a test that checks the rendering and a test that
 * checks that something was printed.
 */
export function renderPreview(
  preview: ApprovalPreview | undefined,
  params: Record<string, unknown>,
): string[] {
  if (!preview) {
    // No summary: a request stored before previews existed, or parameters with no shape worth
    // summarising. The raw arguments are still better than nothing, but compact — the pretty-printed
    // version is what made this unreadable.
    return [`${DIM}  ${writtenOnOneLine(JSON.stringify(params))}${RESET}`];
  }

  // A script keeps its lines, each set in; a path or a headline of another kind has none of its own.
  const asked = preview.kind === "command" ? writtenOut(previewHeadline(preview)).split("\n") : (preview.kind === "files" ? preview.paths : [previewHeadline(preview)]).map(writtenOnOneLine);
  const lines = asked.map((one) => `  ${one}`);

  if (preview.kind === "edit") {
    lines.push("");
    for (const line of preview.hunk) {
      const colour = line.sign === "-" ? RED : line.sign === "+" ? GREEN : DIM;
      // A line of a file has no break of its own, and keeps the tabs that set it in.
      lines.push(`  ${colour}${line.sign} ${writtenOut(line.text)}${RESET}`);
    }
    if (preview.clipped) lines.push(`${DIM}  … clipped (nouride approvals shows it in full)${RESET}`);
  }

  if (preview.kind === "overwrite") {
    // Said out loud, because it is the one case where approving destroys something and the headline
    // alone reads like any other write.
    lines.push(`${DIM}  the existing file is replaced entirely${RESET}`);
  }

  if (preview.kind === "command" && preview.shell) {
    // The line above looks like one command. It is a shell, and everything after `-c` is a program in
    // its own right — pipes, redirection, chained `&&`. Approving it "always" binds the exact string,
    // but reading it as a single tidy command is how a human skims past the second half.
    lines.push(`${DIM}  this runs a shell: everything after -c is executed${RESET}`);
  }

  if ((preview.kind === "command" || preview.kind === "files" || preview.kind === "params") && preview.clipped) {
    lines.push(`${DIM}  … clipped (nouride approvals shows it in full)${RESET}`);
  }

  return lines;
}
