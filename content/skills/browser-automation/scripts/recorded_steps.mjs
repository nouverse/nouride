#!/usr/bin/env node
// What a person showed in a recorded browser, as steps an agent may read. Playwright's recorder writes every value the
// person typed into its file as it stands, a password among them. This takes each typed value out, prints the steps
// with a number where a value was and the fields that were typed into, keeps those steps beside the recording, and
// deletes the recording. Part of the browser-automation skill (references/virtual-browser.md, step 10).
//
//   node recorded_steps.mjs <the recorder's file>
//
// No typed value is printed or kept. The steps are not a script: a number stands where a value has to come from a
// kept secret, a parameter or the person's own word.

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The calls that put typed text on a page, the text being their first argument. */
const TYPES = /\.(fill|type|pressSequentially)\(\s*(['"`])((?:\\[\s\S]|(?!\2)[^\\])*)\2/g;
/** A typed value this long or longer is also taken out wherever else a step names it (a button the page named after it). */
const NAMED_ELSEWHERE = 3;

/**
 * The steps of a recording made with `codegen --target javascript`, with every typed value replaced: `TYPED_1` where
 * it was typed, `<TYPED_1>` where another step holds the same text. One value typed twice keeps one number.
 */
export function recordedSteps(source) {
  const lines = source.split("\n");
  const from = lines.findIndex((line) => /\b(newContext|launchPersistentContext)\(/.test(line));
  const to = lines.findIndex((line, at) => at > from && /^\s*\/\/ -{5,}\s*$/.test(line));
  if (from < 0 || to < 0) return null;
  const raw = lines.slice(from + 1, to).filter((line) => line.trim() !== "" && !/=\s*await context\.newPage\(\)/.test(line));
  const values = [];
  const typed = [];
  let steps = raw.map((line) =>
    line.replace(TYPES, (_whole, call, _quote, value, at) => {
      let n = values.indexOf(value) + 1;
      if (n === 0) n = values.push(value);
      const into = line.slice(0, at).replace(/^\s*await\s+/, "");
      if (!typed.some((one) => one.n === n && one.into === into)) typed.push({ n, into });
      return `.${call}(TYPED_${n}`;
    }),
  );
  values.forEach((value, at) => {
    if (value.length >= NAMED_ELSEWHERE) steps = steps.map((line) => line.split(value).join(`<TYPED_${at + 1}>`));
  });
  return { steps: steps.map((line) => line.trim()), typed, values: values.length };
}

function main(file) {
  if (!file) {
    console.error("recorded_steps: give it the recorder's file");
    return 2;
  }
  let source;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    console.error(`recorded_steps: no recording at ${file}`);
    return 2;
  }
  const read = recordedSteps(source);
  if (!read) {
    console.error(`recorded_steps: ${file} is not a recording made with --target javascript; it is left as it is, and never opened by hand`);
    return 2;
  }
  const kept = `${file.replace(/\.[^./]+$/, "")}.steps.txt`;
  const text = [
    `RECORDED ${read.steps.length} ${read.steps.length === 1 ? "step" : "steps"}; ${read.values} typed ${read.values === 1 ? "value" : "values"} taken out`,
    ...read.steps.map((line) => `  ${line}`),
    ...(read.typed.length > 0 ? ["TYPED INTO", ...read.typed.map((one) => `  TYPED_${one.n}  ${one.into}`)] : []),
  ].join("\n");
  writeFileSync(kept, `${text}\n`);
  rmSync(file);
  console.log(text);
  console.log(`KEPT ${kept}; the recording is deleted`);
  if (read.typed.length > 0) console.log("Ask the person, for each number: a secret (sent to you as a credential, read from the environment), what changes from run to run (a parameter), or always the same (they tell you). An address is as recorded.");
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv[2]);
