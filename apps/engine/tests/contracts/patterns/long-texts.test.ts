/**
 * The readers that look for one word behind another, for a close to an opening or for the end of a run in code, where a
 * pattern of the same meaning took minutes over a long text (`../patterns-grow.test.ts` holds the patterns that are left).
 * Each reads 400,000 characters of what is made to be slow for it: one that looked through the rest of the text from every
 * place would need many seconds here, and one that reads it once needs milliseconds.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyHardline } from "@nouride/policy";
import type { MessageEnvelope } from "@nouride/shared";
import { redactLogText } from "@nouride/shared";
import { parseDuration } from "@/modules/cron/parse.ts";
import { keptPathOf } from "@/modules/llm/context.ts";
import { keepExactValues } from "@/modules/llm/exact-values.ts";
import { extractJson } from "@/modules/llm/json-answer.ts";
import { filesGiven } from "@/modules/mcp-server/given-files.ts";
import { workTextIsEnglish } from "@/modules/memory/english.ts";
import { parseFront } from "@/modules/memory/frontmatter.ts";
import { sectionsOfText, titleOf } from "@/modules/memory/knowledge/sections.ts";
import { factsOf } from "@/modules/memory/profile.ts";
import { undoBlock } from "@/modules/memory/tidy.ts";
import { inert } from "@/modules/pipeline/messages.ts";
import { withQuotedContext } from "@/modules/pipeline/quoted.ts";
import { withHeadline } from "@/modules/setup/identity-headline.ts";
import { hasNotes } from "@/modules/setup/open-agent.ts";
import { isService, shouldAutoBackground, waitSeconds } from "@/modules/tools/builtins/exec-background.ts";
import { writesOwnInstall } from "@/modules/tools/builtins/exec-own-install.ts";
import { reachesOwnCli } from "@/modules/tools/builtins/exec.ts";
import { printedSource } from "@/modules/tools/credential-output.ts";
import { openingOf } from "@/modules/web/control/opening-words.ts";
import { workOf } from "../../wait.ts";

const LENGTH = 400_000;
const MOST_MS = 2_000;

const shell = (line: string): string[] => ["sh", "-c", line];
/** Two messages folded into one, the second an answer to `quote`, looked for by its words. */
const answering = (quote: string, text: string) => withQuotedContext({ text, alsoReplied: [{ replyTo: "1", quotedText: quote, words: "a" }] } as unknown as MessageEnvelope, text);

const install = mkdtempSync(join(tmpdir(), "install-"));
writeFileSync(join(install, "nouride"), "");
afterAll(() => rmSync(install, { recursive: true, force: true }));

/** A reader, and what it is given over and over. */
const READERS: Record<string, [read: (text: string) => unknown, tokens: string[], behind?: string]> = {
  "whether a command goes to the background": [(text) => shouldAutoBackground(shell(text), undefined, true), ["curl ", "curl a|", "bash ", "tar ", "docker compose up ", "sleep 1;"]],
  "whether a command is a service": [(text) => isService(shell(text)), ["docker compose up ", "uvicorn -a "], "-d"],
  "whether a service lets go of the shell": [(text) => isService(shell(`npm run dev; ${text}`)), ["tmux new ", "tmux new -d;", "screen "]],
  "how long a command waits": [(text) => waitSeconds(shell(text)), ["\n", " ", "sleep ", "sleep\n"]],
  "whether a command reaches Nouride's own": [(text) => reachesOwnCli(shell(text), ["/srv/n"]), ["\n", " ", "a;", "(("]],
  "whether a command changes the install": [(text) => writesOwnInstall(["python3", "-c", `${install}/nouride ${text}`], join(install, "bin/nouride")), ["open(", "open('a', ", "open ", "'w"]],
  "what a command would lose": [(text) => classifyHardline(shell(text)), ["a <<E ", "bash <<E ", "<<E\n", "$(", "`", "(", "case a in ", ";;", "eval ", "A=b ", "env ", "sudo ", "ssh a ", "rm ", "'"]],
  "what a command prints": [(text) => printedSource(shell(text)), ["env ", "printenv ", "printenv a ", "env -a ", "kubectl get secret ", "kubectl ", "python3 ", "python3 -a ", "cat <<E\n"]],
  "the words answered to": [(text) => answering("q", `x\n\n${text}`), ["a", "a ", "a\n", "a \n", "\n"]],
  "a long message answered to": [(text) => answering(text, "yes\n\na"), ["a", "\n", "a\n\n", " "]],
  "values that are kept": [(text) => keepExactValues("", text), ["a", "a.", "a-", "/a", "1.", "a:1 ", "a=1.", "0a"]],
  "where an output was kept": [(text) => keptPathOf({ role: "tool", toolCallId: "1", content: `[earlier tool output moved out of context to make room${text}` }), [", kept at ", "; read it with "]],
  "JSON in an answer": [(text) => extractJson(text), ["```", "```json\n", "{", "{\"a\":", " "]],
  "a file handed over": [(text) => filesGiven([{ name: "a.txt", data: `data:${text}` }], 1e9), ["a", "a;", ";base64", ";;", "="]],
  "whether a text is English": [(text) => workTextIsEnglish(text), [")", "“", "„", "«", "`", "- a\n", " ", ","]],
  "a note's front matter": [(text) => parseFront(`---\n${text}`), ["\n", "---\n", " \n", "a: b\n"]],
  "a note behind its front matter": [(text) => parseFront(`---\na: b\n---\n${text}x`), ["\n", " ", " \n"]],
  "facts": [(text) => factsOf(`## Notes\n- ${text}\n`), [" ", "a ", " (", " ([[a", " {", " ([[a]]) "]],
  "a document's headings": [(text) => [titleOf(text, ""), sectionsOfText(text, "")], ["# ", "# a #", "#", "# a\n", " #", "title:"]],
  "the block an undo is read from": [(text) => undoBlock(text), ["```json\n", "```json\n{", "\n```"]],
  "words nobody is called by": [(text) => inert(text), ["<@", "<@a", "@", "@a"]],
  "a headline": [(text) => withHeadline(text, "x"), [" ", "\r", "- ", "*", "\n", "name"]],
  "whether a memory holds notes": [(text) => hasNotes(text), ["<!--", "<!-- a -->", "-->", "\n", "#\n"]],
  "a duration": [(text) => parseDuration(text), ["1", "1 ", "1h", "1h ", "s"]],
  "an opening": [(text) => openingOf(text), ["[", "[a](", "[a](b(", "(", "**", "a ", "|a|\n"]],
  "a line of the log": [(text) => redactLogText(text), ["a", "a+", "a:", "http://a", "a=", "a://b:"]],
};

describe("a long text is read once", () => {
  for (const [name, [read, tokens, end = "\u0001"]] of Object.entries(READERS)) {
    test(name, () => {
      for (const token of tokens) {
        for (const behind of ["", end]) {
          const text = token.repeat(Math.ceil(LENGTH / token.length)) + behind;
          expect({ token, slow: workOf(() => read(text)) > MOST_MS }).toEqual({ token, slow: false });
        }
      }
    });
  }
});
