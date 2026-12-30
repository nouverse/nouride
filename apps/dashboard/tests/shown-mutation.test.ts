/**
 * A press sends what the screen shows (`use-shown-mutation.ts`): no mutation in the dashboard takes a function that reads
 * its component's own state through plain `useMutation`, whose function is the render before's for a moment after a new
 * one is drawn. Read from the source, as the forty were found, so a forty-first is refused where it is written.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(import.meta.dir, "..", "src");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** The body of a `mutationFn: () => …` from where it starts, to the comma or bracket that closes it. */
function bodyFrom(source: string, start: number): string {
  let depth = 0;
  for (let at = start; at < source.length; at += 1) {
    const char = source[at]!;
    if ("({[".includes(char)) depth += 1;
    else if (")}]".includes(char)) {
      if (depth === 0) return source.slice(start, at);
      depth -= 1;
    } else if (char === "," && depth === 0) return source.slice(start, at);
  }
  return source.slice(start);
}

/** Each mutation taking no variables whose function reads its component's state, and which hook made it. */
function stateReadingMutations(source: string): { line: number; hook: string; reads: string[] }[] {
  const state = new Set([...source.matchAll(/const \[(\w+), set\w+\] = use(?:State|Kept)/g)].map((match) => match[1]!));
  return [...source.matchAll(/mutationFn: (?:async )?\(\) =>/g)].flatMap((match) => {
    const body = bodyFrom(source, match.index! + match[0].length);
    const reads = [...state].filter((name) => new RegExp(`\\b${name}\\b`).test(body));
    if (reads.length === 0) return [];
    const before = source.slice(0, match.index!);
    const hook = before.lastIndexOf("useShownMutation(") > before.lastIndexOf("useMutation(") ? "useShownMutation" : "useMutation";
    return [{ line: before.split("\n").length, hook, reads }];
  });
}

describe("a press sends what the screen shows", () => {
  test("no mutation reads its component's state through plain useMutation", () => {
    const found = sources(SRC).flatMap((path) =>
      stateReadingMutations(readFileSync(path, "utf8"))
        .filter((one) => one.hook === "useMutation")
        .map((one) => `${relative(SRC, path)}:${one.line} reads ${one.reads.join(", ")}`),
    );
    expect(found).toEqual([]);
  });

  test("the check sees what it refuses, and lets the shown form and a function given its values through", () => {
    const plain = 'const [title, setTitle] = useState("");\nconst save = useMutation({\n  mutationFn: () => api.save(title),\n});';
    expect(stateReadingMutations(plain)).toEqual([{ line: 3, hook: "useMutation", reads: ["title"] }]);
    expect(stateReadingMutations(plain.replace("useMutation(", "useShownMutation("))[0]?.hook).toBe("useShownMutation");
    expect(stateReadingMutations('const [title, setTitle] = useState("");\nconst save = useMutation({ mutationFn: (on: string) => api.save(on) });')).toEqual([]);
    // Those found when it was written, less the ones since given their values: each the shown form.
    const shown = sources(SRC).flatMap((path) => stateReadingMutations(readFileSync(path, "utf8")).filter((one) => one.hook === "useShownMutation"));
    expect(shown.length).toBeGreaterThanOrEqual(37);
  });
});
