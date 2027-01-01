/**
 * Every tool's result masked against the credentials its agent's commands were given, and those sent in its
 * conversation — the masker itself is `@nouride/secrets`' (`mask.ts`), which says why exact values and not shapes.
 *
 * And against every credential the daemon holds itself (0.7.17): the store's values, and what the control token and the
 * files in the credentials directory hold. Never by the first characters of a value alone, and only those worth masking
 * in a conversation, as what leaves the daemon is masked of them (`commons/egress.ts`) — a tool's result is stored as it
 * comes back, so this is where a value printed by a path no guard foresaw stops short of the session's history.
 */

import { maskSecrets, SecretMasker } from "@nouride/secrets";
import { valuesByLine } from "@/commons/output-line.ts";
import type { Tool, ToolContext } from "@nouride/shared";
import { egressValues } from "@/commons/egress.ts";

/** The same tool, with its result masked against the credentials this call could know of before anything sees it. */
export function withSecretMask(tool: Tool, known: (ctx: ToolContext) => Record<string, string>, own?: () => Record<string, string>): Tool {
  return {
    ...tool,
    async execute(args, ctx) {
      const mask = (text: string) => {
        const mine = maskSecrets(text, known(ctx));
        return own ? maskSecrets(mine, egressValues(own()), { whole: true }) : mine;
      };
      // What a running call prints goes to whoever watches the turn: masked against the same values as its result, as a
      // stream, so a value split between two pieces is never half shown.
      const printed = ctx.outputPiece ? streamed(ctx.outputPiece, known(ctx), own ? egressValues(own()) : {}) : null;
      const result = await tool.execute(args, printed ? { ...ctx, outputPiece: printed.piece } : ctx);
      printed?.end();
      const masked = mask(result.content);
      return masked === result.content ? result : { ...result, content: masked };
    },
  };
}

type Stream = "stdout" | "stderr";

/**
 * `said`, handed each piece once masked as a stream against `known` (as a result is) and `own` (whole). A chain of its
 * own for each of the command's streams: with one for both, a value split between two reads of stdout, stderr's output
 * between them, broke the match and the held part went out.
 */
function streamed(said: (piece: string, stream?: Stream) => void, known: Record<string, string>, own: Record<string, string>): { piece: (piece: string, stream?: Stream) => void; end: () => void } {
  const chains = new Map<Stream, { first: SecretMasker; then: SecretMasker }>();
  const chainOf = (stream: Stream) => {
    let chain = chains.get(stream);
    if (!chain) chains.set(stream, (chain = { first: new SecretMasker(valuesByLine(known)), then: new SecretMasker(valuesByLine(own), { whole: true }) }));
    return chain;
  };
  const out = (text: string, stream: Stream) => void (text && said(text, stream));
  return {
    piece: (piece, stream = "stdout") => {
      const { first, then } = chainOf(stream);
      out(then.push(first.push(piece)), stream);
    },
    end: () => {
      for (const [stream, { first, then }] of chains) out(then.push(first.end()) + then.end(), stream);
    },
  };
}
