/** An app's settings changed in place: everything that is not ours keeps every byte (`src/program/hooks-text.ts`). */

import { describe, expect, test } from "bun:test";
import { emptyIn, readable, withHooks, withoutHooks } from "../src/program/hooks-text.ts";

const mine = (event: string) => ({ event, entry: { hooks: [{ type: "command", command: `sh '/home/me/.claude/nouride/hook.sh' ${event}`, timeout: 5 }] } });
const ENTRIES = ["SessionStart", "Stop"].map(mine);
const isMine = (hook: unknown) => JSON.stringify(hook).includes("/nouride/hook.sh");

describe("hooks put into a settings file", () => {
  test("stand after what is there, laid out as it is, and leave the text as it was once taken out", () => {
    const text = '{\n\t"model": "opus",\n\t"hooks": {\n\t\t"Stop": [\n\t\t\t{ "matcher": "", "hooks": [ {"type":"command",   "command":"say \\"done\\", ]"} ] }\n\t\t]\n\t},\n\t"env": {"A": "1"}\n}\n';
    const put = withHooks(text, ENTRIES);
    expect(put).toBe(
      '{\n\t"model": "opus",\n\t"hooks": {\n\t\t"Stop": [\n\t\t\t{ "matcher": "", "hooks": [ {"type":"command",   "command":"say \\"done\\", ]"} ] },\n' +
        '\t\t\t{\n\t\t\t\t"hooks": [\n\t\t\t\t\t{\n\t\t\t\t\t\t"type": "command",\n\t\t\t\t\t\t"command": "sh \'/home/me/.claude/nouride/hook.sh\' Stop",\n\t\t\t\t\t\t"timeout": 5\n\t\t\t\t\t}\n\t\t\t\t]\n\t\t\t}\n\t\t],\n' +
        '\t\t"SessionStart": [\n\t\t\t{\n\t\t\t\t"hooks": [\n\t\t\t\t\t{\n\t\t\t\t\t\t"type": "command",\n\t\t\t\t\t\t"command": "sh \'/home/me/.claude/nouride/hook.sh\' SessionStart",\n\t\t\t\t\t\t"timeout": 5\n\t\t\t\t\t}\n\t\t\t\t]\n\t\t\t}\n\t\t]\n' +
        '\t},\n\t"env": {"A": "1"}\n}\n',
    );
    expect(withoutHooks(put, isMine)).toBe(text);
  });

  test("go into a file with no hooks, on one line, or with nothing in it", () => {
    for (const text of ['{\n  "model": "opus"\n}\n', '{"model":"opus"}', '{ "a": [ ], "b": {"c": null} , "d": -1.5e3 }', "{}", '\n{\n    "a": 1,\n\n    "b": 2\n}']) {
      const put = withHooks(text, ENTRIES);
      expect(JSON.parse(put)).toEqual({ ...JSON.parse(text), hooks: { SessionStart: [ENTRIES[0]!.entry], Stop: [ENTRIES[1]!.entry] } });
      expect(withoutHooks(put, isMine)).toBe(text);
    }
    expect(withHooks("{}\n", [mine("Stop")])).toBe('{\n  "hooks": {\n    "Stop": [\n      {\n        "hooks": [\n          {\n            "type": "command",\n            "command": "sh \'/home/me/.claude/nouride/hook.sh\' Stop",\n            "timeout": 5\n          }\n        ]\n      }\n    ]\n  }\n}\n');
  });

  test("taken out leave a hook somebody put beside one of them, and the group it is in", () => {
    const put = withHooks("{}", ENTRIES);
    const theirs = '{ "type": "command", "command": "notify" }';
    const beside = put.replace('"timeout": 5\n          }\n        ]\n      }\n    ],', `"timeout": 5\n          },\n          ${theirs}\n        ]\n      }\n    ],`);
    expect(beside).not.toBe(put);
    const out = withoutHooks(beside, isMine);
    expect(out).toContain(theirs);
    expect(JSON.parse(out)).toEqual({ hooks: { SessionStart: [{ hooks: [JSON.parse(theirs)] }] } });
  });

  test("taken out leave what had nothing in it before them, as it was written, and nothing that is theirs alone", () => {
    const text = '{"hooks": { "Stop": [ ], "PreToolUse": [\n] }, "a": []}';
    expect(emptyIn(text)).toEqual({ "hooks.Stop": "[ ]", "hooks.PreToolUse": "[\n]" });
    const put = withHooks(text, ENTRIES);
    expect(withoutHooks(put, isMine, emptyIn(text))).toBe(text);
    expect(JSON.parse(withoutHooks(put, isMine))).toEqual({ hooks: { PreToolUse: [] }, a: [] });
    expect([emptyIn('{"hooks":{\t}}'), emptyIn("{}"), emptyIn('{"hooks":{"Stop":[{"hooks":[]}]}}')]).toEqual([{ hooks: "{\t}" }, {}, {}]);
  });

  test("of two alike the last name counts, as whoever reads the file has it", () => {
    const text = '{"hooks":{"Stop":[]},"hooks":{"Stop":[{"hooks":[]}]}}';
    expect(JSON.parse(withHooks(text, [mine("Stop")]))).toEqual({ hooks: { Stop: [{ hooks: [] }, mine("Stop").entry] } });
  });

  test("a file that is none is not changed", () => {
    for (const text of ["", "{", "[]", "null", '"hooks"', '{"hooks":[]}', '{"hooks":{"Stop":{}}}', '{"hooks":null}', '{ // mine\n "a": 1 }', '{"a":1,}']) expect(readable(text)).toBe(false);
    for (const text of ["{}", '{"hooks":{}}', '{"hooks":{"Stop":[]}}', '{"model":"opus"}']) expect(readable(text)).toBe(true);
  });
});

/** A made-up settings file: any value under any name, spaces anywhere JSON has them, other programs' hooks among it. */
function madeUp(seed: number): { text: string; theirs: string[] } {
  let state = seed;
  const upTo = (n: number) => ((state = (Math.imul(state, 1103515245) + 12345) >>> 0) >>> 8) % n;
  const pick = <T>(from: readonly T[]): T => from[upTo(from.length)]!;
  const gaps = pick([["", " "], ["\n  ", " "], ["\n\t", ""], ["", "", " ", "\n", "\r\n    ", "\t"]]);
  const gap = () => pick(gaps);
  const word = () => JSON.stringify(pick(["a", "hooks", "Stop", 'q"uo\\te', "{[,:]}", "é ✓ 🦊", "", "\\", "line\nbreak"]));
  const list = (items: string[], open: string, close: string) => `${open}${gap()}${items.join(`${gap()},${gap()}`)}${gap()}${close}`;
  const value = (depth: number): string => {
    const kind = upTo(depth > 2 ? 4 : 6);
    if (kind < 2) return word();
    if (kind === 2) return pick(["0", "-1.5e3", "true", "false", "null"]);
    if (kind === 3) return pick(["[]", "{}", "[ ]", "{\n}"]);
    const many = Array.from({ length: 1 + upTo(3) }, () => value(depth + 1));
    return kind === 4 ? list(many, "[", "]") : list(many.map((one, n) => `"k${n}"${gap()}:${gap()}${one}`), "{", "}");
  };
  const theirs: string[] = [];
  const hook = () => {
    theirs.push(list([`"type"${gap()}:${gap()}"command"`, `"command"${gap()}:${gap()}${word()}`], "{", "}"));
    return theirs.at(-1)!;
  };
  const group = () => list([...(upTo(2) ? [`"matcher":${gap()}${word()}`] : []), `"hooks"${gap()}:${list([hook(), ...(upTo(2) ? [hook()] : [])], "[", "]")}`], "{", "}");
  const groups = () => (upTo(4) ? list([group(), ...(upTo(2) ? [group()] : [])], "[", "]") : `[${gap()}]`);
  const events = ["SessionStart", "Stop", "PreToolUse"].filter(() => upTo(2)).map((event) => `"${event}"${gap()}:${gap()}${groups()}`);
  const hooks = events.length ? [list(events, "{", "}")] : upTo(2) ? [`{${gap()}}`] : [];
  const entries = [...Array.from({ length: upTo(3) }, (_, n) => `"x${n}"${gap()}:${gap()}${value(0)}`), ...hooks.map((all) => `"hooks"${gap()}:${gap()}${all}`), ...(upTo(2) ? [`"last":${value(0)}`] : [])];
  return { text: `${gap()}${entries.length ? list(entries, "{", "}") : "{}"}${gap()}`, theirs };
}

test("whatever a settings file looks like, ours goes in and out and nothing else moves", () => {
  for (let seed = 1; seed <= 3_000; seed += 1) {
    const { text, theirs } = madeUp(seed);
    const before = JSON.parse(text) as { hooks?: Record<string, unknown[]> };
    expect(readable(text)).toBe(true);
    const put = withHooks(text, ENTRIES);
    const after = JSON.parse(put) as { hooks: Record<string, unknown[]> };
    expect(after.hooks).toEqual({ ...before.hooks, SessionStart: [...(before.hooks?.SessionStart ?? []), ENTRIES[0]!.entry], Stop: [...(before.hooks?.Stop ?? []), ENTRIES[1]!.entry] });
    expect({ ...after, hooks: null }).toEqual({ ...before, hooks: null });
    let at = 0;
    for (const hook of theirs) at = put.indexOf(hook, at) + 1 || Number.NaN;
    expect(at).not.toBeNaN();
    expect(withoutHooks(put, isMine, emptyIn(text))).toBe(text);
  }
});
