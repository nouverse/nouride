/** The checks a form's box holds, one command a line, blanks dropped: for a mission, a draft and an automation's step. */
export function checksIn(text: string): string[] {
  return text.split("\n").map((line) => line.trim()).filter(Boolean);
}
