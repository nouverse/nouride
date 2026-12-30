/** What a command prints: its own colours, and nothing in others' words that a terminal would act on. */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { aside, DIM, fail, GREEN, RESET, say } from "@nouride/cli-kit";

const spies: { mockRestore(): void }[] = [];
afterEach(() => {
  for (const spy of spies.splice(0)) spy.mockRestore();
});

/** What `run` printed, on either stream. */
function printed(run: () => void): string[] {
  const lines: string[] = [];
  for (const stream of ["log", "error"] as const) spies.push(spyOn(console, stream).mockImplementation((line: string) => void lines.push(line)));
  run();
  return lines;
}

describe("a line for the terminal", () => {
  test("holds the command's own colours, and every other code written out", () => {
    const name = "Mira\r\x1b[2K\x1b]52;c;cm0geA==\x07\x1b[8m\x9b1A";
    const safe = "Mira\\u{d}\\u{1b}[2K\\u{1b}]52;c;cm0geA==\\u{7}\\u{1b}[8m\\u{9b}1A";
    expect(printed(() => say(`${GREEN}✓${RESET} ${name}`))).toEqual([`${GREEN}✓${RESET} ${safe}`]);
    expect(printed(() => aside(name))).toEqual([`${DIM}${safe}${RESET}`]);
  });

  test("a refusal's words and its hint too", () => {
    spies.push(
      spyOn(process, "exit").mockImplementation(() => {
        throw new Error("ended");
      }),
    );
    expect(printed(() => expect(() => fail("no \x1b[2J", "try \x08")).toThrow("ended"))).toEqual(["\x1b[31m✗\x1b[0m no \\u{1b}[2J", "\x1b[90m  try \\u{8}\x1b[0m"]);
  });

  test("keeps its lines, its tabs and every letter", () => {
    const text = "a\tb\r\nc\n\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645 👩‍👩‍👧 é";
    expect(printed(() => say(text))).toEqual([text]);
  });
});
