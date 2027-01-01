/**
 * A file's bytes as text that can be written back without changing what was not touched, or null where they are not
 * UTF-8: read loosely, every other byte became U+FFFD and was saved over the file.
 */
export function exactText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** Said of a file that is not UTF-8, by whatever would have written it back. */
export const notUtf8 = (shown: string): string =>
  `${shown} is not UTF-8 text, so writing it back would damage it and nothing was written. Convert it to UTF-8 with a command first, or change it with a command.`;
